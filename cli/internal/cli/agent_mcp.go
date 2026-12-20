package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type agentToolClient struct {
	base, key string
	http      *http.Client
}
type grantArgs struct {
	Grant   string `json:"grant" jsonschema:"Grant ID from envi_discover"`
	Request string `json:"request,omitempty" jsonschema:"Approved single-use request ID"`
}
type writeArgs struct {
	Request string `json:"request,omitempty"`
	Grant   string `json:"grant"`
	Value   string `json:"value"`
}
type requestArgs struct {
	Reason string `json:"reason" jsonschema:"Brief reason without credentials, up to 80 characters"`
}

func agentTool[T any](server *mcp.Server, client agentToolClient, action, description string) {
	mcp.AddTool(server, &mcp.Tool{Name: "envi_" + action, Description: description}, func(ctx context.Context, _ *mcp.CallToolRequest, input T) (*mcp.CallToolResult, any, error) {
		data, err := client.call(ctx, action, input)
		if err != nil {
			return nil, nil, err
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(data)}}}, nil, nil
	})
}

func (client agentToolClient) call(ctx context.Context, action string, input any) ([]byte, error) {
	body, err := json.Marshal(input)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", client.base+"/agent/"+action, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("invalid Envi API URL")
	}
	req.Header.Set("Authorization", "Bearer "+client.key)
	req.Header.Set("Content-Type", "application/json")
	res, err := client.http.Do(req)
	if err != nil {
		return nil, errors.New("Envi unavailable; check the result before retrying a change")
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if err != nil || !json.Valid(data) {
		return nil, errors.New("invalid Envi response")
	}
	if res.StatusCode >= 300 {
		return nil, fmt.Errorf("Envi request failed (%d)", res.StatusCode)
	}
	return data, nil
}
func (a App) agentMCP() int {
	key := os.Getenv("ENVI_AGENT_KEY")
	base := strings.TrimRight(os.Getenv("ENVI_API_URL"), "/")
	if base == "" {
		base = DefaultAPIURL
	}
	u, err := url.Parse(base)
	if !strings.HasPrefix(key, "envi_agent_") || err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1")) {
		fmt.Fprintln(a.Err, "Set ENVI_AGENT_KEY and use an HTTPS ENVI_API_URL or localhost.")
		return ExitConfig
	}
	client := agentToolClient{base, key, &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("redirect refused") }}}
	s := mcp.NewServer(&mcp.Implementation{Name: "envi", Version: a.Version}, nil)
	agentTool[struct{}](s, client, "whoami", "Show this agent and current scopes")
	agentTool[struct{}](s, client, "discover", "List grants, projects, environments, operations and permitted names")
	agentTool[requestArgs](s, client, "request", "Ask the workspace owner for access")
	agentTool[struct{}](s, client, "requests", "Check request decisions")
	agentTool[grantArgs](s, client, "activity", "List recent actions for one grant")
	agentTool[grantArgs](s, client, "use", "Check the configured service status without returning the credential")
	agentTool[grantArgs](s, client, "read", "Reveal a raw value only when explicitly requested and authorized")
	agentTool[grantArgs](s, client, "delete", "Delete the granted secret")
	agentTool[writeArgs](s, client, "create", "Create a missing secret")
	agentTool[writeArgs](s, client, "update", "Replace an existing secret")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := connectionTools(ctx, s, client); err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitConfig
	}
	if err := s.Run(ctx, &mcp.StdioTransport{}); err != nil {
		fmt.Fprintln(a.Err, "MCP transport stopped")
		return ExitAPI
	}
	return ExitOK
}
