package cli

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	projectctx "shellhaki/envi/internal/cli/project"
)

// sandboxBoot runs `envi sandbox boot/down/exec`. Boot reads the stack's own
// compose file, rewrites it so every service joins one internal network with
// nothing published, injects the Envi secrets as process values the file only
// references, and starts a probe container where later agents will work. The
// isolation is deterministic CLI code, never agent output: the cage must hold
// even when the agent inside it is prompt-injected.
func (a App) sandboxBoot(args []string) int {
	if len(args) == 0 {
		fmt.Fprintln(a.Err, "usage: envi sandbox boot [--dir <path>] [--env <name>]")
		return ExitUsage
	}
	switch args[0] {
	case "boot", "down", "exec":
	default:
		fmt.Fprintf(a.Err, "unknown sandbox command %q\n%s\n", args[0], sandboxUsage)
		return ExitUsage
	}
	command := args[0]
	fs := flag.NewFlagSet("sandbox "+command, flag.ContinueOnError)
	fs.SetOutput(a.Err)
	dir := fs.String("dir", "", "stack directory holding compose.yml (default: this folder)")
	envName := fs.String("env", "", "Envi environment to inject (default: the linked one)")
	if err := fs.Parse(args[1:]); err != nil {
		return ExitUsage
	}
	rest := fs.Args()
	cwd, err := os.Getwd()
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	if *dir == "" {
		*dir = cwd
	}
	if abs, err := filepath.Abs(*dir); err == nil {
		*dir = abs
	}

	switch command {
	case "down":
		if len(rest) > 0 {
			fmt.Fprintln(a.Err, "usage: envi sandbox down [--dir <path>]")
			return ExitUsage
		}
		gen, proj, err := sandboxReadState(*dir)
		if err != nil {
			fmt.Fprintln(a.Err, err)
			return ExitConfig
		}
		out, err := sandboxCompose(*dir, proj, gen, nil, "down", "-v").CombinedOutput()
		if err != nil {
			fmt.Fprintf(a.Err, "could not take the stack down (%s); Run: docker compose down -v", firstLine(out))
			return ExitAPI
		}
		fmt.Fprintln(a.Out, "Stack down, volumes removed.")
		return ExitOK
	case "exec":
		if len(rest) == 0 {
			fmt.Fprintln(a.Err, "usage: envi sandbox exec [--dir <path>] -- <command> [args...]")
			return ExitUsage
		}
		gen, proj, err := sandboxReadState(*dir)
		if err != nil {
			fmt.Fprintln(a.Err, err)
			return ExitConfig
		}
		cmd := sandboxCompose(*dir, proj, gen, nil, append([]string{"exec", "-T", "envi-probe"}, rest...)...)
		cmd.Stdout, cmd.Stderr, cmd.Stdin = a.Out, a.Err, a.input()
		if err := cmd.Run(); err != nil {
			var ee *exec.ExitError
			if errors.As(err, &ee) {
				return ee.ExitCode()
			}
			fmt.Fprintln(a.Err, err)
			return ExitAPI
		}
		return ExitOK
	}

	// boot from here.
	composeFile, err := findSandboxCompose(*dir)
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	raw, err := sandboxConfigJSON(composeFile)
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	values := map[string]string{}
	label := ""
	if _, err := loadContext(*dir); errors.Is(err, projectctx.ErrNotInitialized) && os.Getenv("ENVI_TOKEN") == "" {
		fmt.Fprintln(a.Out, "No Envi project linked, so no secrets to inject. To link one, Run: envi init")
	} else {
		c, code := a.session()
		if code != ExitOK {
			return code
		}
		src, err := workerSecrets(context.Background(), c, *dir, *envName)
		if err != nil {
			fmt.Fprintln(a.Err, err)
			return ExitCode(err)
		}
		values, label = src.values, src.label
	}
	gen, count, err := sandboxIsolate(raw, values)
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	proj := sandboxProjectName(*dir)
	if err := sandboxWriteState(*dir, gen, proj); err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	var env []string
	for k, v := range sandboxSecretEnv(values) {
		env = append(env, k+"="+v)
	}
	fmt.Fprintf(a.Out, "Booting %d services on an internal network...\n", count)
	if out, err := sandboxCompose(*dir, proj, sandboxGenPath(*dir), env, "up", "-d", "--build", "--wait", "--wait-timeout", "120").CombinedOutput(); err != nil {
		fmt.Fprintf(a.Err, "could not boot the stack (%s); Run: docker compose up -d --build and read the error", firstLine(out))
		return ExitAPI
	}
	if len(values) > 0 {
		fmt.Fprintf(a.Out, "Booted %d services with %d secrets from %s. Probe commands with: envi sandbox exec --dir %s -- <command>\n", count, len(values), label, *dir)
	} else {
		fmt.Fprintf(a.Out, "Booted %d services with the stack's own values. Probe commands with: envi sandbox exec --dir %s -- <command>\n", count, *dir)
	}
	return ExitOK
}

// findSandboxCompose returns the stack's own compose file.
func findSandboxCompose(dir string) (string, error) {
	for _, name := range []string{"compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"} {
		p := filepath.Join(dir, name)
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
	}
	return "", fmt.Errorf("no compose file in %s; the stack needs one to boot. Add a compose.yml, then Run: envi sandbox boot", dir)
}

// sandboxConfigJSON returns the stack's normalized compose model.
func sandboxConfigJSON(composeFile string) ([]byte, error) {
	out, err := exec.Command("docker", "compose", "-f", composeFile, "config", "--format", "json").CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("could not read %s (%s); fix the file, then Run: docker compose config", composeFile, firstLine(out))
	}
	return out, nil
}

// sandboxProjectName derives a stable Compose project name from the stack dir.
func sandboxProjectName(dir string) string {
	abs, err := filepath.Abs(dir)
	if err != nil {
		abs = dir
	}
	sum := sha1.Sum([]byte(abs))
	return "sandbox-" + hex.EncodeToString(sum[:])[:12]
}

// sandboxGenPath is where the generated isolated compose file lives. It holds
// references like ${ENVI_SANDBOX_FOO}, never secret values, so it is safe.
func sandboxGenPath(dir string) string {
	return filepath.Join(dir, ".envi", "sandbox.compose.yml")
}

func sandboxWriteState(dir, gen, proj string) error {
	if err := os.MkdirAll(filepath.Join(dir, ".envi"), 0755); err != nil {
		return err
	}
	if err := os.WriteFile(sandboxGenPath(dir), []byte(gen), 0644); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, ".envi", "sandbox.project"), []byte(proj+"\n"), 0644)
}

func sandboxReadState(dir string) (gen, proj string, err error) {
	raw, err := os.ReadFile(filepath.Join(dir, ".envi", "sandbox.project"))
	if err != nil {
		return "", "", fmt.Errorf("no sandboxed stack in %s; boot one first. Run: envi sandbox boot --dir %s", dir, dir)
	}
	gen = sandboxGenPath(dir)
	if _, err := os.Stat(gen); err != nil {
		return "", "", fmt.Errorf("no sandboxed stack in %s; boot one first. Run: envi sandbox boot --dir %s", dir, dir)
	}
	return gen, strings.TrimSpace(string(raw)), nil
}

// sandboxCompose builds a docker compose call pinned to the isolated project.
// Secrets travel in env, never in the file.
func sandboxCompose(dir, proj, gen string, env []string, args ...string) *exec.Cmd {
	full := append([]string{"compose", "-p", proj, "--project-directory", dir, "-f", gen}, args...)
	cmd := exec.Command("docker", full...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), env...)
	return cmd
}

// sandboxSecretEnv maps each secret to a process value compose interpolates.
func sandboxSecretEnv(secrets map[string]string) map[string]string {
	refs, err := sandboxSecretRefs(secrets)
	if err != nil {
		return map[string]string{}
	}
	out := map[string]string{}
	for k, v := range secrets {
		out[refs[k]] = v
	}
	return out
}

func sandboxSecretRefs(secrets map[string]string) (map[string]string, error) {
	refs, seen := map[string]string{}, map[string]string{}
	names := make([]string, 0, len(secrets))
	for k := range secrets {
		names = append(names, k)
	}
	sort.Strings(names)
	for _, k := range names {
		v := "ENVI_SANDBOX_" + strings.ToUpper(strings.Map(func(r rune) rune {
			if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '_' {
				return r
			}
			return '_'
		}, k))
		if prev, ok := seen[v]; ok && prev != k {
			return nil, fmt.Errorf("secret names %q and %q collide after sanitizing; rename one. Then Run: envi sandbox boot", prev, k)
		}
		seen[v] = k
		refs[k] = v
	}
	return refs, nil
}

// sandboxIsolate rewrites a normalized compose model so every service joins
// one internal network, publishes nothing, and gets the Envi secrets. It
// returns the generated file and the service count, probe included.
func sandboxIsolate(raw []byte, secrets map[string]string) (string, int, error) {
	var model struct {
		Services map[string]map[string]any `json:"services"`
		Volumes  map[string]any            `json:"volumes"`
	}
	if err := json.Unmarshal(raw, &model); err != nil {
		return "", 0, fmt.Errorf("could not parse the compose model: %w", err)
	}
	if len(model.Services) == 0 {
		return "", 0, fmt.Errorf("the compose model holds no services; fix the file, then Run: docker compose config")
	}
	refs, err := sandboxSecretRefs(secrets)
	if err != nil {
		return "", 0, err
	}
	names := make([]string, 0, len(model.Services))
	for name := range model.Services {
		names = append(names, name)
	}
	sort.Strings(names)
	svcs := map[string]any{}
	for _, name := range names {
		svc := model.Services[name]
		if mode, _ := svc["network_mode"].(string); mode == "host" {
			return "", 0, fmt.Errorf("service %q uses host networking, which the sandbox cannot isolate; remove network_mode. Then Run: envi sandbox boot", name)
		}
		if priv, _ := svc["privileged"].(bool); priv {
			return "", 0, fmt.Errorf("service %q is privileged, which the sandbox refuses; drop privileged. Then Run: envi sandbox boot", name)
		}
		out := map[string]any{}
		for _, k := range []string{"image", "build", "command", "entrypoint", "working_dir", "user", "volumes", "depends_on", "healthcheck"} {
			if v, ok := svc[k]; ok && v != nil {
				out[k] = v
			}
		}
		env := map[string]any{}
		if base, ok := svc["environment"].(map[string]any); ok {
			for k, v := range base {
				env[k] = v
			}
		}
		for k := range secrets {
			env[k] = "${" + refs[k] + "}"
		}
		if len(env) > 0 {
			out["environment"] = env
		}
		out["networks"] = map[string]any{"sandbox": nil}
		svcs[name] = out
	}
	probe := map[string]any{
		"image":    "busybox:1",
		"command":  []any{"sleep", "infinity"},
		"networks": map[string]any{"sandbox": nil},
	}
	if len(secrets) > 0 {
		penv := map[string]any{}
		for k := range secrets {
			penv[k] = "${" + refs[k] + "}"
		}
		probe["environment"] = penv
	}
	svcs["envi-probe"] = probe
	doc := map[string]any{
		"services": svcs,
		"networks": map[string]any{"sandbox": map[string]any{"internal": true}},
	}
	if len(model.Volumes) > 0 {
		vols := map[string]any{}
		for k, v := range model.Volumes {
			if m, ok := v.(map[string]any); ok {
				delete(m, "name")
			}
			vols[k] = v
		}
		doc["volumes"] = vols
	}
	return sandboxYAML(doc), len(svcs), nil
}

// sandboxYAML emits the small subset of YAML the generated file needs.
func sandboxYAML(v any) string {
	var b strings.Builder
	writeSandboxYAML(&b, v, 0)
	return b.String()
}

func writeSandboxYAML(b *strings.Builder, v any, indent int) {
	pad := strings.Repeat(" ", indent)
	switch t := v.(type) {
	case nil:
		b.WriteString("null\n")
	case bool:
		b.WriteString(strconv.FormatBool(t) + "\n")
	case float64:
		b.WriteString(strconv.FormatFloat(t, 'f', -1, 64) + "\n")
	case string:
		b.WriteString(sandboxQuote(t) + "\n")
	case []any:
		if len(t) == 0 {
			b.WriteString("[]\n")
			return
		}
		for _, item := range t {
			b.WriteString(pad + "-")
			writeSandboxNested(b, item, indent)
		}
	case map[string]any:
		if len(t) == 0 {
			b.WriteString("{}\n")
			return
		}
		for _, k := range sandboxSortedKeys(t) {
			b.WriteString(pad + sandboxQuote(k) + ":")
			writeSandboxNested(b, t[k], indent)
		}
	}
}

// writeSandboxNested finishes a "key:" or "-" line: scalars go inline,
// composites start on the next line.
func writeSandboxNested(b *strings.Builder, v any, indent int) {
	switch t := v.(type) {
	case map[string]any:
		if len(t) == 0 {
			b.WriteString(" {}\n")
			return
		}
	case []any:
		if len(t) == 0 {
			b.WriteString(" []\n")
			return
		}
	default:
		b.WriteString(" ")
		writeSandboxYAML(b, v, indent+2)
		return
	}
	b.WriteString("\n")
	writeSandboxYAML(b, v, indent+2)
}

func sandboxSortedKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func sandboxQuote(s string) string {
	bare := true
	for i, r := range s {
		ok := r == '_' || r == '.' || r == '/' || r == '-' || r == '+' || r == ':' ||
			r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9'
		if i == 0 && r >= '0' && r <= '9' {
			ok = false
		}
		if !ok {
			bare = false
			break
		}
	}
	if bare && s != "" {
		return s
	}
	return strconv.Quote(s)
}
