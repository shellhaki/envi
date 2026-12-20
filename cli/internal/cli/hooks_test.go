package cli

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestStagedEnv(t *testing.T) {
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	dir := t.TempDir()
	git := func(args ...string) {
		t.Helper()
		if _, err := hookGit(dir, args...); err != nil {
			t.Fatal(err)
		}
	}
	git("init")
	git("config", "user.name", "Tester")
	git("config", "user.email", "test@example.test")
	git("commit", "--allow-empty", "-m", "fixture")
	wt := filepath.Join(t.TempDir(), "linked")
	git("worktree", "add", "--detach", wt)
	if err := manageHook(wt, true, io.Discard); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, ".git/hooks/pre-commit")); err != nil {
		t.Fatal(err)
	}
	git("config", "core.hooksPath", "custom hooks")
	if err := manageHook(dir, true, io.Discard); err != nil {
		t.Fatal(err)
	}
	hook := filepath.Join(dir, "custom hooks/pre-commit")
	if _, err := os.Stat(hook); err != nil {
		t.Fatal(err)
	}
	if err := manageHook(dir, false, io.Discard); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(hook, []byte("# custom hook"), 0755); err != nil {
		t.Fatal(err)
	}
	if manageHook(dir, true, io.Discard) == nil || manageHook(dir, false, io.Discard) == nil {
		t.Fatal("foreign hook accepted")
	}
	path := "my app/.env.local"
	file := filepath.Join(dir, path)
	if err := os.Mkdir(filepath.Dir(file), 0755); err != nil {
		t.Fatal(err)
	}
	write := func(data []byte) {
		t.Helper()
		if err := os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	plain := []byte("DEMO=fixture\n")
	enc, err := encryptEnvBytes(bytes.Repeat([]byte{1}, 32), plain, "fixture")
	if err != nil {
		t.Fatal(err)
	}
	write(plain)
	git("add", "--", path)
	write(enc)
	if checkStaged(dir, func(string) error { t.Fatal("prompted for partial staging"); return nil }) == nil {
		t.Fatal("accepted staged plaintext")
	}
	git("add", "--", path)
	write(plain)
	if err := checkStaged(dir, nil); err != nil {
		t.Fatal(err)
	}
	git("add", "--", path)
	if err := checkStaged(dir, func(got string) error {
		if got != path {
			t.Fatal(got)
		}
		write(enc)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if !encryptedEnvShape(enc) || encryptedEnvShape(append(enc, plain...)) {
		t.Fatal("incorrect format check")
	}
}
