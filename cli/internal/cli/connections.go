package cli

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"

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
	Environment string `json:"environment"`
	Task        string `json:"task,omitempty"`
	Action      string `json:"action" jsonschema:"list, preview, start, status or stop"`
}
type taskState struct {
	cmd    *exec.Cmd
	Status string `json:"status"`
}

func connectionTools(session context.Context, s *mcp.Server, client agentToolClient) error {
	private, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	recipient := base64.StdEncoding.EncodeToString(private.PublicKey().Bytes())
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
		data, err := client.call(ctx, action, map[string]any{"environment": env, "keys": keys, "recipient": recipient})
		if err != nil {
			return nil, err
		}
		var state map[string]any
		if err := json.Unmarshal(data, &state); err != nil {
			return nil, err
		}
		state["tasks"] = names
		if len(names) == 0 {
			state["task_setup"] = "No local tasks configured. Ask the developer to set ENVI_AGENT_TASKS in the MCP client."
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
	mcp.AddTool(s, &mcp.Tool{Name: "envi_task", Description: "List local tasks or preview a task for an environment. Use start, status or stop for execution. Preview reveals variable names only and never runs the task."}, func(ctx context.Context, _ *mcp.CallToolRequest, in taskInput) (*mcp.CallToolResult, any, error) {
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
				if len(argv) == 0 {
					return nil, nil, errors.New("Task is not configured. Use envi_task with action list")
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
		mu.Lock()
		defer mu.Unlock()
		id := [2]string{in.Environment, in.Task}
		current := running[id]
		if in.Action == "status" || in.Action == "stop" {
			if current == nil {
				return nil, map[string]string{"status": "idle"}, nil
			}
			if in.Action == "stop" && current.Status == "running" {
				_ = current.cmd.Process.Kill()
			}
			return nil, map[string]string{"status": current.Status}, nil
		}
		argv := tasks[in.Task]
		if in.Action != "start" || len(argv) == 0 || current != nil && current.Status == "running" {
			return nil, nil, errors.New("choose an available idle task")
		}
		data, err := client.call(ctx, "runtime", map[string]string{"environment": in.Environment, "recipient": recipient})
		if err != nil {
			return nil, nil, err
		}
		var result struct{ Boxes []struct{ Name, Box string } }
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
			plain, err := sealedOpen(private.Bytes(), box, []byte("secret|"+in.Environment+"|"+item.Name))
			if err != nil {
				return nil, nil, errors.New("renew runtime approval in Secrets")
			}
			cmd.Env = append(cmd.Env, item.Name+"="+string(plain))
		}
		if err := cmd.Start(); err != nil {
			return nil, nil, errors.New("could not start configured task")
		}
		cmd.Env = nil
		job := &taskState{cmd: cmd, Status: "running"}
		running[id] = job
		go func() {
			err := cmd.Wait()
			mu.Lock()
			defer mu.Unlock()
			job.Status = "completed"
			if err != nil {
				job.Status = "failed"
			}
		}()
		return nil, map[string]string{"status": "started"}, nil
	})
	return nil
}
