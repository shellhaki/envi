package cli

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// fakeStack answers like the demo stack's notes routes for one fixed note.
func fakeStack(t *testing.T) *httptest.Server {
	t.Helper()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/notes/2" {
			w.WriteHeader(200)
			_, _ = w.Write([]byte(`{"id":2,"owner":"bob","body":"Bob's note"}`))
			return
		}
		w.WriteHeader(404)
	}))
	t.Cleanup(s.Close)
	return s
}

func runProofJSON(t *testing.T, s *httptest.Server, doc string) error {
	t.Helper()
	var p sandboxProof
	if err := json.Unmarshal([]byte(strings.ReplaceAll(doc, "$TARGET", s.URL)), &p); err != nil {
		t.Fatal(err)
	}
	return runSandboxProof(s.Client(), s.URL, p)
}

func TestSandboxProofPassesControlAndExploit(t *testing.T) {
	s := fakeStack(t)
	err := runProofJSON(t, s, `{"id":"F-001","title":"idor","target":"$TARGET","steps":[
		{"name":"missing note 404s","method":"GET","path":"/notes/9","expect":{"status":404}},
		{"name":"bob's note loads","method":"GET","path":"/notes/2","expect":{"status":200,"contains":"Bob's note"}}]}`)
	if err != nil {
		t.Fatalf("passing proof failed: %v", err)
	}
}

func TestSandboxProofFailsOnStatus(t *testing.T) {
	s := fakeStack(t)
	err := runProofJSON(t, s, `{"id":"F-001","title":"idor","target":"$TARGET","steps":[
		{"name":"wrong status","method":"GET","path":"/notes/2","expect":{"status":201}}]}`)
	if err == nil || !strings.Contains(err.Error(), "want status 201, got 200") {
		t.Fatalf("want a status mismatch naming both codes, got %v", err)
	}
}

func TestSandboxProofContainsChecks(t *testing.T) {
	s := fakeStack(t)
	absent := runProofJSON(t, s, `{"id":"F-001","title":"idor","target":"$TARGET","steps":[
		{"path":"/notes/2","expect":{"status":200,"contains":"no such text"}}]}`)
	if absent == nil || !strings.Contains(absent.Error(), "misses the expected text") {
		t.Fatalf("want a contains failure, got %v", absent)
	}
	present := runProofJSON(t, s, `{"id":"F-001","title":"idor","target":"$TARGET","steps":[
		{"path":"/notes/2","expect":{"status":200,"not_contains":"Bob's note"}}]}`)
	if present == nil || !strings.Contains(present.Error(), "must be absent") {
		t.Fatalf("want a not-contains failure, got %v", present)
	}
}

func TestSandboxRepeatRunsConcurrently(t *testing.T) {
	var live, max atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := live.Add(1)
		for {
			m := max.Load()
			if n <= m || max.CompareAndSwap(m, n) {
				break
			}
		}
		time.Sleep(50 * time.Millisecond)
		live.Add(-1)
		w.WriteHeader(200)
	}))
	t.Cleanup(s.Close)
	err := runProofJSON(t, s, `{"id":"F-005","title":"race","target":"$TARGET","steps":[
		{"path":"/","repeat":{"count":5},"expect":{"status":200}}]}`)
	if err != nil {
		t.Fatalf("parallel proof failed: %v", err)
	}
	if max.Load() < 2 {
		t.Fatalf("5 repeat requests ran with max concurrency %d; they must overlap", max.Load())
	}
}

func TestSandboxRepeatCountsFailures(t *testing.T) {
	s := fakeStack(t)
	err := runProofJSON(t, s, `{"id":"F-005","title":"race","target":"$TARGET","steps":[
		{"path":"/missing","repeat":{"count":3},"expect":{"status":200}}]}`)
	if err == nil || !strings.Contains(err.Error(), "3 of 3 requests failed") {
		t.Fatalf("want a count of all three failures, got %v", err)
	}
}

func TestSandboxProofFileMustParse(t *testing.T) {
	dir := t.TempDir()
	bad := filepath.Join(dir, "F-000.json")
	if err := os.WriteFile(bad, []byte(`{"id":`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadSandboxProof(bad); err == nil || !strings.Contains(err.Error(), "F-000.json") {
		t.Fatalf("want the file named in the error, got %v", err)
	}
	empty := filepath.Join(dir, "F-001.json")
	if err := os.WriteFile(empty, []byte(`{"id":"F-001","steps":[]}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadSandboxProof(empty); err == nil || !strings.Contains(err.Error(), "at least one step") {
		t.Fatalf("want a steps complaint, got %v", err)
	}
}

func TestSandboxDispatch(t *testing.T) {
	var out, errOut bytes.Buffer
	a := App{Out: &out, Err: &errOut}
	if code := a.sandbox(nil); code != ExitUsage {
		t.Fatalf("bare sandbox exits %d, want usage", code)
	}
	out.Reset()
	if code := a.sandbox([]string{"help"}); code != ExitOK {
		t.Fatalf("sandbox help exits %d, want ok", code)
	}
	if !strings.Contains(out.String(), "replay") {
		t.Fatalf("help names no replay command: %q", out.String())
	}
	errOut.Reset()
	if code := a.sandbox([]string{"bogus"}); code != ExitUsage || !strings.Contains(errOut.String(), "unknown sandbox command") {
		t.Fatalf("want an unknown-command usage error, got %d %q", code, errOut.String())
	}
}
