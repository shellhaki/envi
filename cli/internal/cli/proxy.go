package cli

import (
	"bytes"
	"context"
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

// proxyCommand is `envi proxy`: an agent calls an API with a secret it never
// sees. Envi checks the policy, attaches the secret server-side, and returns
// only the response. A request outside policy waits for a person to answer
// the approval card in Secrets, like an approved task.
// proxyRunCommand is `envi proxy run --env <id> -- <command>`: transparent
// mode. The command runs with HTTP(S)_PROXY pointing at a local Envi proxy
// and placeholder values for routed secrets; Envi attaches real values
// server-side. No code changes, the agent never sees a routed secret.
func (a App) proxyRunCommand(args []string) int {
	fs := flag.NewFlagSet("proxy run", flag.ContinueOnError)
	fs.SetOutput(a.Err)
	env := fs.String("env", "", "environment ID (from envi_connections)")
	if err := fs.Parse(args); err != nil {
		return ExitUsage
	}
	argv := fs.Args()
	if *env == "" || len(argv) == 0 {
		fmt.Fprintln(a.Err, "usage: envi proxy run --env <environment-id> -- <command> [args...]")
		return ExitUsage
	}
	key := os.Getenv("ENVI_AGENT_KEY")
	if !strings.HasPrefix(key, "envi_agent_") {
		fmt.Fprintln(a.Err, "ENVI_AGENT_KEY is missing or has the wrong format.")
		return ExitConfig
	}
	base := strings.TrimRight(os.Getenv("ENVI_API_URL"), "/")
	if base == "" {
		base = DefaultAPIURL
	}
	client := agentToolClient{base: base, key: key, http: &http.Client{Timeout: 30 * time.Second}}
	ctx := context.Background()
	routes, err := fetchProxyRoutes(ctx, client.callRaw, *env)
	if err != nil {
		fmt.Fprintln(a.Err, "could not load secret proxy routes, so nothing was run. Check the Envi connection, then try again")
		return ExitAPI
	}
	proxy, err := startTransparentProxy(ctx, *env, routes, nil, client.callRaw, nil)
	if err != nil {
		fmt.Fprintln(a.Err, "could not start transparent proxy")
		return ExitAPI
	}
	defer proxy.close()
	proxyEnv, cleanup, err := proxy.env()
	if err != nil {
		fmt.Fprintln(a.Err, "could not prepare proxy CA bundle")
		return ExitAPI
	}
	defer cleanup()
	envVars := append(os.Environ(), proxyEnv...)
	for _, route := range routes {
		envVars = append(envVars, route.Secret+"=envi-proxy-placeholder")
	}
	status, err := execute(argv, envVars)
	if err != nil {
		fmt.Fprintln(a.Err, err)
		return ExitAPI
	}
	return status
}

func (a App) proxyCommand(args []string) int {
	if len(args) > 0 && args[0] == "run" {
		return a.proxyRunCommand(args[1:])
	}
	fs := flag.NewFlagSet("proxy", flag.ContinueOnError)
	fs.SetOutput(a.Err)
	env := fs.String("env", "", "environment ID (from envi_connections)")
	secret := fs.String("secret", "", "secret name to attach, for example STRIPE_KEY")
	method := fs.String("method", "GET", "HTTP method")
	url := fs.String("url", "", "https URL to call")
	body := fs.String("body", "", "request body")
	wait := fs.Int("wait", 300, "seconds to wait for approval (0 = do not wait)")
	var headers multiFlag
	fs.Var(&headers, "header", "extra header as Name: value (repeatable)")
	if err := fs.Parse(args); err != nil {
		return ExitUsage
	}
	if *env == "" || *secret == "" || *url == "" {
		fmt.Fprintln(a.Err, "usage: envi proxy --env <environment-id> --secret <NAME> --method POST --url https://api.example.com/v1/things [--body ...] [--header 'Name: value']")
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
	headerMap := map[string]string{}
	for _, h := range headers {
		name, value, ok := strings.Cut(h, ":")
		if !ok || strings.TrimSpace(name) == "" {
			fmt.Fprintln(a.Err, "headers must look like 'Name: value'")
			return ExitUsage
		}
		headerMap[strings.TrimSpace(name)] = strings.TrimSpace(value)
	}
	payload, _ := json.Marshal(map[string]any{
		"environment": *env, "secret": *secret,
		"method": strings.ToUpper(*method), "url": *url,
		"headers": headerMap, "body": *body,
	})
	client := &http.Client{Timeout: 30 * time.Second}
	deadline := time.Now().Add(time.Duration(*wait) * time.Second)
	for {
		req, err := http.NewRequest("POST", base+"/agent/proxy", bytes.NewReader(payload))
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
			Status   int    `json:"status"`
			Body     string `json:"body"`
			BodyB64  string `json:"body_base64"`
			Message  string `json:"message"`
			Error    string `json:"error"`
			Approval *struct {
				Status string `json:"status"`
			} `json:"approval"`
		}
		_ = json.Unmarshal(data, &out)
		if res.StatusCode == http.StatusForbidden && out.Approval != nil && out.Approval.Status == "pending" {
			if *wait <= 0 || time.Now().After(deadline) {
				fmt.Fprintln(a.Err, out.Message)
				return ExitAPI
			}
			fmt.Fprintln(a.Err, out.Message)
			time.Sleep(5 * time.Second)
			continue
		}
		if res.StatusCode >= 300 {
			msg := out.Message
			if msg == "" {
				msg = out.Error
			}
			fmt.Fprintln(a.Err, "proxy request failed ("+strconv.Itoa(res.StatusCode)+"): "+msg)
			return ExitAPI
		}
		if out.Body != "" {
			fmt.Fprintln(a.Out, out.Body)
		} else if out.BodyB64 != "" {
			fmt.Fprintln(a.Out, out.BodyB64)
		}
		fmt.Fprintln(a.Err, "upstream status:", out.Status)
		if out.Status >= 400 {
			return ExitAPI
		}
		return ExitOK
	}
}

type multiFlag []string

func (m *multiFlag) String() string { return strings.Join(*m, ", ") }
func (m *multiFlag) Set(v string) error {
	*m = append(*m, v)
	return nil
}
