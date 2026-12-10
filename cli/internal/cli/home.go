package cli

// Plain envi: sign in if needed, then say where this folder stands and what to do next.

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"strings"

	projectctx "shellhaki/envi/internal/cli/project"
)

// home runs when envi is typed with no command. Without a terminal (a script piping it) it prints help, as
// before, since there's nobody to sign in.
func (a App) home() int {
	if !isTerminal(a.In) {
		a.help()
		return ExitUsage
	}
	c, code := a.session()
	if code != ExitOK {
		return code
	}
	dir, err := os.Getwd()
	if err != nil {
		NewUI(a.Err).Fail("%v", err)
		return ExitConfig
	}
	if err := Home(context.Background(), c, a.input(), dir, a.Out); err != nil {
		NewUI(a.Err).Fail("%v", err)
		return ExitCode(err)
	}
	return ExitOK
}

// Home describes the folder: not set up yet, or its project and environment with the next step.
func Home(ctx context.Context, c Client, in io.Reader, dir string, out io.Writer) error {
	ui := NewUI(out)
	x, err := projectctx.Load(dir)
	if err != nil {
		if !errors.Is(err, projectctx.ErrNotInitialized) {
			return err
		}
		ui.Print("This folder isn't connected to an Envi project yet.")
		ui.Print("")
		ui.Print("  %s   connect it to a project", ui.Bold("envi init"))
		ui.Print("  %s   every command", ui.Bold("envi help"))
		return nil
	}

	values, _, err := fetchSnapshot(ctx, c, x.Environment.ID)
	var api *APIError
	if errors.As(err, &api) && (api.Status == 403 || api.Status == 404) && api.Code != "key_required" {
		return askForAccess(ctx, c, ui, in, x)
	}
	if err != nil {
		return err
	}
	ui.Print("%s · %s  %s", ui.Bold(x.Project.Name), ui.Bold(x.Environment.Name), ui.Dim(countLabel(len(values))))
	name, missing := missingFor(ctx, c, dir, "")
	warnMissing(ui, name, missing, true)
	ui.Print("")

	changed, err := localChanges(ctx, c, dir, x.Environment.ID)
	_, statErr := os.Stat(envPath(dir))
	switch {
	case err == nil && changed:
		ui.Print("Your .env has changes Envi doesn't have yet.")
		ui.Print("  %s               send them", ui.Bold("envi push"))
		ui.Print("  %s               see them first", ui.Bold("envi diff"))
	case os.IsNotExist(statErr):
		ui.Print("  %s   run your app with these secrets, nothing written to disk", ui.Bold("envi run -- <command>"))
		ui.Print("  %s               write them to .env", ui.Bold("envi pull"))
	default:
		ui.Print("Your .env matches %s.", x.Environment.Name)
		ui.Print("  %s   run your app with these secrets", ui.Bold("envi run -- <command>"))
	}
	ui.Print("  %s      use another environment", ui.Bold("envi switch <name>"))
	ui.Print("  %s               every command", ui.Bold("envi help"))
	return nil
}

// askForAccess offers to send the project's owners an access request, for someone who cloned a repo with a
// committed envi.toml.
func askForAccess(ctx context.Context, c Client, ui UI, in io.Reader, x projectctx.Context) error {
	ui.Warn("You don't have access to %s.", x.Project.Name)
	if !askYes(ui, in, "Ask its owners for access?") {
		ui.Print("Not asked. Run envi again when you want to.")
		return nil
	}
	err := c.Do(ctx, "POST", "/projects/"+url.PathEscape(x.Project.ID)+"/access-requests", map[string]string{"environment_id": x.Environment.ID}, nil)
	var api *APIError
	switch {
	case err == nil:
		ui.Success("Asked. %s's owners have an email; you'll get one when they approve it. Then run envi again.", x.Project.Name)
		return nil
	case errors.As(err, &api) && api.Status == 404:
		return fmt.Errorf("%s isn't a project on this server; check you installed envi for the right server, or connect this folder again: envi init", x.Project.Name)
	case errors.As(err, &api) && api.Status == 409:
		return fmt.Errorf("you have access to %s, but not to %s. Pick one you can use: envi switch <name>", x.Project.Name, x.Environment.Name)
	case errors.As(err, &api) && api.Status == 429:
		return errors.New(api.Message)
	}
	return err
}

// askYes asks a question that defaults to yes.
func askYes(ui UI, in io.Reader, prompt string) bool {
	fmt.Fprintf(ui.Out, "%s [Y/n] ", prompt)
	if in == nil {
		return false
	}
	line, err := bufio.NewReader(in).ReadString('\n')
	if err != nil && line == "" {
		return false
	}
	answer := strings.ToLower(strings.TrimSpace(line))
	return answer == "" || answer == "y" || answer == "yes"
}

func countLabel(n int) string {
	return fmt.Sprintf("%d secret%s", n, plural(n))
}
