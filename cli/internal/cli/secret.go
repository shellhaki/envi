package cli

// envi get, envi set and envi delete: one secret at a time, with nothing written to disk.

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"sort"
	"strings"

	"golang.org/x/term"

	projectctx "shellhaki/envi/internal/cli/project"
)

const (
	getUsage    = "usage: envi get <KEY> [--env <name>]"
	setUsage    = "usage: envi set KEY=value [KEY=value ...] | envi set KEY (value from stdin or a prompt) [--env <name>] [--yes]"
	deleteUsage = "usage: envi delete <KEY> [KEY ...] [--env <name>] [--yes]"
	rotateUsage = "usage: envi rotate <KEY> [--env <name>] [--yes] | envi rotate <KEY> [--enable|--disable] [--interval <days>] [--env <name>]"
)

// parseSecretArgs reads the flags the three commands share, before or after the keys.
func parseSecretArgs(name string, args []string) (origin string, yes bool, keys []string, err error) {
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.StringVar(&origin, "env", "", "")
	fs.StringVar(&origin, "origin", "", "")
	fs.BoolVar(&yes, "yes", false, "")
	fs.BoolVar(&yes, "y", false, "")
	for len(args) > 0 {
		if err = fs.Parse(args); err != nil {
			return "", false, nil, err
		}
		args = fs.Args()
		if len(args) > 0 {
			keys = append(keys, args[0])
			args = args[1:]
		}
	}
	return origin, yes, keys, nil
}

// RotationPolicy is a secret's own rotation schedule.
type RotationPolicy struct {
	Enabled      bool    `json:"enabled"`
	IntervalDays int     `json:"interval_days"`
	RotatedAt    *string `json:"rotated_at"`
}

func rotationPath(envID, key string) string {
	return "/environments/" + envID + "/secrets/" + url.PathEscape(key) + "/rotation"
}

// GetRotationPolicy reads a secret's rotation schedule.
func GetRotationPolicy(ctx context.Context, c Client, envID, key string) (RotationPolicy, error) {
	var policy RotationPolicy
	if e := c.Do(ctx, "GET", rotationPath(envID, key), nil, &policy); e != nil {
		return RotationPolicy{}, e
	}
	return policy, nil
}

// SetRotationPolicy turns a secret's rotation on or off with an interval in days.
func SetRotationPolicy(ctx context.Context, c Client, out io.Writer, dir, originName, key string, enabled bool, intervalDays int) error {
	t, err := writeTarget(ctx, c, dir, originName)
	if err != nil {
		return err
	}
	if _, _, err = fetchSnapshot(ctx, c, t.origin.ID); err != nil {
		return err
	}
	var policy RotationPolicy
	if e := c.Do(ctx, "PUT", rotationPath(t.origin.ID, key),
		map[string]any{"enabled": enabled, "interval_days": intervalDays}, &policy); e != nil {
		return e
	}
	ui := NewUI(out)
	if policy.Enabled {
		ui.Success("Rotation on for %s in %s, every %d days", key, ui.Bold(t.origin.Name), policy.IntervalDays)
	} else {
		ui.Success("Rotation off for %s in %s", key, ui.Bold(t.origin.Name))
	}
	return nil
}

// RotateSecretNow replaces one secret's value with a fresh random one from the server.
func RotateSecretNow(ctx context.Context, c Client, in io.Reader, out io.Writer, dir, originName, key string, yes bool) error {
	t, err := writeTarget(ctx, c, dir, originName)
	if err != nil {
		return err
	}
	_, revision, err := fetchSnapshot(ctx, c, t.origin.ID)
	if err != nil {
		return err
	}
	ui := NewUI(out)
	if t.origin.Production && !yes {
		ui.Warn("%s is a production environment.", t.origin.Name)
		if !confirmWith(ui, in, fmt.Sprintf("Rotate %s on %s?", key, t.origin.Name)) {
			return errors.New("not rotated; pass --yes to rotate in a production environment without asking")
		}
	}
	var result struct {
		Revision int64 `json:"revision"`
	}
	if e := c.Do(ctx, "POST", "/environments/"+t.origin.ID+"/secrets/"+url.PathEscape(key)+"/rotate", nil, &result); e != nil {
		return e
	}
	keepInStep(dir, t, revision, result.Revision)
	ui.Success("Rotated %s in %s", key, ui.Bold(t.origin.Name))
	return nil
}

// GetSecret writes one secret's value to out, followed by a newline. It works wherever envi run does,
// including with only a service token and no envi.toml.
func GetSecret(ctx context.Context, c Client, dir, originName, key string, out io.Writer) error {
	values, source, err := secretsToInject(ctx, c, dir, originName)
	if err != nil {
		return err
	}
	value, ok := values[key]
	if !ok {
		return fmt.Errorf("no secret named %s in %s. Add it: envi set %s=value", key, source, key)
	}
	_, err = fmt.Fprintln(out, value)
	return err
}

// target is the environment a write goes to: the linked one, or the origin named.
type target struct {
	ctx    projectctx.Context
	origin origin
	linked bool // whether it is the origin envi.toml points at
}

func writeTarget(ctx context.Context, c Client, dir, originName string) (target, error) {
	x, err := loadContext(dir)
	if err != nil {
		return target{}, err
	}
	origins, err := listOrigins(ctx, c, x.Project.ID)
	if err != nil {
		return target{}, err
	}
	name := x.Environment.Name
	if originName != "" {
		name = originName
	}
	o, err := findOrigin(origins, name)
	if err != nil {
		return target{}, err
	}
	return target{ctx: x, origin: o, linked: o.ID == x.Environment.ID}, nil
}

// keepInStep moves envi.toml's revision forward after a write, but only when it was current before:
// if someone else had written in between, the next envi push should still notice.
func keepInStep(dir string, t target, before, after int64) {
	if t.linked && t.ctx.Environment.Revision == before {
		t.ctx.Environment.Revision = after
		_ = projectctx.Write(dir, t.ctx)
	}
}

// parseAssignments splits KEY=value arguments. A bare KEY takes its value from read (stdin or a
// prompt), which keeps the value out of the shell's history.
func parseAssignments(args []string, read func(key string) (string, error)) (map[string]string, error) {
	values := map[string]string{}
	for _, a := range args {
		key, value, found := strings.Cut(a, "=")
		key = strings.TrimSpace(key)
		if !validEnvName(key) {
			return nil, fmt.Errorf("%q is not a valid secret name", key)
		}
		if !found {
			if len(args) > 1 {
				return nil, fmt.Errorf("give %s a value (%s=value), or set it on its own to be asked for it", key, key)
			}
			v, err := read(key)
			if err != nil {
				return nil, err
			}
			value = v
		}
		values[key] = value
	}
	return values, nil
}

// readValue takes a value from piped stdin, or asks for it without echoing it at a terminal.
func readValue(in io.Reader, out io.Writer) func(string) (string, error) {
	return func(key string) (string, error) {
		if f, ok := in.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
			fmt.Fprintf(out, "Value for %s: ", key)
			b, err := term.ReadPassword(int(f.Fd()))
			fmt.Fprintln(out)
			return string(b), err
		}
		b, err := io.ReadAll(in)
		if err != nil {
			return "", err
		}
		return strings.TrimSuffix(strings.TrimSuffix(string(b), "\n"), "\r"), nil
	}
}

// SetSecrets adds or updates the given secrets, leaving every other one as it is.
func SetSecrets(ctx context.Context, c Client, in io.Reader, out io.Writer, dir, originName string, values map[string]string, yes bool) error {
	t, err := writeTarget(ctx, c, dir, originName)
	if err != nil {
		return err
	}
	current, revision, err := fetchSnapshot(ctx, c, t.origin.ID)
	if err != nil {
		return err
	}
	ui := NewUI(out)
	keys := sortedKeys(values)
	if t.origin.Production && !yes {
		ui.Warn("%s is a production environment.", t.origin.Name)
		if !confirmWith(ui, in, fmt.Sprintf("Set %s on %s?", strings.Join(keys, ", "), t.origin.Name)) {
			return errors.New("not set; pass --yes to write to a production environment without asking")
		}
	}
	// A snapshot write keeps every key it isn't given, and refuses if someone wrote since revision.
	after, err := pushSnapshot(ctx, c, t.origin.ID, values, revision)
	if err != nil {
		refreshLocalRevision(ctx, c, dir, t.origin.ID)
		return withForceHint(err)
	}
	keepInStep(dir, t, revision, after)
	for _, k := range keys {
		verb := "Added"
		if _, ok := current[k]; ok {
			verb = "Updated"
		}
		ui.Success("%s %s in %s", verb, k, ui.Bold(t.origin.Name))
	}
	return nil
}

// DeleteSecrets removes the given secrets, after asking.
func DeleteSecrets(ctx context.Context, c Client, in io.Reader, out io.Writer, dir, originName string, keys []string, yes bool) error {
	t, err := writeTarget(ctx, c, dir, originName)
	if err != nil {
		return err
	}
	current, revision, err := fetchSnapshot(ctx, c, t.origin.ID)
	if err != nil {
		return err
	}
	var missing []string
	for _, k := range keys {
		if _, ok := current[k]; !ok {
			missing = append(missing, k)
		}
	}
	if len(missing) > 0 {
		sort.Strings(missing)
		return fmt.Errorf("%s has no secret named %s", t.origin.Name, strings.Join(missing, ", "))
	}

	ui := NewUI(out)
	if t.origin.Production {
		ui.Warn("%s is a production environment.", t.origin.Name)
	}
	if !yes && !confirmWith(ui, in, fmt.Sprintf("Delete %s from %s?", strings.Join(keys, ", "), t.origin.Name)) {
		return errors.New("not deleted; pass --yes to delete without asking")
	}
	for _, k := range keys {
		if err := c.Do(ctx, "DELETE", "/environments/"+t.origin.ID+"/secrets/"+url.PathEscape(k), nil, nil); err != nil {
			return err
		}
		ui.Success("Deleted %s from %s", k, ui.Bold(t.origin.Name))
	}
	if after, err := currentRevision(ctx, c, t.origin.ID); err == nil {
		keepInStep(dir, t, revision, after)
	}
	return nil
}
