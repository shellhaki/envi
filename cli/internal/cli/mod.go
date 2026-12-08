package cli

// envi mod — edit an environment's secrets in your own editor. The secrets sit in a private temporary file
// only while the editor is open; when it closes they are checked, pushed and the file is deleted.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	projectctx "shellhaki/envi/internal/cli/project"
)

var errNotATerminal = errors.New("envi mod needs a terminal to open an editor in. In a script, use envi set and envi delete")

// modHeader opens the file, so it's clear what is being edited and how to cancel.
const modHeader = "# %s · %s\n# Save and close to push. Remove a line to delete that secret. Close without saving to cancel.\n\n"

// Mod opens the secrets in an editor (edit is given the file's path and returns when the editor closes),
// then pushes what changed. A mistake reopens the editor with the problem at the top.
func Mod(ctx context.Context, c Client, in io.Reader, out io.Writer, dir, envName string, edit func(path string) error, ready func()) error {
	x, err := loadContext(dir)
	if err != nil {
		return err
	}
	target := origin{ID: x.Environment.ID, Name: x.Environment.Name}
	if envName != "" {
		envs, err := listOrigins(ctx, c, x.Project.ID)
		if err != nil {
			return err
		}
		if target, err = findOrigin(envs, envName); err != nil {
			return err
		}
	}
	before, revision, err := fetchSnapshot(ctx, c, target.ID)
	if err != nil {
		return err
	}
	if ready != nil {
		ready()
	}

	// MkdirTemp makes the folder 0700; the file inside is 0600. Both go when this returns.
	tmp, err := os.MkdirTemp("", "envi-mod-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	path := filepath.Join(tmp, target.Name+".env")
	original := fmt.Sprintf(modHeader, x.Project.Name, target.Name) + secretsAsText(before)
	text := original
	ui := NewUI(out)

	for {
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			return err
		}
		if err := edit(path); err != nil {
			return fmt.Errorf("the editor didn't finish (%v); nothing was pushed", err)
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		edited := string(b)
		if edited == text {
			ui.Print("No changes; nothing pushed.")
			return nil
		}
		after, perr := parseEditorText(edited)
		if perr == nil && len(after) == 0 && len(before) > 0 {
			perr = errors.New("every secret was removed; to delete them all, use envi delete")
		}
		if perr != nil {
			// Back into the editor, with the problem written at the top and the edits kept.
			text = "# Not pushed: " + perr.Error() + "\n" + stripProblem(edited)
			ui.Warn("Not pushed: %v. Reopening the editor.", perr)
			continue
		}

		changed, removed := diffSecrets(before, after)
		if len(changed) == 0 && len(removed) == 0 {
			ui.Print("No changes; nothing pushed.")
			return nil
		}
		if target.Production {
			ui.Warn("%s is a production environment.", target.Name)
			if !confirmWith(ui, in, fmt.Sprintf("Push %d change%s to %s?", len(changed)+len(removed), plural(len(changed)+len(removed)), target.Name)) {
				return errors.New("not pushed")
			}
		}
		return pushEdits(ctx, c, ui, dir, x, target, before, after, changed, removed, revision)
	}
}

// pushEdits writes the changed and new secrets in one guarded write, then deletes the removed ones.
func pushEdits(ctx context.Context, c Client, ui UI, dir string, x projectctx.Context, target origin, before, after map[string]string, changed, removed []string, revision int64) error {
	if len(changed) > 0 {
		values := make(map[string]string, len(changed))
		for _, k := range changed {
			values[k] = after[k]
		}
		next, err := pushSnapshot(ctx, c, target.ID, values, revision)
		var api *APIError
		if errors.As(err, &api) && api.Code == "stale_revision" {
			return fmt.Errorf("someone else changed %s while you were editing, so nothing was pushed. Run: envi mod", target.Name)
		}
		if err != nil {
			return err
		}
		revision = next
	}
	for _, k := range removed {
		if err := c.Do(ctx, "DELETE", "/environments/"+target.ID+"/secrets/"+url.PathEscape(k), nil, nil); err != nil {
			return fmt.Errorf("deleting %s: %w", k, err)
		}
		revision++
	}
	added := 0
	for _, k := range changed {
		if _, ok := before[k]; !ok {
			added++
		}
	}
	ui.Success("Updated %s: %d added, %d changed, %d removed", ui.Bold(target.Name), added, len(changed)-added, len(removed))
	// Keep envi.toml's revision current so the next envi push isn't refused.
	if target.ID == x.Environment.ID {
		if _, rev, err := fetchSnapshot(ctx, c, target.ID); err == nil {
			x.Environment.Revision = rev
		} else {
			x.Environment.Revision = revision
		}
		_ = projectctx.Write(dir, x)
	}
	return nil
}

// diffSecrets lists the keys added or changed, and the keys removed, sorted.
func diffSecrets(before, after map[string]string) (changed, removed []string) {
	for k, v := range after {
		if old, ok := before[k]; !ok || old != v {
			changed = append(changed, k)
		}
	}
	for k := range before {
		if _, ok := after[k]; !ok {
			removed = append(removed, k)
		}
	}
	sort.Strings(changed)
	sort.Strings(removed)
	return changed, removed
}

// stripProblem drops an earlier "# Not pushed:" line, so problems don't pile up at the top.
func stripProblem(text string) string {
	for strings.HasPrefix(text, "# Not pushed: ") {
		if i := strings.IndexByte(text, '\n'); i >= 0 {
			text = text[i+1:]
		} else {
			return ""
		}
	}
	return text
}

// pushSnapshot writes the given keys, guarded by the revision they were read at.
func pushSnapshot(ctx context.Context, c Client, envID string, values map[string]string, expected int64) (int64, error) {
	var result struct {
		Revision int64 `json:"revision"`
	}
	body := map[string]any{"values": values, "expected_revision": expected}
	if err := c.Do(ctx, "PUT", "/environments/"+envID+"/secrets/snapshot", body, &result); err != nil {
		return 0, err
	}
	return result.Revision, nil
}

// editorCommand picks the editor: $VISUAL, then $EDITOR, then nano, then vi.
func editorCommand(getenv func(string) string, look func(string) (string, error)) []string {
	for _, v := range []string{"VISUAL", "EDITOR"} {
		if f := strings.Fields(getenv(v)); len(f) > 0 {
			return f
		}
	}
	for _, name := range []string{"nano", "vi"} {
		if _, err := look(name); err == nil {
			return []string{name}
		}
	}
	return nil
}

// openEditor runs the editor on the file and waits for it to close.
func openEditor(path string) error {
	argv := editorCommand(os.Getenv, exec.LookPath)
	if argv == nil {
		return errors.New("no editor found; set EDITOR, for example: export EDITOR=nano")
	}
	cmd := exec.Command(argv[0], append(argv[1:], path)...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	return cmd.Run()
}

// secretsAsText writes the secrets as .env lines, sorted so the file doesn't reshuffle between edits.
func secretsAsText(values map[string]string) string {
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

// parseEditorText reads the file back, naming the first bad line.
func parseEditorText(text string) (map[string]string, error) {
	values := map[string]string{}
	for i, line := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		at := strings.IndexByte(trimmed, '=')
		if at <= 0 {
			return nil, fmt.Errorf("line %d is not KEY=VALUE: %s", i+1, truncate(trimmed, 40))
		}
		key := strings.TrimSpace(trimmed[:at])
		if key == "" {
			return nil, fmt.Errorf("line %d has an empty key", i+1)
		}
		if _, dup := values[key]; dup {
			return nil, fmt.Errorf("line %d sets %s a second time", i+1, key)
		}
		values[key] = unquoteValue(strings.TrimSpace(trimmed[at+1:]))
	}
	return values, nil
}

func truncate(s string, n int) string {
	r := []rune(s)
	if n <= 0 || len(r) <= n {
		return s
	}
	return string(r[:n])
}
