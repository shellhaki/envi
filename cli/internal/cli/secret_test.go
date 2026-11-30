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

// secretServer holds two environments in memory and answers the calls get, set and delete make.
type secretServer struct {
	values   map[string]map[string]string // environment id -> secrets
	revision map[string]int64
	deleted  []string
}

func newSecretServer(t *testing.T) (*secretServer, *httptest.Server) {
	t.Helper()
	s := &secretServer{
		values:   map[string]map[string]string{"e-dev": {"API_KEY": "sk-1", "PORT": "3000"}, "e-prod": {"API_KEY": "sk-live"}},
		revision: map[string]int64{"e-dev": 4, "e-prod": 9},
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
			id := strings.Split(p, "/")[2]
			if r.Method == "PUT" {
				var body struct {
					Values           map[string]string `json:"values"`
					ExpectedRevision int64             `json:"expected_revision"`
				}
				_ = json.NewDecoder(r.Body).Decode(&body)
				if body.ExpectedRevision != s.revision[id] {
					w.WriteHeader(409)
					_ = json.NewEncoder(w).Encode(map[string]string{"error": "stale_revision", "message": "stale"})
					return
				}
				for k, v := range body.Values {
					s.values[id][k] = v
				}
				s.revision[id]++
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"values": s.values[id], "revision": s.revision[id]})
		case strings.Contains(p, "/secrets/") && r.Method == "DELETE":
			parts := strings.Split(p, "/")
			id, key := parts[2], parts[4]
			delete(s.values[id], key)
			s.revision[id]++
			s.deleted = append(s.deleted, key)
			w.WriteHeader(204)
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(srv.Close)
	return s, srv
}

func secretDir(t *testing.T, revision int64) string {
	t.Helper()
	d := t.TempDir()
	if err := projectctx.Write(d, projectctx.Context{Version: 1,
		Project:     projectctx.Resource{ID: "p", Name: "demo"},
		Environment: projectctx.Resource{ID: "e-dev", Name: "development", Revision: revision},
	}); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestGetSecretPrintsOnlyTheValue(t *testing.T) {
	_, srv := newSecretServer(t)
	dir := secretDir(t, 4)
	var out bytes.Buffer
	if err := GetSecret(context.Background(), Client{BaseURL: srv.URL}, dir, "", "API_KEY", &out); err != nil {
		t.Fatal(err)
	}
	if out.String() != "sk-1\n" {
		t.Fatalf("out = %q", out.String())
	}
	out.Reset()
	if err := GetSecret(context.Background(), Client{BaseURL: srv.URL}, dir, "production", "API_KEY", &out); err != nil || out.String() != "sk-live\n" {
		t.Fatalf("production: %q %v", out.String(), err)
	}
	if err := GetSecret(context.Background(), Client{BaseURL: srv.URL}, dir, "", "NOPE", &out); err == nil || !strings.Contains(err.Error(), "no secret named NOPE") {
		t.Fatalf("err = %v", err)
	}
}

func TestSetSecretsKeepsTheRestAndTheRevisionInStep(t *testing.T) {
	s, srv := newSecretServer(t)
	dir := secretDir(t, 4)
	var out bytes.Buffer
	err := SetSecrets(context.Background(), Client{BaseURL: srv.URL}, nil, &out, dir, "", map[string]string{"API_KEY": "sk-2", "NEW": "x"}, false)
	if err != nil {
		t.Fatal(err)
	}
	if s.values["e-dev"]["API_KEY"] != "sk-2" || s.values["e-dev"]["NEW"] != "x" || s.values["e-dev"]["PORT"] != "3000" {
		t.Fatalf("values = %v", s.values["e-dev"])
	}
	if !strings.Contains(out.String(), "Updated API_KEY") || !strings.Contains(out.String(), "Added NEW") {
		t.Fatalf("out = %q", out.String())
	}
	// envi.toml was current, so it moves forward and the next envi push isn't refused.
	x, _ := projectctx.Load(dir)
	if x.Environment.Revision != 5 {
		t.Fatalf("revision = %d, want 5", x.Environment.Revision)
	}
}

func TestSetSecretsLeavesAStaleRevisionAlone(t *testing.T) {
	_, srv := newSecretServer(t)
	dir := secretDir(t, 2) // someone else wrote since this was pulled
	if err := SetSecrets(context.Background(), Client{BaseURL: srv.URL}, nil, &bytes.Buffer{}, dir, "", map[string]string{"A": "1"}, false); err != nil {
		t.Fatal(err)
	}
	if x, _ := projectctx.Load(dir); x.Environment.Revision != 2 {
		t.Fatalf("revision = %d, want it left at 2", x.Environment.Revision)
	}
}

func TestSetSecretsAsksForProduction(t *testing.T) {
	s, srv := newSecretServer(t)
	dir := secretDir(t, 4)
	c := Client{BaseURL: srv.URL}
	if err := SetSecrets(context.Background(), c, strings.NewReader(""), &bytes.Buffer{}, dir, "production", map[string]string{"A": "1"}, false); err == nil || !strings.Contains(err.Error(), "--yes") {
		t.Fatalf("err = %v", err)
	}
	if _, ok := s.values["e-prod"]["A"]; ok {
		t.Fatal("written without confirmation")
	}
	if err := SetSecrets(context.Background(), c, nil, &bytes.Buffer{}, dir, "production", map[string]string{"A": "1"}, true); err != nil || s.values["e-prod"]["A"] != "1" {
		t.Fatalf("with --yes: %v", err)
	}
}

func TestDeleteSecrets(t *testing.T) {
	s, srv := newSecretServer(t)
	dir := secretDir(t, 4)
	c := Client{BaseURL: srv.URL}
	if err := DeleteSecrets(context.Background(), c, strings.NewReader("n\n"), &bytes.Buffer{}, dir, "", []string{"PORT"}, false); err == nil {
		t.Fatal("deleted without a yes")
	}
	if err := DeleteSecrets(context.Background(), c, strings.NewReader("y\n"), &bytes.Buffer{}, dir, "", []string{"PORT"}, false); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.values["e-dev"]["PORT"]; ok || len(s.deleted) != 1 {
		t.Fatalf("values = %v", s.values["e-dev"])
	}
	if x, _ := projectctx.Load(dir); x.Environment.Revision != 5 {
		t.Fatalf("revision = %d, want 5", x.Environment.Revision)
	}
	if err := DeleteSecrets(context.Background(), c, nil, &bytes.Buffer{}, dir, "", []string{"GONE"}, true); err == nil || !strings.Contains(err.Error(), "no secret named GONE") {
		t.Fatalf("err = %v", err)
	}
}

func TestParseAssignments(t *testing.T) {
	asked := ""
	read := func(k string) (string, error) { asked = k; return "typed", nil }
	got, err := parseAssignments([]string{"A=1", "B=x=y", "C="}, read)
	if err != nil || got["A"] != "1" || got["B"] != "x=y" || got["C"] != "" || asked != "" {
		t.Fatalf("%v %v", got, err)
	}
	got, err = parseAssignments([]string{"TOKEN"}, read)
	if err != nil || got["TOKEN"] != "typed" || asked != "TOKEN" {
		t.Fatalf("%v %v", got, err)
	}
	if _, err = parseAssignments([]string{"A=1", "B"}, read); err == nil {
		t.Fatal("a bare key among others should be refused")
	}
	if v, _ := readValue(strings.NewReader("from-pipe\n"), &bytes.Buffer{})("K"); v != "from-pipe" {
		t.Fatalf("piped value = %q", v)
	}
	o, yes, keys, err := parseSecretArgs("delete", []string{"A", "--origin", "production", "B", "--yes"})
	if err != nil || o != "production" || !yes || strings.Join(keys, ",") != "A,B" {
		t.Fatalf("%q %v %v %v", o, yes, keys, err)
	}
}
