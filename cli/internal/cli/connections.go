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
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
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
	Task        string `json:"task"`
	Action      string `json:"action" jsonschema:"start, status or stop"`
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
	request := func(ctx context.Context, action, env string, keys []requestedName) (*mcp.CallToolResult, any, error) {
		data, err := client.call(ctx, action, map[string]any{"environment": env, "keys": keys, "recipient": recipient})
		if err != nil {
			return nil, nil, err
		}
		var state map[string]any
		if err := json.Unmarshal(data, &state); err != nil {
			return nil, nil, err
		}
		names := []string{}
		for name := range tasks {
			names = append(names, name)
		}
		state["tasks"] = names
		return nil, state, nil
	}
	mcp.AddTool(s, &mcp.Tool{Name: "envi_placeholders", Description: "Declare required secret names in Secrets. Never include values."}, func(ctx context.Context, _ *mcp.CallToolRequest, in placeholderInput) (*mcp.CallToolResult, any, error) {
		return request(ctx, "placeholders", in.Environment, in.Keys)
	})
	mcp.AddTool(s, &mcp.Tool{Name: "envi_readiness", Description: "Check missing names, runtime approval and local task names"}, func(ctx context.Context, _ *mcp.CallToolRequest, in checkInput) (*mcp.CallToolResult, any, error) {
		return request(ctx, "readiness", in.Environment, nil)
	})
	var mu sync.Mutex
	running := map[[2]string]*taskState{}
	mcp.AddTool(s, &mcp.Tool{Name: "envi_task", Description: "Start, stop or inspect a developer-configured local task. No logs or credentials returned."}, func(ctx context.Context, _ *mcp.CallToolRequest, in taskInput) (*mcp.CallToolResult, any, error) {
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
		if json.Unmarshal(data, &result) != nil || len(result.Boxes) == 0 {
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
