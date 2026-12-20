package cli

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

const hookScript = `#!/bin/sh
# envi pre-commit hook
exec envi hooks check
`

// Only upgrade an exact copy of the previous installer output.
const legacyHookSHA256 = "0b5e9282a85d7a394cf92847ef0bde8e059a7e94597a1c0918ae7c0620143f5d"

func hookGit(dir string, args ...string) ([]byte, error) {
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("git %s failed in %s: %w", args[0], dir, err)
	}
	return out, nil
}

func manageHook(dir string, install bool, w io.Writer) error {
	out, err := hookGit(dir, "rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-commit")
	if err != nil {
		return err
	}
	path := strings.TrimSuffix(string(out), "\n")
	if !filepath.IsAbs(path) {
		return fmt.Errorf("cannot resolve Git hooks path %q; update Git", path)
	}
	// A global hooksPath can affect unrelated repositories.
	scope, _ := hookGit(dir, "config", "--show-scope", "--get", "core.hooksPath")
	if strings.HasPrefix(string(scope), "global") || strings.HasPrefix(string(scope), "system") {
		return fmt.Errorf("shared Git hook path %s; configure your hook manager to run 'envi hooks check' for this repo", path)
	}
	info, err := os.Lstat(path)
	exists := err == nil
	if exists {
		if !info.Mode().IsRegular() {
			return fmt.Errorf("leaving %s alone; use envi hooks check in your hook manager", path)
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if string(data) != hookScript && fmt.Sprintf("%x", sha256.Sum256(data)) != legacyHookSHA256 {
			return fmt.Errorf("existing hook at %s; add 'envi hooks check || exit 1' to it", path)
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	if !install {
		if exists {
			if err := os.Remove(path); err != nil {
				return err
			}
		}
		fmt.Fprintln(w, "Envi hook absent:", path)
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	if err := writeFileAtomic(path, []byte(hookScript), 0755, exists); err != nil {
		return err
	}
	fmt.Fprintln(w, "Installed Envi hook:", path)
	return nil
}

// Check the complete on-disk format offline. Authentication happens on decryption.
func encryptedEnvShape(data []byte) bool {
	id, err := parseEnvFileHeader(data)
	if err != nil {
		return false
	}
	header, body, ok := strings.Cut(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	if !ok || header != envFileHeaderPrefix+" project="+id {
		return false
	}
	box, err := base64.StdEncoding.Strict().DecodeString(body)
	return err == nil && len(box) >= 28
}

func checkStaged(dir string, prompt func(string) error) error {
	names, err := hookGit(dir, "diff", "--cached", "--no-renames", "--name-only", "-z", "--diff-filter=ACMT", "--")
	if err != nil {
		return err
	}
	for _, raw := range bytes.Split(names, []byte{0}) {
		path := string(raw)
		name := filepath.Base(path)
		if (name != ".env" && !strings.HasPrefix(name, ".env.")) || strings.HasSuffix(name, ".example") || strings.HasSuffix(name, ".sample") {
			continue
		}
		staged, err := hookGit(dir, "cat-file", "blob", ":"+path)
		if err != nil {
			return err
		}
		if encryptedEnvShape(staged) {
			continue
		}
		file := filepath.Join(dir, path)
		blocked := fmt.Errorf("commit blocked for %q; encrypt the file and stage it again", path)
		info, err := os.Lstat(file)
		if err != nil || !info.Mode().IsRegular() || prompt == nil {
			return blocked
		}
		plain, err := os.ReadFile(file)
		if err != nil || !bytes.Equal(plain, staged) {
			return fmt.Errorf("%w (working copy differs from index)", blocked)
		}
		if err := prompt(path); err != nil {
			return fmt.Errorf("%w: %v", blocked, err)
		}
		if _, err := hookGit(dir, "--literal-pathspecs", "add", "--", path); err != nil {
			return err
		}
	}
	if prompt != nil {
		return checkStaged(dir, nil)
	}
	return nil
}

func promptEncrypt(path string) error {
	tty, err := os.OpenFile("/dev/tty", os.O_RDWR, 0)
	if err != nil {
		return fmt.Errorf("no interactive terminal")
	}
	defer tty.Close()
	fmt.Fprintf(tty, "Encrypt %q in place and stage it? [y/N] ", path)
	var answer string
	if _, err := fmt.Fscanln(tty, &answer); err != nil || (!strings.EqualFold(answer, "yes") && !strings.EqualFold(answer, "y")) {
		return fmt.Errorf("encryption declined")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe, "encrypt", "--in", path)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = tty, tty, tty
	return cmd.Run()
}

func (a App) hooksCmd(args []string) int {
	if len(args) == 0 {
		args = []string{"install"}
	}
	if len(args) != 1 || (args[0] != "install" && args[0] != "uninstall" && args[0] != "check") {
		fmt.Fprintln(a.Err, "usage: envi hooks install|check|uninstall")
		return ExitUsage
	}
	root, err := hookGit(".", "rev-parse", "--show-toplevel")
	if err == nil {
		dir := strings.TrimSuffix(string(root), "\n")
		if args[0] == "check" {
			err = checkStaged(dir, promptEncrypt)
		} else {
			err = manageHook(dir, args[0] == "install", a.Out)
		}
	}
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	return ExitOK
}
