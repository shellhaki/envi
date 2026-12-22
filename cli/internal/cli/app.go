package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	projectctx "shellhaki/envi/internal/cli/project"
	"strings"
	"time"
)

const (
	ExitOK        = 0
	ExitUsage     = 2
	ExitAuth      = 3
	ExitForbidden = 4
	ExitConfig    = 5
	ExitAPI       = 6
	// ExitPayment means the plan doesn't allow it, e.g. adding a person on the free plan.
	ExitPayment = 7
)

type App struct {
	Out, Err io.Writer
	In       io.Reader
	Version  string
	Store    TokenStore
	Client   Client
}

func (a App) Run(args []string) int {
	if len(args) == 0 {
		return a.home()
	}
	switch args[0] {
	case "mcp":
		return a.agentMCP()
	case "proxy":
		return a.proxyCommand(args[1:])
	case "mint":
		return a.mintCommand(args[1:])
	case "auth":
		fs := flag.NewFlagSet("auth", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		email := fs.String("email", "", "authenticate with email OTP instead of the browser")
		key := fs.String("key", "", "authenticate with a personal API key instead of the browser")
		noBrowser := fs.Bool("no-browser", false, "print the URL instead of opening a browser")
		cloud := fs.Bool("cloud", false, "sign in to Envi Cloud without asking")
		instanceURL := fs.String("url", "", "sign in to your own instance at this API URL without asking")
		if e := fs.Parse(args[1:]); e != nil {
			return ExitUsage
		}
		store, code := a.tokenStore()
		if store == nil {
			return code
		}
		if e := a.chooseServer(store, *cloud, *instanceURL, a.input()); e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitUsage
		}
		var e error
		if *key != "" {
			e = LoginWithKey(context.Background(), a.client(), store, *key, a.Out)
		} else if *email != "" {
			e = Authenticate(context.Background(), a.client(), store, a.input(), a.Out, *email)
		} else {
			e = AuthenticateDevice(context.Background(), a.client(), store, a.Out, !*noBrowser)
		}
		if e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitCode(e)
		}
		return ExitOK
	case "set-url":
		fs := flag.NewFlagSet("set-url", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		force := fs.Bool("force", false, "save the URL even if no Envi API answers there")
		reset := fs.Bool("reset", false, "go back to the default API URL")
		raw, rest := "", args[1:]
		if len(rest) > 0 && !strings.HasPrefix(rest[0], "-") {
			raw, rest = rest[0], rest[1:]
		}
		if e := fs.Parse(rest); e != nil || fs.NArg() > 0 {
			fmt.Fprintln(a.Err, "usage: envi set-url [<api-url>] [--force] | envi set-url --reset")
			return ExitUsage
		}
		var store TokenStore
		if raw != "" || *reset {
			s, code := a.tokenStore()
			if s == nil {
				return code
			}
			store = s
		}
		if e := SetAPIURL(context.Background(), SetURLOptions{URL: raw, Force: *force, Reset: *reset, Version: a.Version}, store, a.Out); e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitUsage
		}
		return ExitOK
	case "logout":
		store, code := a.tokenStore()
		if store == nil {
			return code
		}
		if e := Logout(context.Background(), a.client(), store, a.Out); e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitCode(e)
		}
		return ExitOK
	case "init":
		fs := flag.NewFlagSet("init", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		name := fs.String("project", "", "project name")
		env := fs.String("env", "", "environment name")
		if e := fs.Parse(args[1:]); e != nil {
			return ExitUsage
		}
		// init prompts, so it must print through the spinner's writer: the first prompt stops the animation.
		return a.authenticated("Loading projects", func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			if e := projectctx.Init(context.Background(), c, a.input(), out, dir, *name, *env); e != nil {
				return e
			}
			return nil
		})
	case "push":
		// envi push [file] [origin <name>] [--force] [--yes]
		file, originName, rest, e := parsePushArgs(args[1:])
		if e != nil {
			fmt.Fprintln(a.Err, e)
			fmt.Fprintln(a.Err, "usage: envi push [file] [--env <name>] [--force] [--yes] [--clean]")
			return ExitUsage
		}
		fs := flag.NewFlagSet("push", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		force := fs.Bool("force", false, "overwrite the remote instead of requiring a pull first")
		yes := fs.Bool("yes", false, "skip the confirmation prompt")
		clean := fs.Bool("clean", false, "delete the file after a successful push")
		envFlag := fs.String("env", "", "push to another environment, after asking")
		if e := fs.Parse(rest); e != nil {
			return ExitUsage
		}
		// Parse the positional words first: Go's flag package stops at the first non-flag word.
		if fs.NArg() > 0 {
			fmt.Fprintf(a.Err, "unexpected argument %q\n", fs.Arg(0))
			fmt.Fprintln(a.Err, "usage: envi push [file] [--env <name>] [--force] [--yes] [--clean]")
			return ExitUsage
		}
		if *envFlag != "" {
			originName = *envFlag
		}
		label := "Pushing secrets"
		if originName != "" {
			label = "Reading " + originName
		}
		return a.authenticated(label, func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			// Pushing to an origin other than the current one asks for confirmation first.
			if originName != "" {
				return PushToOrigin(context.Background(), c, a.input(), out, dir, file, originName, *yes, *force)
			}
			count, e := Push(context.Background(), c, dir, file, *force, *clean)
			if e != nil {
				return e
			}
			ui := NewUI(out)
			ui.Success("Pushed %d secret%s", count, plural(count))
			if *clean {
				ui.Print("Removed %s. Nothing plaintext left on disk.", filepath.Base(resolveEnvFile(dir, file)))
			}
			return nil
		})
	case "workers":
		return a.workers(args[1:])
	case "vercel":
		return a.vercel(args[1:])
	case "get", "set", "delete":
		return a.secret(args[0], args[1:])
	case "rotate":
		return a.rotate(args[1:])
	case "run":
		origin, preserve, file, argv, e := parseRunArgs(args[1:])
		if e != nil {
			fmt.Fprintln(a.Err, e)
			fmt.Fprintln(a.Err, "usage: envi run [--env <name>] [--preserve-env] [--file <file>] -- <command> [args...]")
			return ExitUsage
		}
		if len(argv) == 0 {
			fmt.Fprintln(a.Err, "usage: envi run [--env <name>] [--preserve-env] [--file <file>] -- <command> [args...]")
			return ExitUsage
		}
		c, code := a.session()
		if code != ExitOK {
			return code
		}
		dir, e := os.Getwd()
		if e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitConfig
		}
		// Run stops the spinner once the fetch is done, so it doesn't draw over the child's output.
		fetching := NewUI(a.Out).Spinner("Fetching secrets")
		var status int
		if file != "" {
			status, e = RunFile(context.Background(), c, dir, file, preserve, argv, a.Err, fetching.Stop)
		} else {
			status, e = Run(context.Background(), c, dir, origin, preserve, argv, a.Err, fetching.Stop)
		}
		fetching.Stop()
		if e != nil {
			fmt.Fprintln(a.Err, e)
			// A command that couldn't start returns the status a shell would (126 or 127).
			var ee *ExecError
			if errors.As(e, &ee) {
				return ee.Status
			}
			return ExitCode(e)
		}
		// Return the child's own exit status, so scripts see what they'd see without envi.
		return status
	case "key":
		sub := ""
		if len(args) > 1 {
			sub = args[1]
		}
		switch sub {
		case "create":
			fs := flag.NewFlagSet("key create", flag.ContinueOnError)
			fs.SetOutput(a.Err)
			name := fs.String("name", "", "what this key is for, e.g. laptop or ci")
			permission := fs.String("permission", "read", "read, write or manage")
			days := fs.Int("days", 90, "days until the key expires; 0 never expires")
			if e := fs.Parse(args[2:]); e != nil {
				return ExitUsage
			}
			if *name == "" {
				fmt.Fprintln(a.Err, "usage: envi key create --name <name> [--permission read|write|manage] [--days 90]")
				return ExitUsage
			}
			return a.authenticated("Creating API key", func(c Client, out io.Writer) error {
				return CreateAPIKey(context.Background(), c, *name, *permission, time.Duration(*days)*24*time.Hour, out)
			})
		case "list":
			return a.authenticated("Loading API keys", func(c Client, out io.Writer) error {
				return ListAPIKeys(context.Background(), c, out)
			})
		case "revoke":
			if len(args) < 3 {
				fmt.Fprintln(a.Err, "usage: envi key revoke <id>")
				return ExitUsage
			}
			return a.authenticated("Revoking API key", func(c Client, out io.Writer) error {
				return RevokeAPIKey(context.Background(), c, args[2], out)
			})
		default:
			fmt.Fprintln(a.Err, "usage: envi key create --name <name> | envi key list | envi key revoke <id>")
			return ExitUsage
		}
	case "clean":
		fs := flag.NewFlagSet("clean", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		force := fs.Bool("force", false, "delete even when the file has changes the server does not have")
		if e := fs.Parse(args[1:]); e != nil {
			return ExitUsage
		}
		file := ""
		if fs.NArg() > 0 {
			file = fs.Arg(0)
		}
		return a.authenticated("Checking against remote", func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			return Clean(context.Background(), c, dir, file, *force, out)
		})
	case "copy":
		fs := flag.NewFlagSet("copy", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		origin := fs.String("env", "", "copy another environment instead of the linked one")
		fs.StringVar(origin, "origin", "", "same as --env")
		stdout := fs.Bool("stdout", false, "write the text to stdout instead of the clipboard")
		single := fs.Bool("single", false, "choose one secret from a list instead of copying them all")
		// The key, if one was named, comes before the flags.
		key, rest := parseCopyArgs(args[1:])
		if e := fs.Parse(rest); e != nil {
			return ExitUsage
		}
		if fs.NArg() > 0 {
			fmt.Fprintf(a.Err, "unexpected argument %q\n", fs.Arg(0))
			fmt.Fprintln(a.Err, copyUsage)
			return ExitUsage
		}
		if key != "" && *single {
			fmt.Fprintln(a.Err, "envi copy takes a key or --single, not both")
			fmt.Fprintln(a.Err, copyUsage)
			return ExitUsage
		}
		c, code := a.session()
		if code != ExitOK {
			return code
		}
		dir, e := os.Getwd()
		if e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitConfig
		}
		// With --stdout the secrets are the output, so status goes to stderr.
		status := a.Out
		sink := func(text string) error { return WriteClipboard(context.Background(), text) }
		if *stdout {
			status = a.Err
			sink = func(text string) error { _, err := io.WriteString(a.Out, text); return err }
		}
		ctx := context.Background()
		ui := NewUI(status)

		switch {
		case key != "":
			loading := NewUI(status).Spinner("Reading secrets")
			label, e := CopyOne(ctx, c, dir, *origin, key, sink)
			loading.Stop()
			if e != nil {
				fmt.Fprintln(a.Err, e)
				return ExitCode(e)
			}
			ui.Success("Copied %s from %s", key, label)
			return ExitOK

		case *single:
			// Stop the spinner before the picker draws.
			loading := NewUI(status).Spinner("Reading secrets")
			chosen, label, e := CopyPicked(ctx, c, dir, *origin, os.Stdin, status, sink, loading.Stop)
			loading.Stop()
			if errors.Is(e, errPickerCancelled) {
				return ExitOK
			}
			if e != nil {
				fmt.Fprintln(a.Err, e)
				return ExitCode(e)
			}
			if chosen == "" {
				ui.Warn("%s has no secrets to copy", label)
				return ExitOK
			}
			ui.Success("Copied %s from %s", chosen, label)
			return ExitOK
		}

		loading := NewUI(status).Spinner("Reading secrets")
		count, label, e := Copy(ctx, c, dir, *origin, sink)
		loading.Stop()
		if e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitCode(e)
		}
		if count == 0 {
			ui.Warn("%s has no secrets to copy", label)
			return ExitOK
		}
		if *stdout {
			ui.Success("Wrote %d secret%s from %s", count, plural(count), label)
		} else {
			ui.Success("Copied %d secret%s from %s to the clipboard", count, plural(count), label)
			ui.Print("Paste them into your deployment platform's environment variables.")
		}
		return ExitOK
	case "mod":
		fs := flag.NewFlagSet("mod", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		origin := fs.String("env", "", "edit another environment instead of the linked one")
		fs.StringVar(origin, "origin", "", "same as --env")
		if e := fs.Parse(args[1:]); e != nil {
			return ExitUsage
		}
		if !isTerminal(a.In) {
			fmt.Fprintln(a.Err, errNotATerminal)
			return ExitUsage
		}
		c, code := a.session()
		if code != ExitOK {
			return code
		}
		dir, e := os.Getwd()
		if e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitConfig
		}
		// Stop the spinner before the editor takes the screen.
		loading := NewUI(a.Out).Spinner("Loading secrets")
		e = Mod(context.Background(), c, a.input(), a.Out, dir, *origin, openEditor, loading.Stop)
		loading.Stop()
		if e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitCode(e)
		}
		return ExitOK
	case "pull", "diff":
		labels := map[string]string{"pull": "Pulling secrets", "diff": "Comparing with remote"}
		return a.authenticated(labels[args[0]], func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			if args[0] == "diff" {
				return Diff(context.Background(), c, dir, out)
			}
			count, e := Pull(context.Background(), c, dir)
			if e != nil {
				return e
			}
			ui := NewUI(out)
			ui.Success("Pulled %d secret%s", count, plural(count))
			name, missing := missingFor(context.Background(), c, dir, "")
			warnMissing(ui, name, missing, true)
			return nil
		})
	case "encrypt":
		return a.envFileCmd(args[1:], true)
	case "decrypt":
		return a.envFileCmd(args[1:], false)
	case "hooks":
		return a.hooksCmd(args[1:])
	case "project":
		if len(args) < 3 || args[1] != "create" {
			fmt.Fprintln(a.Err, "usage: envi project create <name> [--local]")
			return ExitUsage
		}
		name, local := "", false
		for _, word := range args[2:] {
			switch word {
			case "--local":
				local = true
			default:
				if strings.HasPrefix(word, "--") || name != "" {
					fmt.Fprintln(a.Err, "usage: envi project create <name> [--local]")
					return ExitUsage
				}
				name = word
			}
		}
		if name == "" {
			fmt.Fprintln(a.Err, "usage: envi project create <name> [--local]")
			return ExitUsage
		}
		return a.authenticated("Creating project", func(c Client, out io.Writer) error {
			return CreateProject(context.Background(), c, name, local, out)
		})
	case "switch":
		return a.switchEnv(args[1:])
	case "env", "origin":
		// "origin" was the old word for an environment; it still works.
		return a.env(args[1:])
	case "activity":
		fs := flag.NewFlagSet("activity", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		limit := fs.Int("limit", 20, "number of recent events to show")
		if e := fs.Parse(args[1:]); e != nil {
			return ExitUsage
		}
		return a.authenticated("Loading activity", func(c Client, out io.Writer) error {
			dir, _ := os.Getwd()
			return Activity(context.Background(), c, dir, *limit, out)
		})
	case "token":
		if len(args) < 2 || args[1] != "create" {
			fmt.Fprintln(a.Err, "usage: envi token create --name <name>")
			return ExitUsage
		}
		fs := flag.NewFlagSet("token create", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		name := fs.String("name", "", "token name")
		permission := fs.String("permission", "read", "read, write, or manage")
		ttl := fs.Int("ttl", 0, "lifetime in seconds; 0 means no expiry")
		if e := fs.Parse(args[2:]); e != nil {
			return ExitUsage
		}
		return a.authenticated("Creating token", func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			return CreateServiceToken(context.Background(), c, dir, *name, *permission, *ttl, out)
		})
	case "share":
		if len(args) < 2 {
			fmt.Fprintln(a.Err, "usage: envi share <email> [--project <name>] [--env <name>] [--permission <level>]")
			return ExitUsage
		}
		fs := flag.NewFlagSet("share", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		project := fs.String("project", "", "project name")
		env := fs.String("env", "", "environment name")
		permission := fs.String("permission", "read", "read, write, or manage")
		if e := fs.Parse(args[2:]); e != nil {
			return ExitUsage
		}
		return a.authenticated("Sending invitation", func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e == nil {
				e = Share(context.Background(), c, dir, args[1], *project, *env, *permission, out)
			}
			return e
		})
	case "invite":
		if len(args) != 3 || args[1] != "accept" {
			fmt.Fprintln(a.Err, "usage: envi invite accept <token>")
			return ExitUsage
		}
		return a.authenticated("Accepting invitation", func(c Client, _ io.Writer) error { return AcceptInvitation(context.Background(), c, args[2]) })
	case "update":
		ui := NewUI(a.Out)
		sub := ""
		if len(args) > 1 {
			sub = args[1]
		}
		fs := flag.NewFlagSet("update", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		force := fs.Bool("force", false, "update even when already current, or when running a development build")
		if len(args) > 2 {
			if e := fs.Parse(args[2:]); e != nil {
				return ExitUsage
			}
		}
		var e error
		switch sub {
		case "check":
			e = UpdateCheck(context.Background(), ui, a.Version)
		case "now":
			e = UpdateNow(context.Background(), ui, a.Version, *force)
		default:
			fmt.Fprintln(a.Err, "usage: envi update check | envi update now [--force]")
			return ExitUsage
		}
		if e != nil {
			ui := NewUI(a.Err)
			ui.Fail("%v", e)
			return ExitAPI
		}
		return ExitOK
	case "desktop":
		return a.desktop()
	case "hook", "export":
		return a.runOldHook(args)
	case "uninstall":
		fs := flag.NewFlagSet("uninstall", flag.ContinueOnError)
		fs.SetOutput(a.Err)
		keep := fs.Bool("keep-config", false, "leave the saved session in place")
		yes := fs.Bool("yes", false, "skip the confirmation prompt")
		if e := fs.Parse(args[1:]); e != nil {
			return ExitUsage
		}
		if e := Uninstall(NewUI(a.Out), a.input(), *keep, *yes); e != nil {
			NewUI(a.Err).Fail("%v", e)
			return ExitConfig
		}
		return ExitOK
	case "help", "--help", "-h":
		a.help()
		return ExitOK
	case "version", "--version", "-v":
		fmt.Fprintln(a.Out, a.Version)
		return ExitOK
	default:
		fmt.Fprintf(a.Err, "unknown command %q\n", args[0])
		a.help()
		return ExitUsage
	}
}

// rotate runs envi rotate: a fresh random value now, or a rotation schedule.
// envi rotate <KEY> [--env <name>] [--yes] rotates the value at once.
// envi rotate <KEY> --enable [--interval <days>] / --disable sets the schedule;
// --interval on its own keeps the current toggle and changes the interval.
func (a App) rotate(args []string) int {
	fs := flag.NewFlagSet("rotate", flag.ContinueOnError)
	fs.SetOutput(a.Err)
	var origin string
	fs.StringVar(&origin, "env", "", "another environment instead of the linked one")
	fs.StringVar(&origin, "origin", "", "same as --env")
	yes := fs.Bool("yes", false, "skip the confirmation prompt")
	fs.BoolVar(yes, "y", false, "skip the confirmation prompt")
	enable := fs.Bool("enable", false, "turn rotation on")
	disable := fs.Bool("disable", false, "turn rotation off")
	interval := fs.Int("interval", -1, "rotate every this many days")
	var keys []string
	rest := args
	for len(rest) > 0 {
		if e := fs.Parse(rest); e != nil {
			fmt.Fprintln(a.Err, e)
			fmt.Fprintln(a.Err, rotateUsage)
			return ExitUsage
		}
		rest = fs.Args()
		if len(rest) > 0 {
			keys = append(keys, rest[0])
			rest = rest[1:]
		}
	}
	if len(keys) != 1 || (*enable && *disable) || (*interval != -1 && *interval <= 0) {
		if *interval != -1 && *interval <= 0 {
			fmt.Fprintln(a.Err, "--interval takes a positive number of days")
		}
		fmt.Fprintln(a.Err, rotateUsage)
		return ExitUsage
	}
	key := keys[0]
	if !*enable && !*disable && *interval == -1 {
		return a.authenticated("Rotating secret", func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			return RotateSecretNow(context.Background(), c, a.input(), out, dir, origin, key, *yes)
		})
	}
	return a.authenticated("Setting rotation", func(c Client, out io.Writer) error {
		ctx := context.Background()
		dir, e := os.Getwd()
		if e != nil {
			return e
		}
		enabled := *enable
		days := *interval
		if *disable {
			enabled = false
		}
		if days == -1 || (!*enable && !*disable) {
			t, e := writeTarget(ctx, c, dir, origin)
			if e != nil {
				return e
			}
			current, e := GetRotationPolicy(ctx, c, t.origin.ID, key)
			if e != nil {
				return e
			}
			if days == -1 {
				days = current.IntervalDays
			}
			if !*enable && !*disable {
				enabled = current.Enabled
			}
		}
		return SetRotationPolicy(ctx, c, out, dir, origin, key, enabled, days)
	})
}

// secret runs envi get, envi set and envi delete.
func (a App) secret(command string, args []string) int {
	usage := map[string]string{"get": getUsage, "set": setUsage, "delete": deleteUsage}[command]
	origin, yes, keys, e := parseSecretArgs(command, args)
	if e != nil || len(keys) == 0 || (command == "get" && len(keys) != 1) {
		if e != nil {
			fmt.Fprintln(a.Err, e)
		}
		fmt.Fprintln(a.Err, usage)
		return ExitUsage
	}
	var values map[string]string
	if command == "set" {
		// Read the value before signing in, so a prompt isn't drawn over by the spinner.
		if values, e = parseAssignments(keys, readValue(a.input(), a.Err)); e != nil {
			fmt.Fprintln(a.Err, e)
			return ExitUsage
		}
	}
	c, code := a.session()
	if code != ExitOK {
		return code
	}
	dir, e := os.Getwd()
	if e != nil {
		fmt.Fprintln(a.Err, e)
		return ExitConfig
	}
	ctx := context.Background()
	switch command {
	case "get":
		e = GetSecret(ctx, c, dir, origin, keys[0], a.Out)
	case "set":
		e = SetSecrets(ctx, c, a.input(), a.Out, dir, origin, values, yes)
	default:
		e = DeleteSecrets(ctx, c, a.input(), a.Out, dir, origin, keys, yes)
	}
	if e != nil {
		fmt.Fprintln(a.Err, e)
		return ExitCode(e)
	}
	return ExitOK
}

func (a App) help() {
	fmt.Fprint(a.Out, `Usage: envi <command> [flags]

Run envi on its own to sign in and see where this folder stands.

Start
  mcp        Start the agent MCP server on stdio (ENVI_AGENT_KEY)
  proxy      Call an API with a secret Envi attaches server-side (agent)
  mint       Mint a short-lived scoped credential (agent)
  init       Connect this folder to a project and environment (writes envi.toml)
  project    Create a project (project create <name>)
  auth       Sign in again, or with --key <api-key> or --email <address>
  logout     Sign this device out

Environments
  switch     Change environment (switch <name>)
  env        List, create or delete environments (env | env create <name> | env delete <name>)

Secrets                    --env <name> works on another environment, envi.toml unchanged
  run        Run a command with the secrets, no .env on disk (run -- npm start)
  encrypt    Encrypt .env in place or write --out <file> (--force to replace)
  decrypt    Restore .env or write --out <file> (--force to replace)
  hooks      Guard staged .env files (hooks install | check | uninstall)
  pull       Write the secrets to .env
  push       Send .env up (push [file] [--force] [--clean])
  diff       Compare .env with the server
  mod        Edit the secrets in your editor; saved when it closes
  get        Print one secret (get KEY)
  set        Add or update secrets (set KEY=value ... | set KEY to type it in) [--yes]
  delete     Delete secrets (delete KEY ...) [--yes]
  rotate     Rotate a secret now or set its schedule (rotate KEY [--yes] | rotate KEY --enable --interval 30)
  copy       Copy secrets to the clipboard (copy | copy KEY | copy --single)
  clean      Delete .env once the server has everything in it
  workers    Send secrets to a Cloudflare Worker (workers push | status | delete <key> | dev | deploy)
  vercel     Send secrets to a linked Vercel project (vercel push)

Team and automation
  share      Invite someone to a project (share <email>)
  invite     Accept an invitation (invite accept <token>)
  key        Personal API keys (key create --name <name> | key list | key revoke <id>)
  token      Service tokens for CI (token create --name <name>)
  activity   Recent activity in your organization

This machine
  desktop    Open the Envi app for Mac
  update     Check for or install a new version (update check | update now)
  uninstall  Remove envi from this machine
  version    Print the version
  help       Show this help
`)
}

// tokenStore resolves the session store, reporting the exit code to use when it cannot be opened.
func (a App) tokenStore() (TokenStore, int) {
	if a.Store != nil {
		return a.Store, ExitOK
	}
	store, e := defaultTokenStore()
	if e != nil {
		fmt.Fprintln(a.Err, e)
		return nil, ExitConfig
	}
	return store, ExitOK
}
func (a App) client() Client {
	c := a.Client
	if c.BaseURL == "" {
		c.BaseURL = APIURL(a.Version)
	}
	return c
}
func (a App) input() io.Reader {
	if a.In == nil {
		return strings.NewReader("")
	}
	return a.In
}

// authenticated runs a command with a signed-in client, behind a spinner.
func (a App) session() (Client, int) {
	store, code := a.tokenStore()
	if store == nil {
		return Client{}, code
	}
	connecting := NewUI(a.Out).Spinner("Authenticating")
	c, err := authorize(a.client(), store)
	connecting.Stop()
	// No session and a person at the keyboard: sign in now rather than send them to envi auth.
	var need signInNeeded
	if errors.As(err, &need) && isTerminal(a.In) {
		NewUI(a.Out).Print("%s. Signing you in first.", need.reason)
		if e := AuthenticateDevice(context.Background(), a.client(), store, a.Out, true); e != nil {
			fmt.Fprintln(a.Err, e)
			return Client{}, ExitAuth
		}
		c, err = authorize(a.client(), store)
	}
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return Client{}, ExitAuth
	}
	return c, ExitOK
}

func (a App) authenticated(label string, run func(Client, io.Writer) error) int {
	c, code := a.session()
	if code != ExitOK {
		return code
	}
	working := NewUI(a.Out).Spinner(label)
	err := run(c, working.Writer(a.Out))
	working.Stop()
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitCode(err)
	}
	return ExitOK
}
func ExitCode(err error) int {
	var e *APIError
	if errors.As(err, &e) {
		switch e.Status {
		case 401:
			return ExitAuth
		case 403:
			return ExitForbidden
		case 402:
			return ExitPayment
		default:
			return ExitAPI
		}
	}
	if errors.Is(err, flag.ErrHelp) {
		return ExitUsage
	}
	if errors.Is(err, projectctx.ErrNotInitialized) || strings.Contains(err.Error(), "envi.toml") {
		return ExitConfig
	}
	return ExitAPI
}

const copyUsage = "usage: envi copy [KEY | --single] [--env <name>] [--stdout]"

// parseCopyArgs splits `envi copy [KEY] [flags]` into the key and the flags.
func parseCopyArgs(args []string) (key string, rest []string) {
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		return args[0], args[1:]
	}
	return "", args
}

// parsePushArgs reads `envi push [file] [origin <name>] [flags]` and returns the flags left over.
func parsePushArgs(args []string) (file, origin string, rest []string, err error) {
	rest = args
	if len(rest) > 0 && rest[0] != "origin" && !strings.HasPrefix(rest[0], "-") {
		file, rest = rest[0], rest[1:]
	}
	if len(rest) > 0 && rest[0] == "origin" {
		if len(rest) < 2 || strings.HasPrefix(rest[1], "-") {
			return "", "", nil, errors.New("give the environment a name. Run: envi env create <name>")
		}
		origin, rest = rest[1], rest[2:]
	}
	return file, origin, rest, nil
}

// switchEnv runs envi switch <name> [--force].
func (a App) switchEnv(args []string) int {
	const usage = "usage: envi switch <environment> [--force]"
	if len(args) < 1 || strings.HasPrefix(args[0], "-") {
		fmt.Fprintln(a.Err, usage)
		return ExitUsage
	}
	fs := flag.NewFlagSet("switch", flag.ContinueOnError)
	fs.SetOutput(a.Err)
	force := fs.Bool("force", false, "discard local .env changes instead of refusing")
	if e := fs.Parse(args[1:]); e != nil || fs.NArg() > 0 {
		fmt.Fprintln(a.Err, usage)
		return ExitUsage
	}
	return a.authenticated("Switching environment", func(c Client, out io.Writer) error {
		dir, e := os.Getwd()
		if e != nil {
			return e
		}
		return SwitchOrigin(context.Background(), c, a.input(), out, dir, args[0], *force)
	})
}

// env runs envi env [list | create <name> | delete <name>]. Plain envi env lists them.
func (a App) env(args []string) int {
	const usage = "usage: envi env [list] | envi env create <name> [--production] | envi env delete <name> [--yes]"
	sub := "list"
	if len(args) > 0 {
		sub, args = args[0], args[1:]
	}
	switch sub {
	case "list", "ls":
		return a.authenticated("Loading environments", func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			return ListOrigins(context.Background(), c, dir, out)
		})
	case "switch", "use":
		return a.switchEnv(args)
	case "create", "delete", "rm":
		if len(args) < 1 || strings.HasPrefix(args[0], "-") {
			fmt.Fprintln(a.Err, usage)
			return ExitUsage
		}
		name := args[0]
		fs := flag.NewFlagSet("env "+sub, flag.ContinueOnError)
		fs.SetOutput(a.Err)
		project := fs.String("project", "", "project name (defaults to envi.toml)")
		production := fs.Bool("production", false, "mark as a production environment")
		yes := fs.Bool("yes", false, "skip the confirmation prompt")
		if e := fs.Parse(args[1:]); e != nil || fs.NArg() > 0 {
			fmt.Fprintln(a.Err, usage)
			return ExitUsage
		}
		label := "Creating environment"
		if sub != "create" {
			label = "Deleting environment"
		}
		return a.authenticated(label, func(c Client, out io.Writer) error {
			dir, e := os.Getwd()
			if e != nil {
				return e
			}
			if sub == "create" {
				return CreateEnv(context.Background(), c, dir, *project, name, *production, out)
			}
			return DeleteEnv(context.Background(), c, a.input(), out, dir, name, *yes)
		})
	default:
		fmt.Fprintln(a.Err, usage)
		return ExitUsage
	}
}
