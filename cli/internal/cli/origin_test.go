package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	projectctx "shellhaki/envi/internal/cli/project"
)

// originServer fakes the two endpoints the origin commands use, and records
// what was pushed so a test can assert nothing was written.
type originServer struct {
	envs     []map[string]any
	secrets  map[string]map[string]string
	revision map[string]int64
	pushedTo string
	pushed   map[string]string
	deleted  string
	removed  []string // secrets deleted one by one
	noKeys   bool     // an older server without /keys
	forbid   bool     // every call is refused, as for someone without access
	asked    string   // the environment_id of an access request
	askCode  int      // the status an access request gets, 201 by default
}

func newOriginServer() *originServer {
	return &originServer{
		envs: []map[string]any{
			{"ID": "e-dev", "ProjectID": "p1", "Name": "development", "Production": false},
			{"ID": "e-prod", "ProjectID": "p1", "Name": "production", "Production": true},
		},
		secrets: map[string]map[string]string{
			"e-dev":  {"API_KEY": "dev-key"},
			"e-prod": {"API_KEY": "prod-key", "ONLY_PROD": "x"},
		},
		revision: map[string]int64{"e-dev": 3, "e-prod": 7},
	}
}

func (s *originServer) start(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == "POST" && r.URL.Path == "/projects/p1/access-requests" {
			var body map[string]string
			_ = json.NewDecoder(r.Body).Decode(&body)
			s.asked = body["environment_id"]
			if s.askCode == 0 {
				s.askCode = 201
			}
			w.WriteHeader(s.askCode)
			_ = json.NewEncoder(w).Encode(map[string]string{"id": "r1", "status": "pending", "code": "rate_limited", "error": "your last request for this project was declined; ask its owner directly"})
			return
		}
		if s.forbid {
			w.WriteHeader(403)
			_ = json.NewEncoder(w).Encode(map[string]string{"code": "forbidden", "error": "forbidden"})
			return
		}
		switch {
		case r.Method == "DELETE" && strings.Contains(r.URL.Path, "/secrets/"):
			parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/environments/"), "/")
			delete(s.secrets[parts[0]], parts[2])
			s.removed = append(s.removed, parts[2])
			s.revision[parts[0]]++
			w.WriteHeader(204)
		case r.Method == "DELETE" && strings.HasPrefix(r.URL.Path, "/environments/") && strings.Count(r.URL.Path, "/") == 2:
			s.deleted = strings.TrimPrefix(r.URL.Path, "/environments/")
			w.WriteHeader(204)
		case r.URL.Path == "/projects/p1/keys" && !s.noKeys:
			var out []map[string]any
			for _, e := range s.envs {
				keys := []string{}
				for k := range s.secrets[e["ID"].(string)] {
					keys = append(keys, k)
				}
				sort.Strings(keys)
				out = append(out, map[string]any{"ID": e["ID"], "Name": e["Name"], "Keys": keys})
			}
			_ = json.NewEncoder(w).Encode(out)
		case r.URL.Path == "/projects/p1/environments":
			_ = json.NewEncoder(w).Encode(s.envs)
		case strings.HasSuffix(r.URL.Path, "/secrets/snapshot") && r.Method == "GET":
			id := strings.Split(strings.TrimPrefix(r.URL.Path, "/environments/"), "/")[0]
			_ = json.NewEncoder(w).Encode(map[string]any{"values": s.secrets[id], "revision": s.revision[id]})
		case strings.HasSuffix(r.URL.Path, "/secrets/snapshot") && r.Method == "PUT":
			id := strings.Split(strings.TrimPrefix(r.URL.Path, "/environments/"), "/")[0]
			var in struct {
				Values           map[string]string `json:"values"`
				ExpectedRevision int64             `json:"expected_revision"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			// The real server compare-and-swaps; mirror that so a wrong
			// revision fails here too.
			if in.ExpectedRevision != s.revision[id] {
				w.WriteHeader(409)
				_ = json.NewEncoder(w).Encode(map[string]string{"code": "stale_revision", "error": "remote secrets changed"})
				return
			}
			s.pushedTo, s.pushed = id, in.Values
			s.revision[id]++
			s.secrets[id] = in.Values
			_ = json.NewEncoder(w).Encode(map[string]any{"revision": s.revision[id]})
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func initDir(t *testing.T, envID, envName string, revision int64, dotenv string) string {
	t.Helper()
	dir := t.TempDir()
	if err := projectctx.Write(dir, projectctx.Context{
		Version:     1,
		Project:     projectctx.Resource{ID: "p1", Name: "demo"},
		Environment: projectctx.Resource{ID: envID, Name: envName, Revision: revision},
	}); err != nil {
		t.Fatal(err)
	}
	if dotenv != "" {
		if err := os.WriteFile(filepath.Join(dir, ".env"), []byte(dotenv), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// Switching pulls the target's secrets and records its revision. Carrying the
// old origin's revision across would make the next push compare against the
// wrong number.
func TestSwitchOriginPullsAndResetsRevision(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "API_KEY=dev-key\n")

	var out bytes.Buffer
	c := Client{BaseURL: srv.URL, Token: "t"}
	if err := SwitchOrigin(context.Background(), c, strings.NewReader(""), &out, dir, "production", false); err != nil {
		t.Fatal(err)
	}
	ctx, err := projectctx.Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	if ctx.Environment.ID != "e-prod" || ctx.Environment.Name != "production" {
		t.Fatalf("context still on %+v", ctx.Environment)
	}
	if ctx.Environment.Revision != 7 {
		t.Fatalf("revision = %d, want the target's 7", ctx.Environment.Revision)
	}
	b, _ := os.ReadFile(filepath.Join(dir, ".env"))
	if !strings.Contains(string(b), "prod-key") || !strings.Contains(string(b), "ONLY_PROD") {
		t.Fatalf(".env was not replaced with the target's secrets:\n%s", b)
	}
	if !strings.Contains(out.String(), "production") {
		t.Fatalf("expected the warning that production is production, got %q", out.String())
	}
}

// Unpushed local edits would be destroyed by the pull, so the switch refuses.
func TestSwitchOriginRefusesWithLocalChanges(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "API_KEY=edited-locally\n")

	var out bytes.Buffer
	err := SwitchOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), &out, dir, "production", false)
	if err == nil || !strings.Contains(err.Error(), "not pushed") {
		t.Fatalf("expected a refusal about unpushed changes, got %v", err)
	}
	ctx, _ := projectctx.Load(dir)
	if ctx.Environment.ID != "e-dev" {
		t.Fatal("context moved despite the refusal")
	}
	b, _ := os.ReadFile(filepath.Join(dir, ".env"))
	if !strings.Contains(string(b), "edited-locally") {
		t.Fatal("local edit was overwritten despite the refusal")
	}
}

func TestSwitchOriginForceDiscardsLocalChanges(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "API_KEY=edited-locally\n")

	var out bytes.Buffer
	if err := SwitchOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), &out, dir, "production", true); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(filepath.Join(dir, ".env"))
	if strings.Contains(string(b), "edited-locally") {
		t.Fatal("--force did not replace .env")
	}
}

func TestSwitchOriginUnknownNameListsTheRealOnes(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "API_KEY=dev-key\n")
	var out bytes.Buffer
	err := SwitchOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), &out, dir, "staging", false)
	if err == nil || !strings.Contains(err.Error(), "development, production") {
		t.Fatalf("expected the available origins in the error, got %v", err)
	}
}

// Answering anything but yes must leave the target untouched.
func TestPushToOriginRequiresConfirmation(t *testing.T) {
	for _, answer := range []string{"", "n\n", "no\n", "nope\n"} {
		s := newOriginServer()
		srv := s.start(t)
		dir := initDir(t, "e-dev", "development", 3, "API_KEY=dev-key\nNEW=1\n")
		var out bytes.Buffer
		if err := PushToOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(answer), &out, dir, "", "production", false, false); err != nil {
			t.Fatal(err)
		}
		if s.pushedTo != "" {
			t.Fatalf("answer %q pushed anyway", answer)
		}
		if !strings.Contains(out.String(), "Cancelled") {
			t.Fatalf("answer %q: expected a cancellation notice, got %q", answer, out.String())
		}
	}
}

func TestPushToOriginAcceptsYesAndUsesTargetRevision(t *testing.T) {
	for _, answer := range []string{"y\n", "yes\n", "YES\n"} {
		s := newOriginServer()
		srv := s.start(t)
		dir := initDir(t, "e-dev", "development", 3, "API_KEY=dev-key\nNEW=1\n")
		var out bytes.Buffer
		if err := PushToOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(answer), &out, dir, "", "production", false, false); err != nil {
			t.Fatalf("answer %q: %v", answer, err)
		}
		// The fake server 409s on a wrong expected_revision, so reaching here
		// proves the target's revision was used, not the current origin's 3.
		if s.pushedTo != "e-prod" {
			t.Fatalf("answer %q pushed to %q, want e-prod", answer, s.pushedTo)
		}
		if s.pushed["NEW"] != "1" || s.pushed["API_KEY"] != "dev-key" {
			t.Fatalf("pushed the wrong values: %v", s.pushed)
		}
	}
}

// The prompt has to say what it is about to do, including that keys go away.
func TestPushToOriginShowsTheDiffBeforeAsking(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "API_KEY=changed\nNEW=1\n")
	var out bytes.Buffer
	_ = PushToOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader("n\n"), &out, dir, "", "production", false, false)
	for _, want := range []string{"add 1", "NEW", "change 1", "API_KEY", "remove 1", "ONLY_PROD", "production"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("prompt missing %q:\n%s", want, out.String())
		}
	}
}

func TestPushToOriginNoOpWhenIdentical(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "API_KEY=prod-key\nONLY_PROD=x\n")
	var out bytes.Buffer
	if err := PushToOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), &out, dir, "", "production", false, false); err != nil {
		t.Fatal(err)
	}
	if s.pushedTo != "" {
		t.Fatal("pushed even though nothing differed")
	}
	if !strings.Contains(out.String(), "already matches") {
		t.Fatalf("got %q", out.String())
	}
}

func TestListOriginsMarksCurrent(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-prod", "production", 7, "")
	var out bytes.Buffer
	if err := ListOrigins(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, dir, &out); err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		marked := strings.HasPrefix(line, "*")
		if strings.Contains(line, "production") != marked {
			t.Fatalf("wrong line marked as current: %q", out.String())
		}
	}
}

// envi push .env.test origin prod — the file is read from disk by name, and
// --force answers the prompt so the whole thing is one non-interactive command.
func TestPushToOriginNamedFileAndForce(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "FROM=dotenv\n")
	if err := os.WriteFile(filepath.Join(dir, ".env.test"), []byte("FROM=test\n"), 0600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := PushToOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), &out, dir, ".env.test", "production", false, true); err != nil {
		t.Fatal(err)
	}
	if s.pushed["FROM"] != "test" {
		t.Fatalf("pushed %v, want the named file's values", s.pushed)
	}
	if !strings.Contains(out.String(), ".env.test") {
		t.Fatalf("output never names the file it pushed:\n%s", out.String())
	}
}

func TestPushToOriginMissingNamedFile(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "FROM=dotenv\n")
	var out bytes.Buffer
	err := PushToOrigin(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), &out, dir, ".env.nope", "production", true, false)
	if err == nil || !strings.Contains(err.Error(), ".env.nope") {
		t.Fatalf("got %v, expected an error naming the missing file", err)
	}
}

// Deleting another environment asks first, then calls the API.
func TestDeleteEnvAsksThenDeletes(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	var out bytes.Buffer
	c := Client{BaseURL: srv.URL, Token: "t"}
	if err := DeleteEnv(context.Background(), c, strings.NewReader("y\n"), &out, dir, "production", false); err != nil {
		t.Fatal(err)
	}
	if s.deleted != "e-prod" {
		t.Fatalf("deleted %q, want e-prod", s.deleted)
	}
	if !strings.Contains(out.String(), "production environment") {
		t.Fatalf("expected the production warning, got %q", out.String())
	}
}

// Answering no, or nothing, deletes nothing and says how to skip the question.
func TestDeleteEnvNoMeansNo(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	err := DeleteEnv(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader("\n"), &bytes.Buffer{}, dir, "production", false)
	if err == nil || !strings.Contains(err.Error(), "--yes") || s.deleted != "" {
		t.Fatalf("err = %v, deleted = %q; want a refusal naming --yes and nothing deleted", err, s.deleted)
	}
}

// The environment the folder is using can't be deleted out from under it.
func TestDeleteEnvRefusesTheCurrentOne(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	err := DeleteEnv(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader("y\n"), &bytes.Buffer{}, dir, "development", true)
	if err == nil || !strings.Contains(err.Error(), "envi switch") || s.deleted != "" {
		t.Fatalf("err = %v, deleted = %q; want a refusal pointing to envi switch", err, s.deleted)
	}
}

// Wrong shapes of the env and switch commands print their usage, before any network call.
func TestEnvAndSwitchUsage(t *testing.T) {
	for _, args := range [][]string{{"switch"}, {"switch", "--force"}, {"env", "bogus"}, {"env", "create"}, {"env", "delete", "--yes"}, {"origin", "create"}} {
		var errOut bytes.Buffer
		if code := (App{Out: &bytes.Buffer{}, Err: &errOut}).Run(args); code != ExitUsage || !strings.Contains(errOut.String(), "usage: envi") {
			t.Errorf("envi %v = %d %q, want usage", args, code, errOut.String())
		}
	}
}

// A name production has and development lacks is reported, with the command that adds it.
func TestMissingKeysWarnsWithTheFix(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	c := Client{BaseURL: srv.URL, Token: "t"}

	name, missing := missingFor(context.Background(), c, dir, "")
	if name != "development" || len(missing) != 1 || missing[0].Name != "ONLY_PROD" || missing[0].In[0] != "production" {
		t.Fatalf("got %q %+v, want ONLY_PROD from production", name, missing)
	}
	var out bytes.Buffer
	warnMissing(NewUI(&out), name, missing, true)
	if !strings.Contains(out.String(), "development is missing 1 secret") || !strings.Contains(out.String(), "Add one: envi set ONLY_PROD") {
		t.Fatalf("warning = %q", out.String())
	}

	// Production has everything development has, so naming it finds nothing.
	if _, missing := missingFor(context.Background(), c, dir, "production"); len(missing) != 0 {
		t.Fatalf("production should lack nothing, got %+v", missing)
	}
	// Another environment's fix names it with --env.
	out.Reset()
	warnMissing(NewUI(&out), "staging", []missingKey{{Name: "K", In: []string{"production"}}}, false)
	if !strings.Contains(out.String(), "envi set K --env staging") {
		t.Fatalf("fix for another environment = %q", out.String())
	}
}

// A server without the names endpoint means no warning, and no error.
func TestMissingKeysQuietOnAnOlderServer(t *testing.T) {
	s := newOriginServer()
	s.noKeys = true
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	if name, missing := missingFor(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, dir, ""); name != "" || missing != nil {
		t.Fatalf("got %q %+v, want nothing", name, missing)
	}
	var out bytes.Buffer
	warnMissing(NewUI(&out), "", nil, true)
	if out.Len() != 0 {
		t.Fatalf("printed %q for nothing missing", out.String())
	}
}

// Plain envi in a folder without envi.toml points to init and help, and isn't an error.
func TestHomeNotSetUp(t *testing.T) {
	var out bytes.Buffer
	if err := Home(context.Background(), Client{}, strings.NewReader(""), t.TempDir(), &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "isn't connected") || !strings.Contains(out.String(), "envi init") || !strings.Contains(out.String(), "envi help") {
		t.Fatalf("output = %q", out.String())
	}
}

// Set up, no .env yet: the project, the environment, the count and the next steps.
func TestHomeSetUpWithoutDotenv(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	var out bytes.Buffer
	if err := Home(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), dir, &out); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"demo", "development", "1 secret", "missing 1 secret", "envi run -- <command>", "envi pull", "envi switch <name>"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("missing %q in %q", want, out.String())
		}
	}
}

// Local edits not pushed yet: say so, and offer push and diff.
func TestHomeWithLocalChanges(t *testing.T) {
	s := newOriginServer()
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "API_KEY=edited\n")
	var out bytes.Buffer
	if err := Home(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader(""), dir, &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "changes Envi doesn't have") || !strings.Contains(out.String(), "envi push") {
		t.Fatalf("output = %q", out.String())
	}
}

// Someone who cloned a repo they can't read is told who can let them in, not shown an API error.
func TestHomeWithoutAccessAsksForIt(t *testing.T) {
	s := newOriginServer()
	s.forbid = true
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	var out bytes.Buffer
	// Enter alone means yes.
	if err := Home(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader("\n"), dir, &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "don't have access to demo") || !strings.Contains(out.String(), "Asked.") || s.asked != "e-dev" {
		t.Fatalf("asked %q, output = %q", s.asked, out.String())
	}
}

func TestHomeWithoutAccessNoMeansNo(t *testing.T) {
	s := newOriginServer()
	s.forbid = true
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	var out bytes.Buffer
	if err := Home(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader("n\n"), dir, &out); err != nil {
		t.Fatal(err)
	}
	if s.asked != "" || !strings.Contains(out.String(), "Not asked") {
		t.Fatalf("asked %q, output = %q", s.asked, out.String())
	}
}

func TestHomeAccessRequestRefused(t *testing.T) {
	s := newOriginServer()
	s.forbid = true
	s.askCode = 429
	srv := s.start(t)
	dir := initDir(t, "e-dev", "development", 3, "")
	err := Home(context.Background(), Client{BaseURL: srv.URL, Token: "t"}, strings.NewReader("y\n"), dir, &bytes.Buffer{})
	if err == nil || !strings.Contains(err.Error(), "declined") {
		t.Fatalf("err = %v", err)
	}
}
