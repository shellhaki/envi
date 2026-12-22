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
type proxyArgs struct {
	Environment string            `json:"environment" jsonschema:"Environment ID from envi_connections"`
	Secret      string            `json:"secret" jsonschema:"Secret name to attach server-side, for example STRIPE_KEY. The value is never returned."`
	Method      string            `json:"method" jsonschema:"HTTP method: GET, POST, PUT, PATCH, DELETE or HEAD"`
	URL         string            `json:"url" jsonschema:"Public https URL on port 443"`
	Headers     map[string]string `json:"headers,omitempty"`
	Body        string            `json:"body,omitempty"`
}
type mintArgs struct {
	Environment string         `json:"environment" jsonschema:"Environment ID from envi_connections"`
	Provider    string         `json:"provider" jsonschema:"github or aws"`
	Name        string         `json:"name" jsonschema:"Mint policy name, for example GITHUB_TOKEN"`
	Scope       map[string]any `json:"scope" jsonschema:"github: repositories and permissions (read/write). aws: actions and resource ARNs. No wildcards."`
	TTLSeconds  int            `json:"ttl_seconds" jsonschema:"Lifetime in seconds, 60-3600 (aws at least 900)"`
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

// callRaw is call without hiding the status, for flows that poll a decision.
func (client agentToolClient) callRaw(ctx context.Context, action string, input any) (int, []byte, error) {
	data, err := client.do(ctx, action, input)
	if err != nil {
		return 0, nil, err
	}
	return data.status, data.body, nil
}

type agentResponse struct {
	status int
	body   []byte
}

func (client agentToolClient) call(ctx context.Context, action string, input any) ([]byte, error) {
	res, err := client.do(ctx, action, input)
	if err != nil {
		return nil, err
	}
	return res.body, nil
}

func (client agentToolClient) do(ctx context.Context, action string, input any) (agentResponse, error) {
	if client.key == "" {
		return agentResponse{}, errors.New("ENVI_AGENT_KEY is missing. Add the agent key to the MCP client's secure environment and reconnect")
	}
	if !strings.HasPrefix(client.key, "envi_agent_") {
		return agentResponse{}, errors.New("ENVI_AGENT_KEY has the wrong format. Use the key issued for this Envi agent and reconnect")
	}
	if action == "whoami" {
		input = map[string]int{"mcp_revision": agentMCPRevision}
	}
	body, err := json.Marshal(input)
	if err != nil {
		return agentResponse{}, err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", client.base+"/agent/"+action, bytes.NewReader(body))
	if err != nil {
		return agentResponse{}, errors.New("invalid Envi API URL")
	}
	req.Header.Set("Authorization", "Bearer "+client.key)
	req.Header.Set("Content-Type", "application/json")
	res, err := client.http.Do(req)
	if err != nil {
		return agentResponse{}, errors.New("Envi unavailable; check the result before retrying a change")
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if err != nil || !json.Valid(data) {
		return agentResponse{}, errors.New("invalid Envi response")
	}
	if res.StatusCode == http.StatusForbidden {
		if action == "runtime" || action == "proxy" || action == "mint" {
			return agentResponse{res.StatusCode, data}, nil
		}
		switch action {
		case "whoami":
			return agentResponse{}, errors.New("Envi rejected the agent key. Check the API URL and whether the agent is active or expired")
		case "readiness", "placeholders":
			return agentResponse{}, errors.New("Environment unavailable to this agent. Check its ID and permissions with envi_connections")
		case "runtime":
			return agentResponse{}, errors.New("Task access is unavailable. Check project task permissions and required approvals with envi_readiness")
		}
	}
	if res.StatusCode == http.StatusBadRequest && action == "placeholders" {
		return agentResponse{}, errors.New(`Use 1–100 valid environment variable names, for example keys: ["DATABASE_URL"] or keys: [{"name":"DATABASE_URL"}]. Check environment ID, description (240 characters), how_to_get (480 characters) and optional (boolean)`)
	}
	if res.StatusCode >= 300 {
		return agentResponse{}, fmt.Errorf("Envi request failed (%d)", res.StatusCode)
	}
	return agentResponse{res.StatusCode, data}, nil
}

// This is the Envi tool contract, independent of the MCP wire protocol and
// the CLI release string (local builds always use dev-envii).
const agentMCPRevision = 5

const fallbackInstructions = "Verify the agent ID with envi_whoami and check envi_connections before accessing any project. Request names through envi_placeholders with description, how_to_get and optional. Send separate calls for dev and prod using their environment IDs. Tell the owner to switch environments in Dashboard → Secrets to see each set. Check production permission and ask for authorization before making production changes. Never include values. Check envi_readiness before authorized tasks. Never reveal secrets or deploy without explicit permission."

func (client agentToolClient) instructions() string {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	data, err := client.call(ctx, "whoami", struct{}{})
	var info struct {
		MCP struct {
			Instructions string `json:"instructions"`
		} `json:"mcp"`
	}
	if err != nil || json.Unmarshal(data, &info) != nil || strings.TrimSpace(info.MCP.Instructions) == "" {
		return fallbackInstructions
	}
	return info.MCP.Instructions
}

func (a App) agentMCP() int {
	key := os.Getenv("ENVI_AGENT_KEY")
	base := strings.TrimRight(os.Getenv("ENVI_API_URL"), "/")
	if base == "" {
		base = DefaultAPIURL
	}
	u, err := url.Parse(base)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1")) {
		fmt.Fprintln(a.Err, "ENVI_API_URL must be a valid HTTPS API origin or a loopback HTTP URL.")
		return ExitConfig
	}
	client := agentToolClient{base, key, &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("redirect refused") }}}
	s := mcp.NewServer(&mcp.Implementation{Name: "envi", Version: a.Version}, &mcp.ServerOptions{Instructions: client.instructions()})
	agentTool[struct{}](s, client, "whoami", "Verify identity, check mcp.update_available and follow mcp.instructions for this session")
	agentTool[struct{}](s, client, "discover", "List grants, projects, environments, operations and permitted names")
	agentTool[requestArgs](s, client, "request", "Send a short access request to the workspace owner. The owner must assign a named grant separately.")
	agentTool[struct{}](s, client, "requests", "Check request decisions")
	agentTool[grantArgs](s, client, "activity", "List recent actions for one grant")
	agentTool[grantArgs](s, client, "use", "Check the configured service status using a grant ID with use permission from envi_discover")
	agentTool[grantArgs](s, client, "read", "Reveal a raw value only when explicitly requested and authorized")
	agentTool[grantArgs](s, client, "delete", "Delete the granted secret")
	agentTool[writeArgs](s, client, "create", "Create a missing secret")
	agentTool[writeArgs](s, client, "update", "Replace an existing secret")
	agentTool[proxyArgs](s, client, "proxy", "Call an https API with a secret Envi attaches server-side; you receive only the response, never the value. Requests outside the proxy policy wait for a person to answer the approval card in Secrets.")
	agentTool[mintArgs](s, client, "mint", "Mint a short-lived scoped credential (GitHub App token or AWS session) instead of receiving a long-lived key. Scope outside policy waits for a person to answer the approval card in Secrets.")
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
