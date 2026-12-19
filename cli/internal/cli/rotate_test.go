package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	projectctx "shellhaki/envi/internal/cli/project"
)

// rotationServer answers the calls rotate, policy get and policy set make.
type rotationServer struct {
	values   map[string]string
	revision int64
	policy   RotationPolicy
	rotated  []string
}

func newRotationServer(t *testing.T) (*rotationServer, *httptest.Server) {
	t.Helper()
	s := &rotationServer{
		values:   map[string]string{"TOKEN": "old-value"},
		revision: 4,
		policy:   RotationPolicy{Enabled: false, IntervalDays: 30},
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		switch {
		case strings.HasSuffix(p, "/environments") && r.Method == "GET":
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{"ID": "e-dev", "Name": "development", "Production": false},
				{"ID": "e-prod", "Name": "production", "Production": true},
			})
		case strings.HasSuffix(p, "/secrets/snapshot"):
			_ = json.NewEncoder(w).Encode(map[string]any{"values": s.values, "revision": s.revision})
		case strings.HasSuffix(p, "/rotate") && r.Method == "POST":
			parts := strings.Split(p, "/")
			key := parts[len(parts)-2]
			s.values[key] = "fresh-" + key
			s.revision++
			s.rotated = append(s.rotated, key)
			_ = json.NewEncoder(w).Encode(map[string]any{"revision": s.revision})
		case strings.HasSuffix(p, "/rotation"):
			if r.Method == "PUT" {
				var body struct {
					Enabled      bool `json:"enabled"`
					IntervalDays int  `json:"interval_days"`
				}
				_ = json.NewDecoder(r.Body).Decode(&body)
				s.policy = RotationPolicy{Enabled: body.Enabled, IntervalDays: body.IntervalDays}
			}
			_ = json.NewEncoder(w).Encode(s.policy)
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(srv.Close)
	return s, srv
}

func rotateDir(t *testing.T, envID, name string, revision int64) string {
	t.Helper()
	d := t.TempDir()
	if err := projectctx.Write(d, projectctx.Context{Version: 1,
		Project:     projectctx.Resource{ID: "p", Name: "demo"},
		Environment: projectctx.Resource{ID: envID, Name: name, Revision: revision},
	}); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestRotateNowReplacesTheValue(t *testing.T) {
	s, srv := newRotationServer(t)
	dir := rotateDir(t, "e-dev", "development", 4)
	var out bytes.Buffer
	if err := RotateSecretNow(context.Background(), Client{BaseURL: srv.URL}, nil, &out, dir, "", "TOKEN", true); err != nil {
		t.Fatal(err)
	}
	if s.values["TOKEN"] != "fresh-TOKEN" || len(s.rotated) != 1 {
		t.Fatalf("values = %v", s.values)
	}
	if !strings.Contains(out.String(), "Rotated TOKEN") {
		t.Fatalf("out = %q", out.String())
	}
	if x, _ := projectctx.Load(dir); x.Environment.Revision != 5 {
		t.Fatalf("revision = %d, want 5", x.Environment.Revision)
	}
}

func TestRotateNowAsksOnProduction(t *testing.T) {
	s, srv := newRotationServer(t)
	dir := rotateDir(t, "e-prod", "production", 9)
	c := Client{BaseURL: srv.URL}
	if err := RotateSecretNow(context.Background(), c, strings.NewReader(""), &bytes.Buffer{}, dir, "production", "TOKEN", false); err == nil {
		t.Fatal("rotated production without asking")
	}
	if len(s.rotated) != 0 {
		t.Fatal("rotated without confirmation")
	}
	if err := RotateSecretNow(context.Background(), c, strings.NewReader("y\n"), &bytes.Buffer{}, dir, "production", "TOKEN", false); err != nil {
		t.Fatal(err)
	}
	if len(s.rotated) != 1 {
		t.Fatal("confirmed rotation did not run")
	}
}

func TestSetRotationPolicy(t *testing.T) {
	s, srv := newRotationServer(t)
	dir := rotateDir(t, "e-dev", "development", 4)
	var out bytes.Buffer
	if err := SetRotationPolicy(context.Background(), Client{BaseURL: srv.URL}, &out, dir, "", "TOKEN", true, 7); err != nil {
		t.Fatal(err)
	}
	if !s.policy.Enabled || s.policy.IntervalDays != 7 {
		t.Fatalf("policy = %+v", s.policy)
	}
	if !strings.Contains(out.String(), "every 7 days") {
		t.Fatalf("out = %q", out.String())
	}
	out.Reset()
	if err := SetRotationPolicy(context.Background(), Client{BaseURL: srv.URL}, &out, dir, "", "TOKEN", false, 7); err != nil {
		t.Fatal(err)
	}
	if s.policy.Enabled || !strings.Contains(out.String(), "Rotation off") {
		t.Fatalf("policy = %+v out = %q", s.policy, out.String())
	}
}

func TestGetRotationPolicy(t *testing.T) {
	_, srv := newRotationServer(t)
	policy, err := GetRotationPolicy(context.Background(), Client{BaseURL: srv.URL}, "e-dev", "TOKEN")
	if err != nil {
		t.Fatal(err)
	}
	if policy.Enabled || policy.IntervalDays != 30 {
		t.Fatalf("policy = %+v", policy)
	}
}
