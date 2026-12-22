package cli

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAgentInstructions(t *testing.T) {
	for _, test := range []struct{ name, response, want string }{
		{"current", `{"mcp":{"instructions":"current guidance"},"agent":{"name":"untrusted"}}`, "current guidance"},
		{"legacy", `{"agent":{"name":"untrusted"}}`, fallbackInstructions},
		{"invalid", "unavailable", fallbackInstructions},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var input struct {
					Revision int `json:"mcp_revision"`
				}
				if r.URL.Path != "/agent/whoami" || r.Method != "POST" || json.NewDecoder(r.Body).Decode(&input) != nil || input.Revision != agentMCPRevision {
					t.Error("expected versioned identity check")
				}
				_, _ = w.Write([]byte(test.response))
			}))
			defer server.Close()
			client := agentToolClient{server.URL, "envi_agent_test", server.Client(), ""}
			if got := client.instructions(); got != test.want {
				t.Errorf("instructions: %q", got)
			}
		})
	}
}
