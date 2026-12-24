package cli

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	projectctx "shellhaki/envi/internal/cli/project"
)

func loadContext(dir string) (projectctx.Context, error) { return projectctx.Load(dir) }
func envPath(dir string) string                          { return filepath.Join(dir, ".env") }

func parseEnv(r io.Reader) (map[string]string, error) {
	out := map[string]string{}
	s := bufio.NewScanner(r)
	// Allow long lines (up to 4MB): a private key on one line is bigger than bufio's 64KB default.
	s.Buffer(make([]byte, 0, 64<<10), 4<<20)
	for s.Scan() {
		line := strings.TrimSpace(s.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		i := strings.IndexByte(line, '=')
		if i <= 0 {
			return nil, fmt.Errorf("malformed .env line")
		}
		k := strings.TrimSpace(line[:i])
		if k == "" {
			return nil, errors.New("empty .env key")
		}
		out[k] = unquoteValue(strings.TrimSpace(line[i+1:]))
	}
	return out, s.Err()
}

// unquoteValue reverses quoteValue.
func unquoteValue(v string) string {
	if len(v) >= 2 && v[0] == '"' && v[len(v)-1] == '"' {
		if unquoted, err := strconv.Unquote(v); err == nil {
			return unquoted
		}
		// Not valid escape syntax, so just strip the quotes.
		return v[1 : len(v)-1]
	}
	return v
}

// quoteValue decides whether a value can be written bare.
func quoteValue(v string) string {
	if v == "" || (!strings.ContainsAny(v, "\n\r\"\\") && strings.TrimSpace(v) == v) {
		return v
	}
	return strconv.Quote(v)
}

// renderEnv turns secrets into .env text, sorted by key.
func renderEnv(values map[string]string) string {
	keys := make([]string, 0, len(values))
	for k := range values {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	for _, k := range keys {
		fmt.Fprintf(&b, "%s=%s\n", k, quoteValue(values[k]))
	}
	return b.String()
}

func writeEnv(path string, values map[string]string) error {
	f, e := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if e != nil {
		return e
	}
	defer f.Close()
	if e = f.Chmod(0o600); e != nil {
		return e
	}
	if _, e = io.WriteString(f, renderEnv(values)); e != nil {
		return e
	}
	return nil
}

// fetchSnapshot reads an environment's current secrets and the revision they were read at. A client
// holding the private key decrypts locally; anything else reads server-side as before.
func fetchSnapshot(ctx context.Context, c Client, envID string) (map[string]string, int64, error) {
	if len(c.UserKey) > 0 {
		data, err := fetchClientData(ctx, c, envID)
		if err == nil {
			// Best effort: publish envelopes for teammates who lack one. A failure here never fails
			// the read; sharing retries on the next one, and successes are audited server-side.
			_ = syncKeyCoverage(ctx, c, envID, data.dek, data.keyVersion)
			return data.values, data.revision, nil
		}
		// Scopes still on the server key have no envelope for a local client; the server decrypts those.
		var api *APIError
		if errors.As(err, &api) && api.Code == "dek_required" {
			// fall through to the server-side read
		} else {
			return nil, 0, err
		}
	}
	var snapshot struct {
		Values   map[string]string `json:"values"`
		Revision int64             `json:"revision"`
	}
	if e := c.Do(ctx, "GET", "/environments/"+envID+"/secrets/snapshot", nil, &snapshot); e != nil {
		return nil, 0, e
	}
	if snapshot.Values == nil {
		snapshot.Values = map[string]string{}
	}
	return snapshot.Values, snapshot.Revision, nil
}

// clientData is a locally decrypted read: values plus the key that opened them.
type clientData struct {
	values     map[string]string
	revision   int64
	dek        []byte
	keyVersion int
}

// fetchClientData fetches ciphertext plus our DEK envelope and decrypts locally, so the values
// never appear in server memory on our behalf. The data key is kept, for sealing writes and sharing.
func fetchClientData(ctx context.Context, c Client, envID string) (clientData, error) {
	var snap struct {
		Format     int               `json:"format"`
		KeyVersion int               `json:"key_version"`
		Values     map[string]string `json:"values"`
		Revision   int64             `json:"revision"`
		Envelope   string            `json:"envelope"`
		UserID     string            `json:"user_id"`
		Previous   string            `json:"previous_key"`
	}
	if e := c.Do(ctx, "GET", "/environments/"+envID+"/secrets/client-snapshot", nil, &snap); e != nil {
		return clientData{}, e
	}
	if snap.Format != 1 {
		return clientData{}, fmt.Errorf("the server spoke snapshot format %d; update envi", snap.Format)
	}
	raw, err := base64.StdEncoding.DecodeString(snap.Envelope)
	if err != nil {
		return clientData{}, errors.New("the server sent a key envelope envi can't read; refusing")
	}
	userKey := c.UserKey
	if isPostQuantumBox(raw) && len(userKey) == 32 && snap.Previous != "" {
		// The account moved to a post-quantum key after this CLI cached the old one.
		if userKey, err = upgradeUserKey(c, snap.Previous, snap.UserID); err != nil {
			return clientData{}, err
		}
	}
	dek, err := sealedOpen(userKey, raw, []byte(fmt.Sprintf("envelope|environment|%s|%d", envID, snap.KeyVersion)))
	if err != nil {
		return clientData{}, errors.New("the stored key doesn't open this environment; run envi auth again, or ask a teammate to share it with you")
	}
	values := make(map[string]string, len(snap.Values))
	for k, v := range snap.Values {
		box, err := base64.StdEncoding.DecodeString(v)
		if err != nil {
			return clientData{}, fmt.Errorf("the server sent a value envi can't read for %s; refusing", k)
		}
		plain, err := aesOpen(dek, box, []byte("secret|"+envID+"|"+k))
		if err != nil {
			return clientData{}, fmt.Errorf("the stored key doesn't open %s; run envi auth again, or ask who wrote it to re-share it", k)
		}
		values[k] = string(plain)
	}
	return clientData{values: values, revision: snap.Revision, dek: dek, keyVersion: snap.KeyVersion}, nil
}

// upgradeUserKey swaps the cached X25519 key for the person's post-quantum one, and keeps it for next time.
func upgradeUserKey(c Client, box, userID string) ([]byte, error) {
	sealed, err := base64.StdEncoding.DecodeString(box)
	if err != nil {
		return nil, errors.New("the server sent a key envi can't read; refusing")
	}
	key, err := currentKey(c.UserKey, sealed, userID)
	if err != nil {
		return nil, errors.New("your encryption key changed; run envi auth again")
	}
	if c.SaveUserKey != nil {
		_ = c.SaveUserKey(key) // Best effort: without it, the next read does this again.
	}
	return key, nil
}

// putSnapshot writes a full secret map, sealing it locally when this client holds the private key.
func putSnapshot(ctx context.Context, c Client, envID string, values map[string]string, expected int64) (int64, error) {
	if len(c.UserKey) > 0 {
		return putSealedSnapshot(ctx, c, envID, values, expected)
	}
	var result struct {
		Revision int64 `json:"revision"`
	}
	if e := c.Do(ctx, "PUT", "/environments/"+envID+"/secrets/snapshot", map[string]any{"values": values, "expected_revision": expected}, &result); e != nil {
		return 0, e
	}
	return result.Revision, nil
}

// putSealedSnapshot encrypts every value locally and uploads boxes, then reads back and proves each
// written key opens to what was intended. The server checks names, sizes, shape and the revision race;
// the binding of each box to its name is proven by this read-back, since the server cannot check it.
// Big writes go up in chunks of sealedChunkSize, each chained on the last revision, so one request
// never carries more than the server files at once.
const sealedChunkSize = 500

func putSealedSnapshot(ctx context.Context, c Client, envID string, values map[string]string, expected int64) (int64, error) {
	data, err := fetchClientData(ctx, c, envID)
	if err != nil {
		return 0, err
	}
	names := make([]string, 0, len(values))
	for k := range values {
		names = append(names, k)
	}
	sort.Strings(names)
	revision := expected
	for start := 0; start < len(names); start += sealedChunkSize {
		end := min(start+sealedChunkSize, len(names))
		boxes := make(map[string]string, end-start)
		for _, k := range names[start:end] {
			box, err := aesSeal(data.dek, []byte(values[k]), []byte("secret|"+envID+"|"+k), rand.Reader)
			if err != nil {
				return 0, err
			}
			boxes[k] = base64.StdEncoding.EncodeToString(box)
		}
		var result struct {
			Revision int64 `json:"revision"`
		}
		if e := c.Do(ctx, "PUT", "/environments/"+envID+"/secrets/client-snapshot", map[string]any{"values": boxes, "expected_revision": revision}, &result); e != nil {
			return 0, e
		}
		revision = result.Revision
	}
	if err := verifySealedWrite(ctx, c, envID, values, revision); err != nil {
		return 0, err
	}
	return revision, nil
}

// verifySealedWrite re-reads what was just written and opens every written key. A mismatch with no
// newer revision means what landed is not what was sealed: corruption or tampering, and it fails loud.
// A mismatch after someone else wrote means their write landed on top: also reported, as overwrite.
func verifySealedWrite(ctx context.Context, c Client, envID string, want map[string]string, revision int64) error {
	data, err := fetchClientData(ctx, c, envID)
	if err != nil {
		return fmt.Errorf("wrote %d secrets, but could not read them back: %w", len(want), err)
	}
	var corrupt, moved []string
	for k, v := range want {
		if got, ok := data.values[k]; !ok || got != v {
			if data.revision != revision {
				moved = append(moved, k)
			} else {
				corrupt = append(corrupt, k)
			}
		}
	}
	if len(corrupt) > 0 {
		return fmt.Errorf("wrote %d secrets, but %s failed verification; run envi diff to inspect", len(want), shortList(corrupt))
	}
	if len(moved) > 0 {
		return fmt.Errorf("saved %d secrets, but %s changed again before verification; run envi pull", len(want), shortList(moved))
	}
	return nil
}

// shortList names up to a few keys, then says how many more, so a big write failure stays readable.
func shortList(names []string) string {
	sort.Strings(names)
	if len(names) <= 5 {
		return strings.Join(names, ", ")
	}
	return strings.Join(names[:5], ", ") + fmt.Sprintf(", and %d more", len(names)-5)
}

// syncKeyCoverage seals the data key for teammates who lack an envelope and uploads the boxes. It runs
// after a successful local read, so sharing follows the next member who opens the scope. Best effort:
// a failure here never fails the read; the next read retries, and uploads are audited server-side.
func syncKeyCoverage(ctx context.Context, c Client, envID string, dek []byte, version int) error {
	var rec struct {
		Version int `json:"version"`
		Missing []struct {
			UserID    string `json:"user_id"`
			PublicKey string `json:"public_key"`
		} `json:"missing"`
	}
	if err := c.Do(ctx, "GET", "/environments/"+envID+"/key-recipients", nil, &rec); err != nil {
		return err
	}
	if rec.Version != version || len(rec.Missing) == 0 {
		return nil
	}
	type envelope struct {
		UserID string `json:"user_id"`
		Sealed string `json:"sealed"`
	}
	boxes := make([]envelope, 0, len(rec.Missing))
	for _, m := range rec.Missing {
		pub, err := base64.StdEncoding.DecodeString(m.PublicKey)
		if err != nil || (len(pub) != 32 && len(pub) != xwingPublic) {
			return fmt.Errorf("the server sent a public key envi can't use; refusing")
		}
		sealed, err := sealedBox(pub, dek, []byte(fmt.Sprintf("envelope|environment|%s|%d", envID, version)))
		if err != nil {
			return err
		}
		boxes = append(boxes, envelope{UserID: m.UserID, Sealed: base64.StdEncoding.EncodeToString(sealed)})
	}
	var result struct {
		Stored  int `json:"stored"`
		Skipped int `json:"skipped"`
	}
	return c.Do(ctx, "POST", "/environments/"+envID+"/key-envelopes", map[string]any{"version": version, "envelopes": boxes}, &result)
}

// refreshLocalRevision best-effort re-reads the linked environment's current revision into
// envi.toml. A partially applied chunked write (or a contested one) otherwise leaves the cached
// revision stale, trapping the next write in stale_revision errors.
func refreshLocalRevision(ctx context.Context, c Client, dir, envID string) {
	if dir == "" {
		return
	}
	x, err := loadContext(dir)
	if err != nil || x.Environment.ID != envID {
		return
	}
	_, revision, err := fetchSnapshot(ctx, c, envID)
	if err != nil {
		return
	}
	x.Environment.Revision = revision
	_ = projectctx.Write(dir, x)
}

// Pull writes the environment's secrets to .env and returns how many.
func Pull(ctx context.Context, c Client, dir string) (int, error) {
	x, e := loadContext(dir)
	if e != nil {
		return 0, e
	}
	values, revision, e := fetchSnapshot(ctx, c, x.Environment.ID)
	if e != nil {
		return 0, e
	}
	if e = writeEnv(envPath(dir), values); e != nil {
		return 0, e
	}
	x.Environment.Revision = revision
	return len(values), projectctx.Write(dir, x)
}

// Push sends a local env file up, returning how many secrets were sent.
func Push(ctx context.Context, c Client, dir, file string, force, clean bool) (int, error) {
	x, e := loadContext(dir)
	if e != nil {
		return 0, e
	}
	path := resolveEnvFile(dir, file)
	values, e := readEnvFile(path)
	if e != nil {
		return 0, e
	}
	expected := x.Environment.Revision
	if force {
		if expected, e = currentRevision(ctx, c, x.Environment.ID); e != nil {
			return 0, e
		}
	}
	revision, e := putSnapshot(ctx, c, x.Environment.ID, values, expected)
	if e != nil {
		refreshLocalRevision(ctx, c, dir, x.Environment.ID)
		return 0, withForceHint(e)
	}
	x.Environment.Revision = revision
	if e = projectctx.Write(dir, x); e != nil {
		return 0, e
	}
	if clean {
		if e = os.Remove(path); e != nil && !os.IsNotExist(e) {
			return len(values), fmt.Errorf("pushed, but could not remove %s: %w", filepath.Base(path), e)
		}
	}
	return len(values), nil
}

// resolveEnvFile returns the named file (relative to the working directory) or the project's .env.
func resolveEnvFile(dir, file string) string {
	file = strings.TrimSpace(file)
	switch {
	case file == "":
		return envPath(dir)
	case filepath.IsAbs(file):
		return file
	default:
		return filepath.Join(dir, file)
	}
}

func readEnvFile(path string) (map[string]string, error) {
	f, e := os.Open(path)
	if os.IsNotExist(e) {
		return nil, fmt.Errorf("%s not found; write it with envi pull, or name another file", filepath.Base(path))
	}
	if e != nil {
		return nil, e
	}
	defer f.Close()
	return parseEnv(f)
}

func currentRevision(ctx context.Context, c Client, envID string) (int64, error) {
	_, revision, e := fetchSnapshot(ctx, c, envID)
	return revision, e
}

// withForceHint turns a stale-revision rejection into advice: pull first, or push --force.
func withForceHint(e error) error {
	var api *APIError
	if errors.As(e, &api) && api.Code == "stale_revision" {
		return errors.New("remote secrets have changed since your last pull; run envi pull to take them, or envi push --force to overwrite them with your local file")
	}
	return e
}

func Diff(ctx context.Context, c Client, dir string, out io.Writer) error {
	x, e := loadContext(dir)
	if e != nil {
		return e
	}
	f, e := os.Open(envPath(dir))
	if e != nil {
		return e
	}
	defer f.Close()
	local, e := parseEnv(f)
	if e != nil {
		return e
	}
	remote, _, e := fetchSnapshot(ctx, c, x.Environment.ID)
	if e != nil {
		return e
	}
	keys := make([]string, 0, len(local)+len(remote))
	seen := map[string]bool{}
	for key := range local {
		seen[key] = true
		keys = append(keys, key)
	}
	for key := range remote {
		if !seen[key] {
			keys = append(keys, key)
		}
	}
	sort.Strings(keys)
	for _, key := range keys {
		lv, lok := local[key]
		rv, rok := remote[key]
		switch {
		case !rok:
			fmt.Fprintln(out, "added", key)
		case !lok:
			fmt.Fprintln(out, "removed", key)
		case lv != rv:
			fmt.Fprintln(out, "changed", key)
		}
	}
	return nil
}

// fetchValues reads secrets by name rather than by environment id, for callers with no envi.toml.
func fetchValues(ctx context.Context, c Client, project, environment string) (map[string]string, string, error) {
	query := url.Values{}
	if project != "" {
		query.Set("project", project)
	}
	if environment != "" {
		query.Set("environment", environment)
	}
	path := "/values"
	if len(query) > 0 {
		path += "?" + query.Encode()
	}

	var reply struct {
		Project     string            `json:"project"`
		Environment string            `json:"environment"`
		Values      map[string]string `json:"values"`
	}
	if e := c.Do(ctx, "GET", path, nil, &reply); e != nil {
		var api *APIError
		if errors.As(e, &api) && api.Status == 400 {
			return nil, "", errors.New("no envi.toml here, so envi needs to be told what to read: set ENVI_PROJECT (and ENVI_ENVIRONMENT), or use a service token, or run envi init")
		}
		return nil, "", e
	}
	if reply.Values == nil {
		reply.Values = map[string]string{}
	}
	return reply.Values, reply.Project + " · " + reply.Environment, nil
}
