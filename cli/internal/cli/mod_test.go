package cli

import (
	"bytes"
	"context"
	"errors"
	"os"
	"strings"
	"testing"
)

// editsTo returns an editor stand-in that applies each change in turn, one per opening, and records what
// it was shown.
func editsTo(t *testing.T, shown *[]string, changes ...func(string) string) func(string) error {
	return func(path string) error {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
			t.Fatalf("the file is %v, want 0600", info.Mode().Perm())
		}
		*shown = append(*shown, string(b))
		if len(*shown) > len(changes) {
			t.Fatalf("editor opened %d times", len(*shown))
		}
		return os.WriteFile(path, []byte(changes[len(*shown)-1](string(b))), 0o600)
	}
}

func modServer(t *testing.T) (*originServer, Client, string) {
	s := newOriginServer()
	s.secrets["e-dev"] = map[string]string{"API_KEY": "dev-key", "OLD": "x", "SAME": "s"}
	srv := s.start(t)
	return s, Client{BaseURL: srv.URL, Token: "t"}, initDir(t, "e-dev", "development", 3, "")
}

// One edit adds, changes and removes: the added and changed go in one guarded write, the removed are deleted.
func TestModPushesWhatChanged(t *testing.T) {
	s, c, dir := modServer(t)
	var shown []string
	var out bytes.Buffer
	edit := editsTo(t, &shown, func(text string) string {
		text = strings.Replace(text, "API_KEY=dev-key", "API_KEY=new-key", 1)
		text = strings.Replace(text, "OLD=x\n", "", 1)
		return text + "NEW=1\n"
	})
	if err := Mod(context.Background(), c, strings.NewReader(""), &out, dir, "", edit, nil); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(shown[0], "# demo · development") {
		t.Fatalf("the file doesn't say what it is:\n%s", shown[0])
	}
	if len(s.pushed) != 2 || s.pushed["API_KEY"] != "new-key" || s.pushed["NEW"] != "1" {
		t.Fatalf("pushed %v, want only API_KEY and NEW", s.pushed)
	}
	if len(s.removed) != 1 || s.removed[0] != "OLD" {
		t.Fatalf("removed %v, want OLD", s.removed)
	}
	if !strings.Contains(out.String(), "1 added, 1 changed, 1 removed") {
		t.Fatalf("summary = %q", out.String())
	}
}

// Closing without a change pushes nothing, and the temporary file is gone afterwards.
func TestModWithoutChangesPushesNothing(t *testing.T) {
	s, c, dir := modServer(t)
	var shown []string
	var path string
	edit := func(p string) error { path = p; return editsTo(t, &shown, func(text string) string { return text })(p) }
	var out bytes.Buffer
	if err := Mod(context.Background(), c, strings.NewReader(""), &out, dir, "", edit, nil); err != nil {
		t.Fatal(err)
	}
	if s.pushed != nil || len(s.removed) != 0 || !strings.Contains(out.String(), "nothing pushed") {
		t.Fatalf("pushed %v removed %v, output %q", s.pushed, s.removed, out.String())
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("the temporary file is still there: %v", err)
	}
}

// A bad line reopens the editor with the problem on top and the edits kept; fixing it pushes.
func TestModReopensOnAMistake(t *testing.T) {
	s, c, dir := modServer(t)
	var shown []string
	edit := editsTo(t, &shown,
		func(text string) string { return text + "this is not a secret\nNEW=1\n" },
		func(text string) string { return strings.Replace(text, "\nthis is not a secret\n", "\n", 1) },
	)
	var out bytes.Buffer
	if err := Mod(context.Background(), c, strings.NewReader(""), &out, dir, "", edit, nil); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(shown[1], "# Not pushed: line ") || !strings.Contains(shown[1], "NEW=1") {
		t.Fatalf("second opening = %q", shown[1])
	}
	if s.pushed["NEW"] != "1" {
		t.Fatalf("pushed %v", s.pushed)
	}
}

// Emptying the file is far more likely an accident than a wish, so it isn't pushed.
func TestModRefusesToRemoveEverything(t *testing.T) {
	s, c, dir := modServer(t)
	var shown []string
	edit := editsTo(t, &shown,
		func(string) string { return "" },
		func(text string) string { return text }, // closed again without fixing
	)
	if err := Mod(context.Background(), c, strings.NewReader(""), &bytes.Buffer{}, dir, "", edit, nil); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(shown[1], "every secret was removed") || len(s.removed) != 0 {
		t.Fatalf("shown %q, removed %v", shown[1], s.removed)
	}
}

// Production asks before pushing, and no means nothing is written.
func TestModAsksBeforeProduction(t *testing.T) {
	s, c, dir := modServer(t)
	var shown []string
	edit := editsTo(t, &shown, func(text string) string { return text + "NEW=1\n" })
	err := Mod(context.Background(), c, strings.NewReader("n\n"), &bytes.Buffer{}, dir, "production", edit, nil)
	if err == nil || s.pushed != nil {
		t.Fatalf("err = %v, pushed %v; want a refusal and nothing written", err, s.pushed)
	}
}

// An editor that fails pushes nothing.
func TestModEditorFailure(t *testing.T) {
	s, c, dir := modServer(t)
	err := Mod(context.Background(), c, strings.NewReader(""), &bytes.Buffer{}, dir, "", func(string) error { return errors.New("exit status 1") }, nil)
	if err == nil || !strings.Contains(err.Error(), "nothing was pushed") || s.pushed != nil {
		t.Fatalf("err = %v, pushed %v", err, s.pushed)
	}
}

func TestEditorCommandOrder(t *testing.T) {
	env := map[string]string{}
	getenv := func(k string) string { return env[k] }
	has := map[string]bool{"vi": true}
	look := func(n string) (string, error) {
		if has[n] {
			return "/usr/bin/" + n, nil
		}
		return "", errors.New("not found")
	}
	if got := editorCommand(getenv, look); len(got) != 1 || got[0] != "vi" {
		t.Fatalf("no settings, only vi: %v", got)
	}
	has["nano"] = true
	if got := editorCommand(getenv, look); got[0] != "nano" {
		t.Fatalf("nano before vi: %v", got)
	}
	env["EDITOR"] = "code --wait"
	if got := editorCommand(getenv, look); len(got) != 2 || got[0] != "code" || got[1] != "--wait" {
		t.Fatalf("EDITOR with a flag: %v", got)
	}
	env["VISUAL"] = "zed"
	if got := editorCommand(getenv, look); got[0] != "zed" {
		t.Fatalf("VISUAL first: %v", got)
	}
	if got := editorCommand(func(string) string { return "" }, func(string) (string, error) { return "", errors.New("x") }); got != nil {
		t.Fatalf("nothing available: %v", got)
	}
}

func TestSecretsRoundTripThroughTheFile(t *testing.T) {
	values := map[string]string{
		"PLAIN":       "value",
		"WITH SPACES": "a b c",
		"KEY":         "-----BEGIN-----\nline two\n-----END-----",
		"EQUALS":      "postgres://u:p@h/db?a=1&b=2",
		"HASH":        "#ff0000",
	}
	back, err := parseEditorText(secretsAsText(values))
	if err != nil {
		t.Fatal(err)
	}
	for k, want := range values {
		if back[k] != want {
			t.Errorf("%s came back as %q, want %q", k, back[k], want)
		}
	}
}

func TestParseEditorTextReportsTheBadLine(t *testing.T) {
	if _, err := parseEditorText("A=1\n# a comment\n\nnonsense\n"); err == nil || !strings.Contains(err.Error(), "line 4") {
		t.Fatalf("got %v, want an error naming line 4", err)
	}
	if _, err := parseEditorText("=novalue\n"); err == nil {
		t.Fatal("an empty key was accepted")
	}
	if _, err := parseEditorText("A=1\nA=2\n"); err == nil || !strings.Contains(err.Error(), "line 2 sets A a second time") {
		t.Fatalf("a duplicate key: %v", err)
	}
}
