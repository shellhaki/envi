package cli

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// mintCommand is `envi mint`: an agent asks Envi for a short-lived scoped
// credential (GitHub App token or AWS session) instead of a long-lived key.
// Outside policy it waits for a person to answer the card in Secrets. The
// credential JSON goes to stdout for the calling agent; diagnostics to stderr.
func (a App) mintCommand(args []string) int {
	fs := flag.NewFlagSet("mint", flag.ContinueOnError)
	fs.SetOutput(a.Err)
	env := fs.String("env", "", "environment ID (from envi_connections)")
	provider := fs.String("provider", "", "github or aws")
	name := fs.String("name", "", "mint policy name, for example GITHUB_TOKEN")
	scopeJSON := fs.String("scope", "", "scope JSON, for example {\"repositories\":[\"sintry\"],\"permissions\":{\"contents\":\"read\"}}")
	ttl := fs.Int("ttl", 3600, "lifetime in seconds (60-3600, aws at least 900)")
	wait := fs.Int("wait", 300, "seconds to wait for approval (0 = do not wait)")
	if err := fs.Parse(args); err != nil {
		return ExitUsage
	}
	var scope map[string]any
	if *env == "" || *provider == "" || *name == "" ||
		json.Unmarshal([]byte(*scopeJSON), &scope) != nil {
		fmt.Fprintln(a.Err, "usage: envi mint --env <environment-id> --provider github --name GITHUB_TOKEN --scope '{\"repositories\":[\"sintry\"],\"permissions\":{\"contents\":\"read\"}}' [--ttl 1800]")
		return ExitUsage
	}
	key := os.Getenv("ENVI_AGENT_KEY")
	if !strings.HasPrefix(key, "envi_agent_") {
		fmt.Fprintln(a.Err, "ENVI_AGENT_KEY is missing or has the wrong format. Use the key issued for this Envi agent.")
		return ExitConfig
	}
	base := strings.TrimRight(os.Getenv("ENVI_API_URL"), "/")
	if base == "" {
		base = DefaultAPIURL
	}
	payload, _ := json.Marshal(map[string]any{
		"environment": *env, "provider": *provider, "name": *name,
		"scope": scope, "ttl_seconds": *ttl,
	})
	client := &http.Client{Timeout: 30 * time.Second}
	deadline := time.Now().Add(time.Duration(*wait) * time.Second)
	for {
		req, err := http.NewRequest("POST", base+"/agent/mint", bytes.NewReader(payload))
		if err != nil {
			fmt.Fprintln(a.Err, "invalid Envi API URL")
			return ExitConfig
		}
		req.Header.Set("Authorization", "Bearer "+key)
		req.Header.Set("Content-Type", "application/json")
		res, err := client.Do(req)
		if err != nil {
			fmt.Fprintln(a.Err, "Envi unavailable; check the result before retrying a change")
			return ExitAPI
		}
		data, _ := io.ReadAll(io.LimitReader(res.Body, 2<<20))
		res.Body.Close()
		var out struct {
			Message  string `json:"message"`
			Error    string `json:"error"`
			Approval *struct {
				Status string `json:"status"`
			} `json:"approval"`
		}
		_ = json.Unmarshal(data, &out)
		if res.StatusCode == http.StatusForbidden && out.Approval != nil && out.Approval.Status == "pending" {
			fmt.Fprintln(a.Err, out.Message)
			if *wait <= 0 || time.Now().After(deadline) {
				return ExitAPI
			}
			time.Sleep(5 * time.Second)
			continue
		}
		if res.StatusCode >= 300 {
			msg := out.Message
			if msg == "" {
				msg = out.Error
			}
			fmt.Fprintln(a.Err, "mint request failed ("+strconv.Itoa(res.StatusCode)+"): "+msg)
			return ExitAPI
		}
		fmt.Fprintln(a.Out, string(data))
		return ExitOK
	}
}
