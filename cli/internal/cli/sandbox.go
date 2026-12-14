package cli

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const sandboxUsage = `usage: envi sandbox <command> [flags]

Commands:
  replay [proof...]   Reset the stack and replay proofs against a clean boot
  boot                Boot this stack isolated: internal network, secrets injected
  down                Take the isolated stack down and remove its volumes
  exec -- <cmd>       Run a command in the probe container on the isolated network

Flags:
  --dir <path>     stack directory holding compose.yml (default: this folder)
  --target <url>   base URL of the booted stack, replay only (default: the proof's target)
  --once           boot and run once instead of twice, replay only
  --env <name>     Envi environment to inject, boot only (default: the linked one)

Replay boots the stack clean, runs every proof, then resets and runs them
all again. A proof counts as reproduced only when it passes on every boot.
It exits 1 when a proof does not reproduce.`

// sandboxProof is one finding's reproduction: a fixed request sequence plus
// what the buggy response looks like. See sandbox/PROOF_FORMAT.md.
type sandboxProof struct {
	ID     string        `json:"id"`
	Title  string        `json:"title"`
	Target string        `json:"target"`
	Steps  []sandboxStep `json:"steps"`
}

type sandboxStep struct {
	Name    string            `json:"name"`
	Method  string            `json:"method"`
	Path    string            `json:"path"`
	Headers map[string]string `json:"headers"`
	Body    any               `json:"body"`
	Repeat  struct {
		Count int `json:"count"`
	} `json:"repeat"`
	Expect struct {
		Status      int    `json:"status"`
		Contains    string `json:"contains"`
		NotContains string `json:"not_contains"`
	} `json:"expect"`
}

func loadSandboxProof(path string) (sandboxProof, error) {
	var p sandboxProof
	raw, err := os.ReadFile(path)
	if err != nil {
		return p, fmt.Errorf("read %s: %w", path, err)
	}
	if err := json.Unmarshal(raw, &p); err != nil {
		return p, fmt.Errorf("%s is not valid JSON (%v); fix the file and replay again", path, err)
	}
	if p.ID == "" || len(p.Steps) == 0 {
		return p, fmt.Errorf("%s needs an id and at least one step", path)
	}
	return p, nil
}

// runSandboxProof sends every step to a booted stack. Bodies are never
// printed: a proof can look for a secret, and the terminal must not show it.
func runSandboxProof(client *http.Client, target string, p sandboxProof) error {
	for i := range p.Steps {
		if err := runSandboxStep(client, target, p.Steps[i]); err != nil {
			name := p.Steps[i].Name
			if name == "" {
				name = fmt.Sprintf("step %d", i+1)
			}
			return fmt.Errorf("step %q: %w", name, err)
		}
	}
	return nil
}

func runSandboxStep(client *http.Client, target string, s sandboxStep) error {
	count := s.Repeat.Count
	if count < 1 {
		count = 1
	}
	if count == 1 {
		return sendSandboxStep(client, target, s)
	}
	var wg sync.WaitGroup
	errs := make([]error, count)
	for i := 0; i < count; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			errs[i] = sendSandboxStep(client, target, s)
		}(i)
	}
	wg.Wait()
	bad := 0
	var first error
	for _, err := range errs {
		if err != nil {
			bad++
			if first == nil {
				first = err
			}
		}
	}
	if bad > 0 {
		return fmt.Errorf("%d of %d requests failed; first: %w", bad, count, first)
	}
	return nil
}

func sendSandboxStep(client *http.Client, target string, s sandboxStep) error {
	method := s.Method
	if method == "" {
		method = "GET"
	}
	var body io.Reader
	if s.Body != nil {
		raw, err := json.Marshal(s.Body)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, target+s.Path, body)
	if err != nil {
		return fmt.Errorf("bad request target: %w", err)
	}
	for k, v := range s.Headers {
		req.Header.Set(k, v)
	}
	if s.Body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("request failed (%v); is the stack up? Run: docker compose ps", err)
	}
	defer resp.Body.Close()
	got, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}
	if s.Expect.Status != 0 && resp.StatusCode != s.Expect.Status {
		return fmt.Errorf("want status %d, got %d", s.Expect.Status, resp.StatusCode)
	}
	if s.Expect.Contains != "" && !strings.Contains(string(got), s.Expect.Contains) {
		return fmt.Errorf("response body misses the expected text")
	}
	if s.Expect.NotContains != "" && strings.Contains(string(got), s.Expect.NotContains) {
		return fmt.Errorf("response body holds text that must be absent")
	}
	return nil
}

// sandbox runs `envi sandbox ...`. The demo stack needs no Envi session: its
// secrets are canaries the stack boots with, so replay works offline.
func (a App) sandbox(args []string) int {
	if len(args) == 0 || args[0] == "help" || args[0] == "--help" || args[0] == "-h" {
		fmt.Fprintln(a.Out, sandboxUsage)
		if len(args) == 0 {
			return ExitUsage
		}
		return ExitOK
	}
	switch args[0] {
	case "replay":
	case "boot", "down", "exec":
		return a.sandboxBoot(args)
	default:
		fmt.Fprintf(a.Err, "unknown sandbox command %q\n%s\n", args[0], sandboxUsage)
		return ExitUsage
	}
	fs := flag.NewFlagSet("sandbox replay", flag.ContinueOnError)
	fs.SetOutput(a.Err)
	dir := fs.String("dir", "", "stack directory holding compose.yml and proofs/")
	target := fs.String("target", "", "base URL of the booted stack")
	once := fs.Bool("once", false, "boot and run once instead of twice")
	if err := fs.Parse(args[1:]); err != nil {
		return ExitUsage
	}
	proofArgs := fs.Args()
	cwd, err := os.Getwd()
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	if *dir == "" {
		*dir = cwd
	}
	if _, err := os.Stat(filepath.Join(*dir, "compose.yml")); err != nil {
		fmt.Fprintln(a.Err, "no compose.yml in "+*dir+"; run it in the stack directory, e.g. Run: envi sandbox replay --dir sandbox/demo")
		return ExitConfig
	}
	paths := proofArgs
	if len(paths) == 0 {
		found, err := filepath.Glob(filepath.Join(*dir, "proofs", "*.json"))
		if err != nil || len(found) == 0 {
			fmt.Fprintln(a.Err, "no proofs in "+filepath.Join(*dir, "proofs")+"; write one covering the bug, then Run: envi sandbox replay")
			return ExitUsage
		}
		sort.Strings(found)
		paths = found
	}
	proofs := make([]sandboxProof, 0, len(paths))
	for _, path := range paths {
		p, err := loadSandboxProof(path)
		if err != nil {
			fmt.Fprintln(a.Err, err)
			return ExitUsage
		}
		proofs = append(proofs, p)
	}
	base := *target
	if base == "" {
		base = proofs[0].Target
	}
	if out, err := exec.Command("docker", "compose", "version").CombinedOutput(); err != nil {
		fmt.Fprintf(a.Err, "replay boots the stack with Docker, which is not answering (%s). Install Docker Desktop: https://docs.docker.com/get-docker", strings.TrimSpace(string(out)))
		return ExitConfig
	}
	passes := 2
	if *once {
		passes = 1
	}
	client := &http.Client{Timeout: 15 * time.Second}
	failed := map[string]bool{}
	for pass := 1; pass <= passes; pass++ {
		fmt.Fprintf(a.Out, "Boot %d: resetting the stack...\n", pass)
		if err := sandboxReset(*dir); err != nil {
			fmt.Fprintln(a.Err, err)
			return ExitAPI
		}
		if err := sandboxWait(client, base); err != nil {
			fmt.Fprintln(a.Err, err)
			return ExitAPI
		}
		for _, p := range proofs {
			if failed[p.ID] {
				continue
			}
			if err := runSandboxProof(client, base, p); err != nil {
				failed[p.ID] = true
				fmt.Fprintf(a.Out, "FAIL %s %s: %v\n", p.ID, p.Title, err)
				continue
			}
			fmt.Fprintf(a.Out, "PASS %s %s\n", p.ID, p.Title)
		}
	}
	if len(failed) > 0 {
		ids := []string{}
		for _, p := range proofs {
			if failed[p.ID] {
				ids = append(ids, p.ID)
			}
		}
		fmt.Fprintf(a.Out, "%d of %d proofs did not reproduce on every boot: %s\n", len(ids), len(proofs), strings.Join(ids, ", "))
		return 1
	}
	fmt.Fprintf(a.Out, "All %d proofs reproduced on every boot.\n", len(proofs))
	return ExitOK
}

// sandboxReset wipes the stack's volumes and boots it clean.
func sandboxReset(dir string) error {
	down := exec.Command("docker", "compose", "down", "-v")
	down.Dir = dir
	if out, err := down.CombinedOutput(); err != nil {
		return fmt.Errorf("could not reset the stack (%s); Run: docker compose down -v in %s", firstLine(out), dir)
	}
	up := exec.Command("docker", "compose", "up", "-d", "--build")
	up.Dir = dir
	if out, err := up.CombinedOutput(); err != nil {
		return fmt.Errorf("could not boot the stack (%s); Run: docker compose up -d --build in %s and read the error", firstLine(out), dir)
	}
	return nil
}

// sandboxWait polls the stack's health check until it answers.
func sandboxWait(client *http.Client, target string) error {
	deadline := time.Now().Add(90 * time.Second)
	for {
		resp, err := client.Get(target + "/healthz")
		if err == nil {
			io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
			resp.Body.Close()
			if resp.StatusCode == 200 {
				return nil
			}
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("the stack did not answer at %s within 90 seconds; Run: docker compose ps", target)
		}
		time.Sleep(500 * time.Millisecond)
	}
}

func firstLine(out []byte) string {
	if line, _, _ := strings.Cut(string(bytes.TrimSpace(out)), "\n"); line != "" {
		return line
	}
	return "no output"
}
