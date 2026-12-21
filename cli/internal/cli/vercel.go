package cli

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

const vercelUsage = `usage: envi vercel push --env <development|preview|production> [flags]

Run vercel login and vercel link once in your project.

Flags:
  --env <environment>  Vercel destination (required)
  --origin <name>      Envi origin to read (default: the linked one)
  --only <keys>        Only these keys (comma separated, * matches)
  --except <keys>      Every key but these
  --type <type>        Vercel variable type (secret by default, or config)
  --force              Overwrite existing variables on the selected target
  --dry-run            Show the destination and key names
  --yes                Skip confirmation for production`

type vercelFlags struct {
	target, origin, variableType string
	only, except                 []string
	dryRun, force, yes           bool
}

func parseVercelFlags(args []string) (vercelFlags, error) {
	var options vercelFlags
	flags := flag.NewFlagSet("vercel push", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	flags.StringVar(&options.target, "env", "", "")
	flags.StringVar(&options.target, "environment", "", "")
	flags.StringVar(&options.origin, "origin", "", "")
	flags.StringVar(&options.origin, "from", "", "")
	flags.StringVar(&options.variableType, "type", "secret", "")
	only := flags.String("only", "", "")
	except := flags.String("except", "", "")
	flags.BoolVar(&options.dryRun, "dry-run", false, "")
	flags.BoolVar(&options.force, "force", false, "")
	flags.BoolVar(&options.yes, "yes", false, "")
	if err := flags.Parse(args); err != nil {
		return options, err
	}
	if flags.NArg() != 0 {
		return options, errors.New("envi vercel push takes only flags")
	}
	switch options.target {
	case "development", "preview", "production":
	default:
		return options, errors.New("choose a Vercel destination with --env development, --env preview, or --env production")
	}
	if options.variableType != "secret" && options.variableType != "config" {
		return options, errors.New("choose --type secret or --type config")
	}
	options.only, options.except = splitKeys(*only), splitKeys(*except)
	return options, nil
}

type vercelProject struct {
	ProjectID string `json:"projectId"`
	OrgID     string `json:"orgId"`
	dir       string
}

var (
	vercelProjectID = regexp.MustCompile(`^prj_[a-zA-Z0-9_-]+$`)
	vercelOrgID     = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)
	vercelKey       = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*$`)
)

func linkedVercelProject(dir string) (vercelProject, error) {
	for {
		content, err := os.ReadFile(filepath.Join(dir, ".vercel", "project.json"))
		if err == nil {
			var project vercelProject
			if json.Unmarshal(content, &project) != nil || !vercelProjectID.MatchString(project.ProjectID) || !vercelOrgID.MatchString(project.OrgID) {
				return vercelProject{}, errors.New("invalid .vercel/project.json. Run vercel link again")
			}
			project.dir = dir
			return project, nil
		}
		if !errors.Is(err, os.ErrNotExist) {
			return vercelProject{}, fmt.Errorf("could not read the Vercel project link. Check .vercel/project.json: %w", err)
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return vercelProject{}, errors.New("no Vercel project is linked here. Run vercel link in your project")
		}
		dir = parent
	}
}

func (a App) vercel(args []string) int {
	if len(args) == 0 || args[0] == "help" || args[0] == "--help" || args[0] == "-h" {
		fmt.Fprintln(a.Out, vercelUsage)
		if len(args) == 0 {
			return ExitUsage
		}
		return ExitOK
	}
	if args[0] != "push" {
		fmt.Fprintln(a.Err, vercelUsage)
		return ExitUsage
	}
	options, err := parseVercelFlags(args[1:])
	if errors.Is(err, flag.ErrHelp) {
		fmt.Fprintln(a.Out, vercelUsage)
		return ExitOK
	}
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitUsage
	}

	dir, err := os.Getwd()
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	project, err := linkedVercelProject(dir)
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	client, code := a.session()
	if code != ExitOK {
		return code
	}
	ctx := context.Background()
	ui := NewUI(a.Out)
	fetching := ui.Spinner("Fetching secrets")
	source, err := workerSecrets(ctx, client, dir, options.origin)
	fetching.Stop()
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitCode(err)
	}

	if err := pushVercel(ctx, a.input(), a.Out, project, source, options); err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitAPI
	}
	return ExitOK
}

func pushVercel(ctx context.Context, in io.Reader, out io.Writer, project vercelProject, source workerSource, options vercelFlags) error {
	values := make(map[string]string)
	for key, value := range source.values {
		if (len(options.only) == 0 || matches(key, options.only)) && !matches(key, options.except) {
			values[key] = value
		}
	}
	keys := sortedKeys(values)
	ui := NewUI(out)
	if len(keys) == 0 {
		ui.Print("No matching secrets in %s.", source.label)
		return nil
	}
	for _, key := range keys {
		if !vercelKey.MatchString(key) {
			return fmt.Errorf("Vercel does not support key %q. Rename it in Envi or exclude it with --except", key)
		}
		value := values[key]
		if value == "" || strings.ContainsRune(value, 0) {
			return fmt.Errorf("Vercel CLI cannot push the value for %s unchanged. Change it in Envi or exclude it with --except", key)
		}
		// Vercel strips a single trailing line ending from single-line input.
		line, endsWithNewline := strings.CutSuffix(value, "\n")
		if endsWithNewline && !strings.ContainsAny(strings.TrimSuffix(line, "\r"), "\r\n") {
			return fmt.Errorf("Vercel CLI would trim the line ending from %s. Remove it in Envi or exclude the key with --except", key)
		}
	}

	destination := fmt.Sprintf("Vercel %s (%s)", project.ProjectID, options.target)
	ui.Print("%s → %s", source.label, destination)
	if options.dryRun {
		for _, key := range keys {
			ui.Print("  %s", key)
		}
		return nil
	}
	production := source.production || strings.EqualFold(source.origin, "production") || strings.EqualFold(source.origin, "prod") || options.target == "production"
	if production && !options.yes && !confirmWith(ui, in, fmt.Sprintf("Send %d variable%s to %s?", len(keys), plural(len(keys)), destination)) {
		ui.Print("Cancelled.")
		return nil
	}

	binary, err := exec.LookPath("vercel")
	if err != nil {
		return errors.New("Vercel CLI not found on PATH. Install it with npm i -g vercel")
	}
	run := func(stdin io.Reader, args ...string) error {
		command := exec.CommandContext(ctx, binary, args...)
		command.Dir = project.dir
		command.Env = vercelCommandEnv(os.Environ(), project)
		command.Stdin = stdin
		// Provider diagnostics can include values passed on stdin.
		command.Stdout, command.Stderr = io.Discard, io.Discard
		return command.Run()
	}
	if err := run(nil, "whoami", "--non-interactive"); err != nil {
		return errors.New("could not verify the Vercel CLI session. Check your connection and run vercel login")
	}
	writing := ui.Spinner("Pushing variables to Vercel")
	for index, key := range keys {
		args := []string{"env", "add", key, "--environment", options.target, "--type", options.variableType,
			"--project", project.ProjectID, "--yes", "--non-interactive"}
		if options.force {
			args = append(args, "--force")
		}
		if err := run(strings.NewReader(values[key]), args...); err != nil {
			writing.Stop()
			return fmt.Errorf("Vercel rejected %s after %d of %d writes. Check your project access and variable type. Use --force if you intend to overwrite a variable", key, index, len(keys))
		}
	}
	writing.Stop()
	ui.Success("Pushed %d variable%s to %s", len(keys), plural(len(keys)), destination)
	return nil
}

func vercelCommandEnv(parent []string, project vercelProject) []string {
	env := make([]string, 0, len(parent)+2)
	for _, entry := range parent {
		name, _, _ := strings.Cut(entry, "=")
		name = strings.ToUpper(name)
		if strings.HasPrefix(name, "ENVI_") || name == "VERCEL_PROJECT_ID" || name == "VERCEL_ORG_ID" || name == "VERCEL_TOKEN" {
			continue
		}
		env = append(env, entry)
	}
	return append(env, "VERCEL_PROJECT_ID="+project.ProjectID, "VERCEL_ORG_ID="+project.OrgID)
}
