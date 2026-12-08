package cli

import (
	"bytes"
	"strings"
	"testing"
)

func TestChooseServerFlags(t *testing.T) {
	freshConfig(t)
	s := enviServer(t)
	store := &memoryStore{tokens: Tokens{Access: "cloud-token"}}
	var out bytes.Buffer
	app := App{Out: &out, Err: &out, Version: "1.0.0"}

	if err := app.chooseServer(store, false, s.URL, nil); err != nil {
		t.Fatal(err)
	}
	if APIURL("1.0.0") != s.URL || store.tokens.Access != "" {
		t.Fatalf("--url: API %q, token %q", APIURL("1.0.0"), store.tokens.Access)
	}
	if strings.Contains(out.String(), "Sign in to this server with") {
		t.Fatalf("envi auth is already signing in: %q", out.String())
	}

	store.tokens.Access = "instance-token"
	if err := app.chooseServer(store, false, s.URL+"/", nil); err != nil || store.tokens.Access != "instance-token" {
		t.Fatalf("the same instance again signed out (err %v)", err)
	}

	if err := app.chooseServer(store, true, "", nil); err != nil {
		t.Fatal(err)
	}
	if APIURL("1.0.0") != DefaultAPIURL || store.tokens.Access != "" {
		t.Fatalf("--cloud: API %q, token %q", APIURL("1.0.0"), store.tokens.Access)
	}

	if err := app.chooseServer(store, true, s.URL, nil); err == nil {
		t.Fatal("--cloud and --url together were accepted")
	}
	t.Setenv("ENVI_API_URL", s.URL)
	if err := app.chooseServer(store, true, "", nil); err == nil {
		t.Fatal("--cloud was accepted while ENVI_API_URL decides the server")
	}
}

func TestChooseServerDoesNotAskWithoutATerminal(t *testing.T) {
	freshConfig(t)
	var out bytes.Buffer
	app := App{In: strings.NewReader("2\nhttps://x.example\n"), Out: &out, Err: &out, Version: "1.0.0"}
	if err := app.chooseServer(&memoryStore{}, false, "", app.In); err != nil || out.Len() != 0 {
		t.Fatalf("err %v, printed %q", err, out.String())
	}
}
