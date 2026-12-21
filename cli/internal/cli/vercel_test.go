package cli

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func fakeVercel(t *testing.T) string {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	dir := t.TempDir()
	script := `#!/bin/sh
set -eu
[ "$VERCEL_PROJECT_ID" = "prj_demo" ]
[ "$VERCEL_ORG_ID" = "team_demo" ]
[ -z "${ENVI_TOKEN+x}" ]
[ -z "${VERCEL_TOKEN+x}" ]
echo "$*" >> "$VERCEL_TEST_DIR/args"
if [ "$1" = "env" ]; then
  tee "$VERCEL_TEST_DIR/$3" >&2
  [ "$3" != "Z_FAILURE" ]
fi
`
	if err := os.WriteFile(filepath.Join(dir, "vercel"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv("VERCEL_TEST_DIR", dir)
	t.Setenv("VERCEL_PROJECT_ID", "prj_other")
	t.Setenv("VERCEL_ORG_ID", "team_other")
	t.Setenv("VERCEL_TOKEN", "unused-vercel-token")
	t.Setenv("ENVI_TOKEN", "envi-test-token")
	return dir
}

func TestVercelPushCommand(t *testing.T) {
	provider := fakeVercel(t)
	dir := initDir(t, "e-prod", "production", 7, "")
	if err := os.Mkdir(filepath.Join(dir, ".vercel"), 0o700); err != nil {
		t.Fatal(err)
	}
	link := []byte(`{"projectId":"prj_demo","orgId":"team_demo"}`)
	if err := os.WriteFile(filepath.Join(dir, ".vercel", "project.json"), link, 0o600); err != nil {
		t.Fatal(err)
	}
	t.Chdir(dir)
	sandbox := newOriginServer()
	const secret = "synthetic\nmultiline\n"
	sandbox.secrets["e-dev"] = map[string]string{"APP_DATABASE": secret, "APP_SKIP": "skipped", "OTHER_KEY": "filtered"}
	var out, stderr bytes.Buffer
	app := App{Out: &out, Err: &stderr, Store: new(memoryStore), Client: Client{BaseURL: sandbox.start(t).URL}}
	args := []string{"vercel", "push", "--origin", "development", "--env", "preview", "--only", "APP_*", "--except", "APP_SKIP"}
	if code := app.Run(append(args, "--dry-run")); code != ExitOK {
		t.Fatalf("dry run exited %d: %s", code, stderr.String())
	}
	if !strings.Contains(out.String(), "APP_DATABASE") || strings.Contains(out.String(), "APP_SKIP") || strings.Contains(out.String(), "OTHER_KEY") || strings.Contains(out.String(), secret) {
		t.Fatal("dry run did not print exactly the selected key names")
	}
	if _, err := os.Stat(filepath.Join(provider, "args")); !os.IsNotExist(err) {
		t.Fatal("dry run invoked Vercel")
	}

	out.Reset()
	if code := app.Run(args); code != ExitOK {
		t.Fatalf("push exited %d: %s", code, stderr.String())
	}
	wantArgs := "whoami --non-interactive\nenv add APP_DATABASE --environment preview --type secret --project prj_demo --yes --non-interactive\n"
	if readLog(t, filepath.Join(provider, "args")) != wantArgs {
		t.Fatal("Vercel CLI was invoked with unexpected arguments")
	}
	if readLog(t, filepath.Join(provider, "APP_DATABASE")) != secret {
		t.Fatal("Vercel did not receive the exact value on stdin")
	}
	if strings.Contains(out.String()+stderr.String(), secret) {
		t.Fatal("Vercel subprocess output exposed a value")
	}
}

func TestVercelPushStopsAfterFailure(t *testing.T) {
	dir := fakeVercel(t)
	project := vercelProject{ProjectID: "prj_demo", OrgID: "team_demo", dir: dir}
	source := workerSource{
		label: "demo · development",
		values: map[string]string{
			"A_OK": "synthetic-success", "Z_FAILURE": "synthetic-rejected", "Z_UNSENT": "synthetic-unsent",
		},
	}
	var out bytes.Buffer
	options := vercelFlags{target: "production", variableType: "config", force: true}
	if err := pushVercel(context.Background(), strings.NewReader("no\n"), &out, project, source, options); err != nil {
		t.Fatal(err)
	}
	if readLog(t, filepath.Join(dir, "args")) != "" {
		t.Fatal("Vercel ran without production approval")
	}
	err := pushVercel(context.Background(), strings.NewReader("yes\n"), &out, project, source, options)
	if err == nil || !strings.Contains(err.Error(), "Z_FAILURE after 1 of 3 writes") {
		t.Fatalf("expected partial failure, got %v", err)
	}
	args := readLog(t, filepath.Join(dir, "args"))
	if strings.Count(args, "--environment production --type config --project prj_demo --yes --non-interactive --force") != 2 ||
		strings.Contains(args, "Z_UNSENT") || strings.Contains(out.String()+err.Error(), "synthetic-") {
		t.Fatal("partial push used wrong flags, continued after the failed write, or exposed a value")
	}
}

func TestVercelPushRejectsValuesThatWouldChange(t *testing.T) {
	dir := fakeVercel(t)
	project := vercelProject{ProjectID: "prj_demo", OrgID: "team_demo", dir: dir}
	options := vercelFlags{target: "preview", variableType: "secret"}
	for _, value := range []string{"", "synthetic\x00value", "synthetic\n", "synthetic\r\n"} {
		source := workerSource{values: map[string]string{"A_OK": "synthetic-good", "Z_INVALID": value}}
		err := pushVercel(context.Background(), nil, &bytes.Buffer{}, project, source, options)
		if err == nil || !strings.Contains(err.Error(), "Z_INVALID") {
			t.Fatal("push did not reject invalid value before writing")
		}
	}
	if readLog(t, filepath.Join(dir, "args")) != "" {
		t.Fatal("Vercel ran before all values were validated")
	}
}
