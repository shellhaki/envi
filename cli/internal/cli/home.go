package cli

// Plain envi: sign in if needed, then say where this folder stands and what to do next.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"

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
	if err := Home(context.Background(), c, dir, a.Out); err != nil {
		NewUI(a.Err).Fail("%v", err)
		return ExitCode(err)
	}
	return ExitOK
}

// Home describes the folder: not set up yet, or its project and environment with the next step.
func Home(ctx context.Context, c Client, dir string, out io.Writer) error {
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
	if errors.As(err, &api) && (api.Status == 403 || api.Status == 404) {
		ui.Warn("You don't have access to %s · %s.", x.Project.Name, x.Environment.Name)
		ui.Print("Ask the project's owner to share it with you: envi share <your email> on their side.")
		return nil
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

func countLabel(n int) string {
	return fmt.Sprintf("%d secret%s", n, plural(n))
}
