package cli

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestTransparentProxyForwardsRoutedHTTPS(t *testing.T) {
	var seen map[string]any
	call := func(_ context.Context, action string, input any) (int, []byte, error) {
		if action != "proxy" {
			t.Fatalf("action = %s", action)
		}
		data, _ := json.Marshal(input)
		_ = json.Unmarshal(data, &seen)
		return 200, []byte(`{"status":200,"content_type":"application/json","body":"{\"data\":[]}"}`), nil
	}
	p, err := startTransparentProxy(context.Background(), "env-1",
		[]proxyRoute{{Host: "api.openai.com", Secret: "OPENAI_API_KEY", PathPrefix: "/"}},
		nil, call, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer p.close()
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(p.caPEM) {
		t.Fatal("CA PEM rejected")
	}
	proxyURL, _ := url.Parse("http://" + p.addr)
	client := &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{
		Proxy:           http.ProxyURL(proxyURL),
		TLSClientConfig: &tls.Config{RootCAs: pool},
	}}
	req, _ := http.NewRequest("GET", "https://api.openai.com/v1/models", nil)
	req.Header.Set("Authorization", "Bearer envi-proxy-placeholder")
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || !strings.Contains(string(body), `"data"`) {
		t.Fatalf("status %d body %s", resp.StatusCode, body)
	}
	if seen["secret"] != "OPENAI_API_KEY" || seen["url"] != "https://api.openai.com/v1/models" {
		t.Fatalf("forwarded = %v", seen)
	}
	headers, _ := seen["headers"].(map[string]any)
	if _, leaked := headers["Authorization"]; leaked {
		t.Fatalf("placeholder authorization forwarded: %v", headers)
	}
	// Unrouted, unapproved destination is blocked.
	// A refused CONNECT surfaces as a client error naming the 403.
	if _, err = client.Get("https://evil.example.com/"); err == nil ||
		!strings.Contains(err.Error(), "Forbidden") {
		t.Fatalf("blocked CONNECT err = %v", err)
	}
}
