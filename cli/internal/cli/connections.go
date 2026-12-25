package cli

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type envCreate struct {
	Connection string `json:"connection"`
	Name       string `json:"name"`
	Production bool   `json:"production,omitempty"`
}
type requestedName struct {
	Optional    bool   `json:"optional,omitempty"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	HowToGet    string `json:"how_to_get,omitempty"`
}

func (key *requestedName) UnmarshalJSON(data []byte) error {
	if len(data) > 0 && data[0] == '"' {
		return json.Unmarshal(data, &key.Name)
	}
	type plain requestedName
	return json.Unmarshal(data, (*plain)(key))
}

type placeholderInput struct {
	Environment string          `json:"environment"`
	Keys        []requestedName `json:"keys"`
}
type checkInput struct {
	Environment string `json:"environment"`
}
type taskInput struct {
	Environment string   `json:"environment"`
	Task        string   `json:"task,omitempty"`
	Command     []string `json:"command,omitempty" jsonschema:"Exact command to run, as an argv array, for example [\"npm\",\"run\",\"deploy\"]"`
	Description string   `json:"description,omitempty" jsonschema:"Plain English: what this command does, shown to the person approving it"`
	Action      string   `json:"action" jsonschema:"list, preview, start, status or stop"`
}

// recipientKey is the public key values are sealed to for this process: post-quantum, or X25519 when the
// server is too old for that. The private key holds both halves, so it opens either.
type recipientKey struct {
	mu             sync.Mutex
	current, older string
}

func (r *recipientKey) get() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.current
}

func (r *recipientKey) fallBack() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	changed := r.current != r.older
	r.current = r.older
	return changed
}

func connectionTools(session context.Context, s *mcp.Server, client agentToolClient) error {
	private, err := newPostQuantumKey()
	if err != nil {
		return err
	}
	public, err := publicKeyOf(private)
	if err != nil {
		return err
	}
	classic, err := publicKeyOf(private[32:])
	if err != nil {
		return err
	}
	box := &recipientKey{current: base64.StdEncoding.EncodeToString(public), older: base64.StdEncoding.EncodeToString(classic)}
	tasks := map[string][]string{}
	if raw := os.Getenv("ENVI_AGENT_TASKS"); raw != "" && json.Unmarshal([]byte(raw), &tasks) != nil {
		return errors.New("ENVI_AGENT_TASKS must map task names to command arrays")
	}
	agentTool[struct{}](s, client, "connections", "List connected projects, environment IDs and setup permissions")
	agentTool[envCreate](s, client, "environment", "Create an environment on a connected project")
	names := make([]string, 0, len(tasks))
	for name, argv := range tasks {
		if strings.TrimSpace(name) == "" || len(argv) == 0 || strings.TrimSpace(argv[0]) == "" {
			return errors.New("ENVI_AGENT_TASKS entries need a name and a non-empty command array")
		}
		names = append(names, name)
	}
	sort.Strings(names)
	readiness := func(ctx context.Context, action, env string, keys []requestedName) (map[string]any, error) {
		data, err := client.call(ctx, action, map[string]any{"environment": env, "keys": keys, "recipient": box.get()})
		if err != nil && action == "placeholders" && box.fallBack() {
			// A server from before X-Wing refuses the longer key. Any other mistake fails again below.
			data, err = client.call(ctx, action, map[string]any{"environment": env, "keys": keys, "recipient": box.get()})
		}
		if err != nil {
			return nil, err
		}
		var state map[string]any
		if err := json.Unmarshal(data, &state); err != nil {
			return nil, err
		}
		state["tasks"] = names
		if len(names) == 0 {
			state["task_setup"] = "Send envi_task start with command (exact argv) and description (plain English, what it does)."
		}
		return state, nil
	}
	registerInventory := func(name, description string) {
		mcp.AddTool(s, &mcp.Tool{Name: name, Description: description}, func(ctx context.Context, _ *mcp.CallToolRequest, in checkInput) (*mcp.CallToolResult, any, error) {
			state, err := readiness(ctx, "readiness", in.Environment, nil)
			return nil, state, err
		})
	}
	registerInventory("envi_expected", "List this agent's declared secret names in an environment, including unfilled requests, setup guidance and available version metadata. An empty inventory means no requests were declared. Inspect app config to find undeclared requirements.")
	registerInventory("envi_readiness", "Check declared secrets, required missing names and session task approvals. Does not test services or infrastructure.")
	mcp.AddTool(s, &mcp.Tool{
		Name:        "envi_placeholders",
		Description: `Declare secret names. Example: {"environment":"<id>","keys":[{"name":"DATABASE_URL","description":"Application database","how_to_get":"Ask the project owner"}]}. Strings such as "DATABASE_URL" are accepted as shorthand. Use optional:true only when the app can run without the key. Never include credential values.`,
		InputSchema: json.RawMessage(`{"type":"object","required":["environment","keys"],"properties":{"environment":{"type":"string"},"keys":{"type":"array","items":{"anyOf":[{"type":"string"},{"type":"object","required":["name"],"properties":{"name":{"type":"string"},"description":{"type":"string"},"how_to_get":{"type":"string"},"optional":{"type":"boolean"}}}]}}}}`),
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in placeholderInput) (*mcp.CallToolResult, any, error) {
		state, err := readiness(ctx, "placeholders", in.Environment, in.Keys)
		return nil, state, err
	})
	var mu sync.Mutex
	running := map[[2]string]*taskState{}
	mcp.AddTool(s, &mcp.Tool{Name: "envi_task", Description: "Run a command with this environment\u2019s secrets. Send command (argv array) and description (plain English, what it does); a person approves once or always allows this command from their notifications. Start waits for their decision, then answers with the result: completed, failed with an exit_code, or running if it takes longer. Output is never returned, because it could contain secrets. Status with the same command checks it again; status without a command lists everything this session started. Closing the session stops its commands. Preview reveals variable names only and never runs anything."}, func(ctx context.Context, _ *mcp.CallToolRequest, in taskInput) (*mcp.CallToolResult, any, error) {
		if in.Action == "list" || in.Action == "preview" {
			state, err := readiness(ctx, "readiness", in.Environment, nil)
			if err != nil {
				return nil, nil, err
			}
			allowed, _ := state["runtime_allowed"].(bool)
			ready, _ := state["runtime_ready"].(bool)
			result := map[string]any{
				"tasks": names, "runtime_allowed": allowed, "runtime_ready": ready,
				"missing_required": state["missing_required"], "blocked_required": state["blocked_required"],
				"inventory": state["inventory"],
			}
			if len(names) == 0 {
				result["task_setup"] = state["task_setup"]
			}
			if in.Action == "preview" {
				argv := tasks[in.Task]
				if len(in.Command) > 0 {
					argv = in.Command
				}
				if len(argv) == 0 {
					return nil, nil, errors.New("Send command (exact argv) and description (plain English, what it does)")
				}
				var keys []struct {
					Name     string
					Runnable bool
				}
				encoded, err := json.Marshal(state["keys"])
				if err != nil || json.Unmarshal(encoded, &keys) != nil {
					return nil, nil, errors.New("Invalid Envi environment inventory")
				}
				variables := []string{}
				for _, key := range keys {
					if !key.Runnable {
						continue
					}
					if strings.HasPrefix(strings.ToUpper(key.Name), "ENVI_") {
						ready = false
						result["reserved_variable"] = key.Name
						continue
					}
					variables = append(variables, key.Name)
				}
				result["task"] = in.Task
				result["executable"] = filepath.Base(argv[0])
				result["argument_count"] = len(argv) - 1
				result["secret_variables"] = variables
				result["runtime_ready"] = ready
			}
			return nil, result, nil
		}
		argv := tasks[in.Task]
		if len(in.Command) > 0 {
			argv = in.Command
			if in.Task == "" {
				in.Task = strings.Join(in.Command, " ")
				if len(in.Task) > 128 {
					sum := sha256.Sum256([]byte(in.Task))
					in.Task = in.Task[:111] + "-" + hex.EncodeToString(sum[:8])
				}
			}
		}
		id := [2]string{in.Environment, in.Task}
		if in.Action == "status" || in.Action == "stop" {
			mu.Lock()
			defer mu.Unlock()
			if in.Task == "" {
				if in.Action == "stop" {
					return nil, nil, errors.New("Send the command to stop")
				}
				all := reportAll(running, in.Environment)
				if len(all) == 0 {
					return nil, (&taskState{Status: "not_started"}).report(""), nil
				}
				return nil, map[string]any{"commands": all}, nil
			}
			current := running[id]
			if current == nil {
				return nil, (&taskState{Status: "not_started"}).report(in.Task), nil
			}
			if in.Action == "stop" && current.Status == "running" {
				current.stopping = true
				_ = current.cmd.Process.Kill()
				mu.Unlock()
				current.settle(ctx, taskPatience)
				mu.Lock()
			}
			return nil, current.report(in.Task), nil
		}
		if in.Action != "start" || len(argv) == 0 {
			return nil, nil, errors.New("Send action start with command (exact argv) and description")
		}
		if strings.TrimSpace(in.Description) == "" {
			return nil, nil, errors.New("Send a plain-English description of what this command does; the person approving it reads that first")
		}
		// Take the slot before waiting for a person, so the same command can't start twice.
		job := &taskState{Status: "waiting", finished: make(chan struct{})}
		mu.Lock()
		if current := running[id]; current != nil && (current.Status == "waiting" || current.Status == "running") {
			mu.Unlock()
			return nil, nil, errors.New("This command is already " + current.Status + ". Check it with action status")
		}
		running[id] = job
		mu.Unlock()
		defer func() {
			mu.Lock()
			defer mu.Unlock()
			if job.Status == "waiting" {
				delete(running, id)
			}
		}()
		// The wrapper fingerprints what the task will run before asking for
		// secrets. If a person must approve this exact code, wait for their
		// decision instead of failing.
		cwd, err := os.Getwd()
		if err != nil {
			return nil, nil, err
		}
		fingerprint, changed, err := taskFingerprint(cwd, argv)
		if err != nil {
			return nil, nil, err
		}
		wait := 5 * time.Minute
		if raw := os.Getenv("ENVI_TASK_APPROVAL_TIMEOUT_SECONDS"); raw != "" {
			if seconds, err := strconv.Atoi(raw); err == nil && seconds >= 0 && seconds <= 3600 {
				wait = time.Duration(seconds) * time.Second
			}
		}
		deadline := time.Now().Add(wait)
		var data []byte
		for {
			status, body, err := client.callRaw(ctx, "runtime", map[string]any{
				"environment": in.Environment, "recipient": box.get(),
				"task": map[string]any{
					"name": in.Task, "argv": argv,
					"fingerprint": fingerprint, "changed_files": changed,
					"description": in.Description,
				},
			})
			if err != nil {
				return nil, nil, err
			}
			if status == 200 {
				data = body
				break
			}
			var refusal struct {
				Message  string `json:"message"`
				Approval struct {
					Status string `json:"status"`
					Reason string `json:"reason"`
				} `json:"approval"`
			}
			_ = json.Unmarshal(body, &refusal)
			if refusal.Approval.Status == "denied" {
				return nil, nil, errors.New("A person denied this exact command. Do not retry it unchanged")
			}
			if refusal.Approval.Status != "pending" {
				if refusal.Message != "" {
					return nil, nil, errors.New(refusal.Message)
				}
				return nil, nil, errors.New("Task access is unavailable. Check project task permissions and required approvals with envi_readiness")
			}
			if time.Now().After(deadline) {
				return nil, nil, errors.New("Still waiting for a person to answer. Ask them to open the bell in the Envi dashboard, then start it again")
			}
			select {
			case <-ctx.Done():
				return nil, nil, ctx.Err()
			case <-time.After(3 * time.Second):
			}
			// The code may have changed while waiting; approval binds to the
			// fingerprint that was approved, so recompute before each retry.
			fingerprint, changed, err = taskFingerprint(cwd, argv)
			if err != nil {
				return nil, nil, err
			}
		}
		// Approval bound to the fingerprint above; if the tree moved after it
		// was granted, do not run different code on that approval.
		if again, _, err := taskFingerprint(cwd, argv); err != nil || again != fingerprint {
			return nil, nil, errors.New("The code changed after approval. Start the task again so the new code can be approved")
		}
		var result struct {
			Boxes []struct{ Name, Box string }
		}
		if json.Unmarshal(data, &result) != nil || result.Boxes == nil {
			return nil, nil, errors.New("missing runtime approvals")
		}
		cmd := exec.CommandContext(session, argv[0], argv[1:]...)
		for _, k := range []string{"PATH", "HOME", "TMPDIR", "LANG", "SystemRoot"} {
			if v, ok := os.LookupEnv(k); ok {
				cmd.Env = append(cmd.Env, k+"="+v)
			}
		}
		for _, item := range result.Boxes {
			if strings.HasPrefix(strings.ToUpper(item.Name), "ENVI_") {
				return nil, nil, errors.New("reserved environment variable")
			}
			box, err := base64.StdEncoding.DecodeString(item.Box)
			if err != nil {
				return nil, nil, err
			}
			plain, err := sealedOpen(private, box, []byte("secret|"+in.Environment+"|"+item.Name))
			if err != nil {
				return nil, nil, errors.New("could not open the approved secrets. Start the command again")
			}
			cmd.Env = append(cmd.Env, item.Name+"="+string(plain))
		}
		if err := cmd.Start(); err != nil {
			return nil, nil, errors.New("could not start configured task")
		}
		cmd.Env = nil
		mu.Lock()
		job.cmd, job.Status = cmd, "running"
		mu.Unlock()
		go func() {
			err := cmd.Wait()
			mu.Lock()
			job.end(err)
			result := "completed"
			if job.Status != "completed" {
				result = "failed"
			}
			mu.Unlock()
			if client.session != "" {
				_, _ = client.call(session, "task_result", map[string]string{"environment": in.Environment, "task": in.Task, "result": result})
			}
		}()
		job.settle(ctx, taskPatience)
		mu.Lock()
		defer mu.Unlock()
		return nil, job.report(in.Task), nil
	})
	return nil
}
