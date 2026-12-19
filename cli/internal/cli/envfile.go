package cli

// Encrypted .env files for 'local' projects: Envi stores only the project's
// file key (sealed server-side); the secret values themselves live inside
// the .env file, encrypted in place, so the file itself is safe to commit
// to git. Format (text, git-friendly):
//
//	# envi-enc:v1 project=<project id>
//	<base64 nonce||ciphertext, wrapped at 64 chars>
//
// AES-256-GCM under the project file key, bound to the project id, so a file
// encrypted for one project cannot be opened with another project's key.
import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

const envFileHeaderPrefix = "# envi-enc:v1"
const envFileBoundPrefix = "envi/env-file/v1:"

func envFileBound(projectID string) []byte { return []byte(envFileBoundPrefix + projectID) }

func encryptEnvBytes(key, plain []byte, projectID string) ([]byte, error) {
	box, err := aesSeal(key, plain, envFileBound(projectID), rand.Reader)
	if err != nil {
		return nil, err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%s project=%s\n", envFileHeaderPrefix, projectID)
	enc := base64.StdEncoding.EncodeToString(box)
	for len(enc) > 64 {
		b.WriteString(enc[:64])
		b.WriteByte('\n')
		enc = enc[64:]
	}
	b.WriteString(enc)
	b.WriteByte('\n')
	return []byte(b.String()), nil
}

func parseEnvFileHeader(data []byte) (string, error) {
	first, _, _ := strings.Cut(string(data), "\n")
	first = strings.TrimSpace(first)
	if !strings.HasPrefix(first, envFileHeaderPrefix) {
		return "", errors.New("not an Envi-encrypted file (missing '" + envFileHeaderPrefix + "' header); encrypt it first: envi encrypt")
	}
	for _, field := range strings.Fields(first) {
		if strings.HasPrefix(field, "project=") {
			id := strings.TrimSpace(strings.TrimPrefix(field, "project="))
			if id != "" {
				return id, nil
			}
		}
	}
	return "", errors.New("encrypted file header names no project")
}

func decryptEnvBytes(key, data []byte, projectID string) ([]byte, error) {
	headerID, err := parseEnvFileHeader(data)
	if err != nil {
		return nil, err
	}
	if headerID != projectID {
		return nil, fmt.Errorf("file belongs to project %s, not %s", headerID, projectID)
	}
	lines := strings.Split(string(data), "\n")
	var b strings.Builder
	for _, line := range lines[1:] {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		b.WriteString(line)
	}
	box, err := base64.StdEncoding.DecodeString(b.String())
	if err != nil {
		return nil, errors.New("encrypted file body is not valid base64")
	}
	plain, err := aesOpen(key, box, envFileBound(projectID))
	if err != nil {
		return nil, errors.New("decrypt failed: wrong key or corrupted file")
	}
	return plain, nil
}

// writeFileAtomic replaces path by rename, so an interrupted encrypt or
// decrypt never leaves a half-written .env behind.
func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".envi-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName) // no-op after a successful rename
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Chmod(perm); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, path)
}

func fetchFileKey(ctx context.Context, c Client, projectID string) ([]byte, error) {
	var v struct{ Key string }
	if err := c.Do(ctx, "GET", "/projects/"+projectID+"/file-key", nil, &v); err != nil {
		return nil, fmt.Errorf("could not fetch the project file key (is this a local project?): %w", err)
	}
	key, err := base64.StdEncoding.DecodeString(v.Key)
	if err != nil || len(key) != 32 {
		return nil, errors.New("server returned an invalid file key")
	}
	return key, nil
}

// EncryptFile encrypts in (default .env) under the project's file key. By
// default it encrypts in place — the .env file itself becomes the encrypted,
// commit-safe file; --out writes a separate file instead.
func EncryptFile(ctx context.Context, c Client, dir, projectName, in, out string, w io.Writer) error {
	if in == "" {
		in = ".env"
	}
	if out == "" {
		out = in
	}
	inPath := resolveEnvFile(dir, in)
	plain, err := os.ReadFile(inPath)
	if err != nil {
		return err
	}
	if strings.HasPrefix(strings.TrimSpace(string(plain)), envFileHeaderPrefix) {
		return errors.New(in + " is already Envi-encrypted")
	}
	projectID, label, err := resolveProject(ctx, c, dir, projectName)
	if err != nil {
		return err
	}
	key, err := fetchFileKey(ctx, c, projectID)
	if err != nil {
		return err
	}
	ciphertext, err := encryptEnvBytes(key, plain, projectID)
	if err != nil {
		return err
	}
	outPath := resolveEnvFile(dir, out)
	if err := writeFileAtomic(outPath, ciphertext, 0o644); err != nil {
		return err
	}
	if filepath.Clean(inPath) == filepath.Clean(outPath) {
		fmt.Fprintf(w, "Encrypted %s in place (project %s). The file is now safe to commit.\n", in, label)
	} else {
		fmt.Fprintf(w, "Encrypted %s -> %s (project %s). %s is safe to commit; keep %s out of git.\n", in, out, label, out, in)
	}
	return nil
}

// DecryptFile decrypts an Envi-encrypted env file back to plaintext. By
// default it decrypts in place — the encrypted .env becomes a plaintext
// .env again. With a separate --out it refuses to overwrite an existing
// file unless force is set.
func DecryptFile(ctx context.Context, c Client, dir, projectName, in, out string, force bool, w io.Writer) error {
	if in == "" {
		in = ".env"
	}
	if out == "" {
		out = in
	}
	inPath := resolveEnvFile(dir, in)
	data, err := os.ReadFile(inPath)
	if err != nil {
		return err
	}
	headerID, err := parseEnvFileHeader(data)
	if err != nil {
		return err
	}
	if projectName != "" {
		id, _, e := resolveProject(ctx, c, dir, projectName)
		if e != nil {
			return e
		}
		if id != headerID {
			return fmt.Errorf("%s belongs to project %s, not %s", in, headerID, id)
		}
	}
	outPath := resolveEnvFile(dir, out)
	inPlace := filepath.Clean(inPath) == filepath.Clean(outPath)
	if !inPlace {
		if _, err := os.Stat(outPath); err == nil && !force {
			return fmt.Errorf("refusing to overwrite %s; pass --force to replace it", out)
		}
	}
	key, err := fetchFileKey(ctx, c, headerID)
	if err != nil {
		return err
	}
	plain, err := decryptEnvBytes(key, data, headerID)
	if err != nil {
		return err
	}
	if err := writeFileAtomic(outPath, plain, 0o600); err != nil {
		return err
	}
	if inPlace {
		fmt.Fprintf(w, "Decrypted %s in place. It is plaintext again — re-encrypt before committing.\n", in)
	} else {
		fmt.Fprintf(w, "Decrypted %s -> %s. Keep %s out of git.\n", in, out, out)
	}
	return nil
}

// RunFile decrypts an encrypted env file in memory and runs argv with its
// values injected — no plaintext file is ever written.
func RunFile(ctx context.Context, c Client, dir, file string, preserve bool, argv []string, errOut io.Writer, ready func()) (int, error) {
	if len(argv) == 0 {
		return 0, errors.New("no command given; usage: envi run --file <file> -- <command> [args...]")
	}
	data, err := os.ReadFile(resolveEnvFile(dir, file))
	if err != nil {
		return 0, err
	}
	projectID, err := parseEnvFileHeader(data)
	if err != nil {
		return 0, err
	}
	key, err := fetchFileKey(ctx, c, projectID)
	if err != nil {
		return 0, err
	}
	plain, err := decryptEnvBytes(key, data, projectID)
	if err != nil {
		return 0, err
	}
	secrets, err := parseEnv(bytes.NewReader(plain))
	if err != nil {
		return 0, err
	}
	env, injected, skipped := composeEnv(os.Environ(), secrets, preserve)
	if ready != nil {
		ready()
	}
	ui := NewUI(errOut)
	for _, k := range skipped {
		ui.Warn("Skipped %q: a secret name cannot contain '=' or a null byte.", k)
	}
	if ui.Style {
		fmt.Fprintln(errOut, ui.Dim(fmt.Sprintf("%s · %d secret%s injected", filepath.Base(file), injected, plural(injected))))
	}
	return execute(argv, env)
}

const hookScript = `#!/bin/sh
# envi pre-commit hook (installed by: envi hooks install).
# Keeps plaintext .env files out of git: a staged .env that is not already
# Envi-encrypted stops the commit and offers to encrypt it in place (the
# encrypted .env is then staged). Saying no always blocks the commit.
files=$(git diff --cached --name-only --diff-filter=ACM | grep -E '(^|/)\.env($|\.)' | grep -vE '\.example$|\.sample$' || true)
[ -z "$files" ] && exit 0
for f in $files; do
  if head -n 1 "$f" 2>/dev/null | grep -q '^# envi-enc:v1'; then
    continue
  fi
  if [ ! -r /dev/tty ]; then
    echo "envi: plaintext .env files are staged ($files) and this commit has no terminal to ask on. Run: envi encrypt, git add <file>, then commit" >&2
    exit 1
  fi
  printf 'envi: %s is staged to commit in plaintext. Encrypt it in place with Envi first? [y/N] ' "$f" > /dev/tty
  read ans < /dev/tty
  case "$ans" in
    y|Y|yes|YES)
      envi encrypt --in "$f" || exit 1
      git add "$f"
      echo "envi: encrypted $f in place (staged the encrypted file)" > /dev/tty ;;
    *)
      echo "envi: commit blocked - $f would be committed in plaintext. Encrypt it yourself (envi encrypt), or unstage it: git rm --cached $f" >&2
      exit 1 ;;
  esac
done
exit 0
`
const hookMarker = "envi pre-commit hook"

func gitDir(dir string) (string, error) {
	cmd := exec.Command("git", "rev-parse", "--git-dir")
	cmd.Dir = dir
	out, err := cmd.Output()
	if err != nil {
		return "", errors.New("not a git repository (or git is unavailable); run this inside your repo")
	}
	d := strings.TrimSpace(string(out))
	if !filepath.IsAbs(d) {
		d = filepath.Join(dir, d)
	}
	return d, nil
}

// InstallHook writes the pre-commit hook. It refuses to overwrite an
// existing hook that is not already Envi's.
func InstallHook(dir string, w io.Writer) error {
	gd, err := gitDir(dir)
	if err != nil {
		return err
	}
	hookPath := filepath.Join(gd, "hooks", "pre-commit")
	if existing, err := os.ReadFile(hookPath); err == nil {
		if strings.Contains(string(existing), hookMarker) {
			fmt.Fprintf(w, "Envi hook already installed: %s\n", hookPath)
			return nil
		}
		return errors.New("a pre-commit hook already exists at " + hookPath + "; Envi will not overwrite it — add the checks from `envi hooks install` output manually, or move your hook aside first")
	}
	if err := os.MkdirAll(filepath.Dir(hookPath), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(hookPath, []byte(hookScript), 0o755); err != nil {
		return err
	}
	fmt.Fprintf(w, "Installed git pre-commit hook: %s\nPlaintext .env files staged for commit will now prompt to encrypt (or block the commit).\n", hookPath)
	return nil
}

// UninstallHook removes the hook only if it is Envi's.
func UninstallHook(dir string, w io.Writer) error {
	gd, err := gitDir(dir)
	if err != nil {
		return err
	}
	hookPath := filepath.Join(gd, "hooks", "pre-commit")
	existing, err := os.ReadFile(hookPath)
	if err != nil {
		return err
	}
	if !strings.Contains(string(existing), hookMarker) {
		return errors.New("the pre-commit hook at " + hookPath + " is not Envi's; leaving it alone")
	}
	if err := os.Remove(hookPath); err != nil {
		return err
	}
	fmt.Fprintf(w, "Removed Envi git pre-commit hook: %s\n", hookPath)
	return nil
}

// envFileCmd is the dispatch behind `envi encrypt` and `envi decrypt`.
func (a App) envFileCmd(args []string, encrypt bool) int {
	name := "decrypt"
	if encrypt {
		name = "encrypt"
	}
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	fs.SetOutput(a.Err)
	project := fs.String("project", "", "local project name (default: the linked project)")
	in := fs.String("in", "", "input file")
	outFile := fs.String("out", "", "output file")
	force := fs.Bool("force", false, "decrypt: overwrite the output if it exists")
	if e := fs.Parse(args); e != nil {
		return ExitUsage
	}
	if fs.NArg() > 0 {
		fmt.Fprintf(a.Err, "unexpected argument %q\n", fs.Arg(0))
		return ExitUsage
	}
	label := "Encrypting .env"
	if !encrypt {
		label = "Decrypting .env"
	}
	return a.authenticated(label, func(c Client, out io.Writer) error {
		dir, e := os.Getwd()
		if e != nil {
			return e
		}
		if encrypt {
			return EncryptFile(context.Background(), c, dir, *project, *in, *outFile, out)
		}
		return DecryptFile(context.Background(), c, dir, *project, *in, *outFile, *force, out)
	})
}

// hooksCmd is the dispatch behind `envi hooks install|uninstall`.
func (a App) hooksCmd(args []string) int {
	sub := "install"
	if len(args) > 0 {
		sub = args[0]
	}
	dir, e := os.Getwd()
	if e != nil {
		fmt.Fprintln(a.Err, e)
		return ExitConfig
	}
	switch sub {
	case "install":
		if e := InstallHook(dir, a.Out); e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitCode(e)
		}
		return ExitOK
	case "uninstall":
		if e := UninstallHook(dir, a.Out); e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitCode(e)
		}
		return ExitOK
	default:
		fmt.Fprintln(a.Err, "usage: envi hooks install|uninstall")
		return ExitUsage
	}
}
