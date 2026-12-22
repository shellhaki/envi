package cli

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

// egressProxy is a local filtering HTTP proxy run by the wrapper for one
// approved task. It allows only approved host:port destinations for clients
// that honour proxy settings (CONNECT for HTTPS, absolute URI for HTTP).
// It is not a firewall: raw sockets and clients ignoring proxy env bypass it.
type egressProxy struct {
	allowed map[string]bool
	onEvent func(host string, port int, outcome string)
	server  *http.Server
	addr    string
}

func startEgressProxy(ctx context.Context, hosts []string, onEvent func(string, int, string)) (*egressProxy, error) {
	p := &egressProxy{allowed: map[string]bool{}, onEvent: onEvent}
	for _, h := range hosts {
		p.allowed[strings.ToLower(h)] = true
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	p.addr = ln.Addr().String()
	p.server = &http.Server{Handler: p, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = p.server.Serve(ln) }()
	go func() {
		<-ctx.Done()
		_ = p.server.Close()
	}()
	return p, nil
}

func (p *egressProxy) close() { _ = p.server.Close() }

func (p *egressProxy) event(dest, outcome string) {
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

func (p *egressProxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodConnect {
		dest := strings.ToLower(r.Host)
		if !strings.Contains(dest, ":") {
			dest += ":443"
		}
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
		hijacker, ok := w.(http.Hijacker)
		if !ok {
			_ = upstream.Close()
			http.Error(w, "proxy unsupported", http.StatusInternalServerError)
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
	// Plain HTTP arrives as an absolute URI.
	if r.URL == nil || r.URL.Host == "" {
		http.Error(w, "proxy requests only", http.StatusBadRequest)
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
	for k, values := range resp.Header {
		for _, v := range values {
			w.Header().Add(k, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, bufio.NewReader(resp.Body))
}
