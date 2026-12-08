package cli

// Missing-key warnings: names another environment of the project has that this one lacks, found before an
// app starts and crashes on them.

import (
	"context"
	"fmt"
	"sort"
	"strings"
)

type missingKey struct {
	Name string
	In   []string // the environments that have it
}

// missingFor compares the folder's environment (or the one named) with the project's others, by name only.
// Anything that stops the check, such as an older server or a service token, means no warning.
func missingFor(ctx context.Context, c Client, dir, envName string) (string, []missingKey) {
	x, err := loadContext(dir)
	if err != nil {
		return "", nil
	}
	var envs []struct {
		ID, Name string
		Keys     []string
	}
	if c.Do(ctx, "GET", "/projects/"+x.Project.ID+"/keys", nil, &envs) != nil {
		return "", nil
	}
	here := -1
	for i, e := range envs {
		if (envName == "" && e.ID == x.Environment.ID) || (envName != "" && strings.EqualFold(e.Name, envName)) {
			here = i
		}
	}
	if here < 0 {
		return "", nil
	}
	have := map[string]bool{}
	for _, k := range envs[here].Keys {
		have[k] = true
	}
	found := map[string][]string{}
	for i, e := range envs {
		if i == here {
			continue
		}
		for _, k := range e.Keys {
			if !have[k] {
				found[k] = append(found[k], e.Name)
			}
		}
	}
	out := make([]missingKey, 0, len(found))
	for k, in := range found {
		out = append(out, missingKey{Name: k, In: in})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return envs[here].Name, out
}

// warnMissing prints the warning, at most five names, ending with the command that fixes one.
func warnMissing(ui UI, envName string, missing []missingKey, linked bool) {
	if len(missing) == 0 {
		return
	}
	ui.Warn("%s is missing %d secret%s other environments have:", envName, len(missing), plural(len(missing)))
	for i, m := range missing {
		if i == 5 {
			ui.Print("  …and %d more. See them all in the Compare page of the app or dashboard.", len(missing)-5)
			break
		}
		ui.Print("  %-24s %s", m.Name, ui.Dim("in "+strings.Join(m.In, ", ")))
	}
	fix := "envi set " + missing[0].Name
	if !linked {
		fix += " --env " + envName
	}
	ui.Print("  Add one: %s", fmt.Sprint(fix))
}
