package cli

// Transparent secret proxy: the wrapper runs a local HTTP proxy and points
// HTTP_PROXY/HTTPS_PROXY at it, so agent code needs no changes. HTTPS cannot
// have a header injected inside a CONNECT tunnel, so the proxy terminates
// TLS with an ephemeral CA generated per run (never persisted, trusted only
// by the child process via CA-bundle env), reads the request, and forwards
// it to Envi's server-side proxy, which attaches the real secret. The value
// never reaches this machine. Hosts with no route fall back to the egress
// allowlist behaviour: tunnel if approved, block and receipt otherwise.

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type proxyRoute struct {
	Host       string   `json:"host"`
	Secret     string   `json:"secret"`
	Methods    []string `json:"methods"`
	PathPrefix string   `json:"path_prefix"`
	Source     string   `json:"source"`
}

type transparentProxy struct {
	routes  map[string]proxyRoute // host -> route
	allowed map[string]bool       // egress host:port
	call    func(ctx context.Context, action string, input any) (int, []byte, error)
	envID   string
	onEvent func(host string, port int, outcome string)
	wait    time.Duration
	caCert  *x509.Certificate
	caKey   *ecdsa.PrivateKey
	caPEM   []byte
	server  *http.Server
	addr    string
	mu      sync.Mutex
	certs   map[string]*tls.Certificate
}

func startTransparentProxy(ctx context.Context, envID string, routes []proxyRoute,
	egressHosts []string, call func(context.Context, string, any) (int, []byte, error),
	onEvent func(string, int, string)) (*transparentProxy, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	serial, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	tmpl := &x509.Certificate{
		SerialNumber: serial, Subject: pkix.Name{CommonName: "Envi transparent proxy (ephemeral)"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(24 * time.Hour),
		IsCA: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature,
		BasicConstraintsValid: true, MaxPathLenZero: true,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return nil, err
	}
	caCert, err := x509.ParseCertificate(der)
	if err != nil {
		return nil, err
	}
	p := &transparentProxy{
		routes: map[string]proxyRoute{}, allowed: map[string]bool{},
		call: call, envID: envID, onEvent: onEvent, wait: 5 * time.Minute,
		caCert: caCert, caKey: key, certs: map[string]*tls.Certificate{},
		caPEM: pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}),
	}
	for _, r := range routes {
		p.routes[strings.ToLower(r.Host)] = r
	}
	// ENVI_PROXY_MAP=host=SECRET,host2=SECRET2 maps unknown destinations so
	// the first call files an approval card naming that secret.
	for _, pair := range strings.Split(os.Getenv("ENVI_PROXY_MAP"), ",") {
		host, secret, ok := strings.Cut(strings.TrimSpace(pair), "=")
		if ok && host != "" && secret != "" {
			p.routes[strings.ToLower(host)] = proxyRoute{Host: host, Secret: secret, PathPrefix: "/", Source: "map"}
		}
	}
	for _, h := range egressHosts {
		p.allowed[strings.ToLower(h)] = true
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	p.addr = ln.Addr().String()
	p.server = &http.Server{Handler: p, ReadHeaderTimeout: 15 * time.Second}
	go func() { _ = p.server.Serve(ln) }()
	go func() { <-ctx.Done(); _ = p.server.Close() }()
	return p, nil
}

func (p *transparentProxy) close() { _ = p.server.Close() }

// env returns child env entries: proxy vars plus CA trust for common stacks.
// The bundle is system roots + ephemeral CA when a system bundle is found.
func (p *transparentProxy) env() ([]string, func(), error) {
	dir, err := os.MkdirTemp("", "envi-proxy-ca-")
	if err != nil {
		return nil, nil, err
	}
	cleanup := func() { _ = os.RemoveAll(dir) }
	bundle := append([]byte{}, p.caPEM...)
	for _, candidate := range []string{
		"/etc/ssl/certs/ca-certificates.crt", "/etc/pki/tls/certs/ca-bundle.crt",
		"/etc/ssl/cert.pem", "/opt/homebrew/etc/ca-certificates/cert.pem",
	} {
		if data, err := os.ReadFile(candidate); err == nil {
			bundle = append(data, bundle...)
			break
		}
	}
	bundlePath := filepath.Join(dir, "ca-bundle.pem")
	caPath := filepath.Join(dir, "envi-ca.pem")
	if err := os.WriteFile(bundlePath, bundle, 0o600); err != nil {
		cleanup()
		return nil, nil, err
	}
	if err := os.WriteFile(caPath, p.caPEM, 0o600); err != nil {
		cleanup()
		return nil, nil, err
	}
	proxyURL := "http://" + p.addr
	return []string{
		"HTTP_PROXY=" + proxyURL, "HTTPS_PROXY=" + proxyURL,
		"http_proxy=" + proxyURL, "https_proxy=" + proxyURL,
		"NO_PROXY=localhost,127.0.0.1", "no_proxy=localhost,127.0.0.1",
		"SSL_CERT_FILE=" + bundlePath, "REQUESTS_CA_BUNDLE=" + bundlePath,
		"CURL_CA_BUNDLE=" + bundlePath, "GIT_SSL_CAINFO=" + bundlePath,
		"NODE_EXTRA_CA_CERTS=" + caPath,
	}, cleanup, nil
}

func (p *transparentProxy) event(dest, outcome string) {
	if p.onEvent == nil {
		return
	}
	host, portText, err := net.SplitHostPort(dest)
	if err != nil {
		return
	}
	var port int
	_, _ = fmt.Sscanf(portText, "%d", &port)
	p.onEvent(host, port, outcome)
}

func (p *transparentProxy) certFor(host string) (*tls.Certificate, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if cert, ok := p.certs[host]; ok {
		return cert, nil
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	serial, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	tmpl := &x509.Certificate{
		SerialNumber: serial, Subject: pkix.Name{CommonName: host},
		DNSNames: []string{host}, NotBefore: time.Now().Add(-time.Hour),
		NotAfter: time.Now().Add(24 * time.Hour),
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
	}
	if ip := net.ParseIP(host); ip != nil {
		tmpl.IPAddresses = []net.IP{ip}
		tmpl.DNSNames = nil
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, p.caCert, &key.PublicKey, p.caKey)
	if err != nil {
		return nil, err
	}
	cert := &tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
	p.certs[host] = cert
	return cert, nil
}

func (p *transparentProxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodConnect {
		p.connect(w, r)
		return
	}
	if r.URL == nil || r.URL.Host == "" {
		http.Error(w, "proxy requests only", http.StatusBadRequest)
		return
	}
	host := strings.ToLower(r.URL.Hostname())
	if route, ok := p.routes[host]; ok && r.URL.Scheme == "https" {
		p.forward(w, r, route, "https://"+host+r.URL.RequestURI())
		return
	}
	dest := strings.ToLower(r.URL.Host)
	if !strings.Contains(dest, ":") {
		dest += ":80"
	}
	if !p.allowed[dest] {
		p.event(dest, "blocked")
		http.Error(w, "destination not in egress allowlist", http.StatusForbidden)
		return
	}
	p.event(dest, "allowed")
	out := r.Clone(r.Context())
	out.RequestURI = ""
	out.Header.Del("Proxy-Authorization")
	resp, err := http.DefaultTransport.RoundTrip(out)
	if err != nil {
		http.Error(w, "upstream unavailable", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	copyHeaders(w.Header(), resp.Header)
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func (p *transparentProxy) connect(w http.ResponseWriter, r *http.Request) {
	dest := strings.ToLower(r.Host)
	if !strings.Contains(dest, ":") {
		dest += ":443"
	}
	host, _, _ := net.SplitHostPort(dest)
	route, routed := p.routes[host]
	hijacker, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "proxy unsupported", http.StatusInternalServerError)
		return
	}
	if !routed {
		if !p.allowed[dest] {
			p.event(dest, "blocked")
			http.Error(w, "destination not in egress allowlist", http.StatusForbidden)
			return
		}
		p.event(dest, "allowed")
		upstream, err := net.DialTimeout("tcp", dest, 10*time.Second)
		if err != nil {
			http.Error(w, "upstream unavailable", http.StatusBadGateway)
			return
		}
		client, buf, err := hijacker.Hijack()
		if err != nil {
			_ = upstream.Close()
			return
		}
		_, _ = buf.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n")
		_ = buf.Flush()
		go func() { _, _ = io.Copy(upstream, client); _ = upstream.Close() }()
		go func() { _, _ = io.Copy(client, upstream); _ = client.Close() }()
		return
	}
	// Routed: terminate TLS with the ephemeral CA, then forward the plain
	// request to Envi, which attaches the secret server-side.
	client, buf, err := hijacker.Hijack()
	if err != nil {
		return
	}
	_, _ = buf.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n")
	_ = buf.Flush()
	cert, err := p.certFor(host)
	if err != nil {
		_ = client.Close()
		return
	}
	tlsConn := tls.Server(client, &tls.Config{
		Certificates: []tls.Certificate{*cert}, MinVersion: tls.VersionTLS12,
	})
	defer tlsConn.Close()
	if err := tlsConn.HandshakeContext(r.Context()); err != nil {
		return
	}
	reader := bufio.NewReader(tlsConn)
	for {
		req, err := http.ReadRequest(reader)
		if err != nil {
			return
		}
		rec := &captureWriter{header: http.Header{}}
		p.forward(rec, req, route, "https://"+host+req.URL.RequestURI())
		resp := &http.Response{
			StatusCode: rec.status, ProtoMajor: 1, ProtoMinor: 1,
			Header: rec.header, Body: io.NopCloser(bytes.NewReader(rec.body.Bytes())),
			ContentLength: int64(rec.body.Len()),
		}
		if err := resp.Write(tlsConn); err != nil {
			return
		}
		if req.Close {
			return
		}
	}
}

type captureWriter struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (c *captureWriter) Header() http.Header { return c.header }
func (c *captureWriter) WriteHeader(status int) {
	if c.status == 0 {
		c.status = status
	}
}
func (c *captureWriter) Write(data []byte) (int, error) {
	if c.status == 0 {
		c.status = 200
	}
	return c.body.Write(data)
}

func copyHeaders(dst, src http.Header) {
	for k, values := range src {
		for _, v := range values {
			dst.Add(k, v)
		}
	}
}

// forward sends one request through Envi's server-side proxy, waiting for a
// person to answer the approval card when policy is crossed.
func (p *transparentProxy) forward(w http.ResponseWriter, r *http.Request, route proxyRoute, url string) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 262144+1))
	if err != nil || len(body) > 262144 {
		http.Error(w, "envi proxy: request body too large (256 KB max)", http.StatusRequestEntityTooLarge)
		return
	}
	headers := map[string]string{}
	for name, values := range r.Header {
		lower := strings.ToLower(name)
		if lower == "authorization" || lower == "cookie" || lower == "host" ||
			lower == "content-length" || lower == "connection" || lower == "proxy-authorization" {
			continue
		}
		headers[name] = strings.Join(values, ", ")
	}
	deadline := time.Now().Add(p.wait)
	for {
		status, data, err := p.call(r.Context(), "proxy", map[string]any{
			"environment": p.envID, "secret": route.Secret, "method": r.Method,
			"url": url, "headers": headers, "body": string(body),
		})
		if err != nil {
			http.Error(w, "envi proxy unavailable", http.StatusBadGateway)
			return
		}
		var out struct {
			Status   int    `json:"status"`
			Body     string `json:"body"`
			BodyB64  string `json:"body_base64"`
			Content  string `json:"content_type"`
			Message  string `json:"message"`
			Approval *struct {
				Status string `json:"status"`
			} `json:"approval"`
		}
		_ = json.Unmarshal(data, &out)
		if status == http.StatusForbidden && out.Approval != nil && out.Approval.Status == "pending" {
			if time.Now().After(deadline) {
				http.Error(w, out.Message, http.StatusForbidden)
				return
			}
			select {
			case <-r.Context().Done():
				return
			case <-time.After(3 * time.Second):
			}
			continue
		}
		if status >= 300 {
			msg := out.Message
			if msg == "" {
				msg = "envi proxy request failed"
			}
			http.Error(w, msg, status)
			return
		}
		payload := []byte(out.Body)
		if out.BodyB64 != "" {
			payload, _ = base64.StdEncoding.DecodeString(out.BodyB64)
		}
		if out.Content != "" {
			w.Header().Set("Content-Type", out.Content)
		}
		w.WriteHeader(out.Status)
		_, _ = w.Write(payload)
		return
	}
}

// fetchProxyRoutes asks Envi which hosts map to which secret names. Any
// failure is an error, never an empty route set: callers treat unrouted
// secrets as raw values to inject, so a silent empty answer would fail open
// and hand the child real secrets the proxy was meant to keep from it.
func fetchProxyRoutes(ctx context.Context, call func(context.Context, string, any) (int, []byte, error), envID string) ([]proxyRoute, error) {
	status, data, err := call(ctx, "proxy_routes", map[string]any{"environment": envID})
	if err != nil {
		return nil, fmt.Errorf("could not ask Envi for proxy routes: %w", err)
	}
	if status != 200 {
		return nil, fmt.Errorf("Envi refused proxy routes (status %d)", status)
	}
	var out struct {
		Routes *[]proxyRoute `json:"routes"`
	}
	if json.Unmarshal(data, &out) != nil || out.Routes == nil {
		return nil, fmt.Errorf("Envi sent proxy routes this CLI cannot read")
	}
	return *out.Routes, nil
}
