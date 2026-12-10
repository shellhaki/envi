package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// The same vector as web/lib/password.test.ts: two separate implementations must agree.
func TestPasswordKeysMatchTheVector(t *testing.T) {
	k, err := derivePasswordKeys("correct horse battery staple ñ", []byte("0123456789abcdef"), kdfSettings{Memory: 65536, Passes: 3, Parallelism: 1})
	if err != nil {
		t.Fatal(err)
	}
	if b64(k.AuthKey) != "lOkAZq37f4FJKcGv-EVRSTSt0yRw1sNxidUcRO3HGB0" || b64(k.KEK) != "R7XbQRfR_N_bDM10uyR7oSVMR5XGsC5o1pJE-nKd_g8" {
		t.Fatalf("auth %s kek %s", b64(k.AuthKey), b64(k.KEK))
	}
}

func TestPasswordKeysNormaliseUnicode(t *testing.T) {
	kdf := kdfSettings{Memory: 65536, Passes: 3, Parallelism: 1}
	salt := []byte("0123456789abcdef")
	a, _ := derivePasswordKeys("ñ", salt, kdf)
	b, _ := derivePasswordKeys("ñ", salt, kdf)
	if b64(a.AuthKey) != b64(b.AuthKey) {
		t.Fatal("the same password typed two ways gave different keys")
	}
}

func TestPasswordKeysRefuseWeakSettings(t *testing.T) {
	salt := []byte("0123456789abcdef")
	if _, err := derivePasswordKeys("x", salt, kdfSettings{Memory: 1024, Passes: 3, Parallelism: 1}); err == nil {
		t.Fatal("weak memory accepted")
	}
	if _, err := derivePasswordKeys("x", salt, kdfSettings{Memory: 65536, Passes: 1, Parallelism: 1}); err == nil {
		t.Fatal("one pass accepted")
	}
	if _, err := derivePasswordKeys("x", salt[:8], kdfSettings{Memory: 65536, Passes: 3, Parallelism: 1}); err == nil {
		t.Fatal("short salt accepted")
	}
}

func TestEnviAuthWithPasswordThenCode(t *testing.T) {
	t.Setenv("ENVI_TOKEN", "")
	salt := []byte("0123456789abcdef")
	kdf := kdfSettings{Memory: 65536, Passes: 3, Parallelism: 1}
	want, _ := derivePasswordKeys("hunter2 but longer", salt, kdf)
	var signedIn bool
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in map[string]string
		_ = json.NewDecoder(r.Body).Decode(&in)
		switch r.URL.Path {
		case "/auth/prelogin":
			_ = json.NewEncoder(w).Encode(map[string]any{"salt": b64(salt), "kdf": kdf})
		case "/auth/sign-in":
			if in["auth_key"] != b64(want.AuthKey) || in["password"] != "" {
				w.WriteHeader(401)
				_, _ = w.Write([]byte(`{"code":"invalid_credentials","error":"wrong email or password"}`))
				return
			}
			_, _ = w.Write([]byte(`{"challenge":"ch1","next":"email_code"}`))
		case "/auth/sign-in/verify":
			if in["challenge"] != "ch1" || in["code"] != "123456" || in["kek"] != b64(want.KEK) {
				w.WriteHeader(401)
				return
			}
			signedIn = true
			_, _ = w.Write([]byte(`{"access_token":"a","refresh_token":"r","expires_in":900}`))
		default:
			t.Errorf("unexpected %s", r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer s.Close()
	store := &memoryStore{}
	var out bytes.Buffer
	err := Authenticate(context.Background(), Client{BaseURL: s.URL}, store, strings.NewReader("hunter2 but longer\n123456\n"), &out, "me@example.com")
	if err != nil || !signedIn || store.tokens.Access != "a" {
		t.Fatalf("err %v signedIn %v stored %+v\n%s", err, signedIn, store.tokens, out.String())
	}
	if strings.Contains(out.String(), "hunter2") {
		t.Fatal("the password was printed")
	}

	// A wrong password says so, with the fix.
	err = Authenticate(context.Background(), Client{BaseURL: s.URL}, &memoryStore{}, strings.NewReader("wrong password\n"), &bytes.Buffer{}, "me@example.com")
	if err == nil || !strings.Contains(err.Error(), "wrong email or password. Run envi auth --email me@example.com") {
		t.Fatalf("err = %v", err)
	}
}

func TestEnviAuthWithoutPasswordsUsesTheEmailCode(t *testing.T) {
	t.Setenv("ENVI_TOKEN", "")
	var paths []string
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.Path)
		switch r.URL.Path {
		case "/auth/prelogin":
			w.WriteHeader(404)
		case "/auth/request-otp":
			w.WriteHeader(202)
		case "/auth/verify-otp":
			_, _ = w.Write([]byte(`{"access_token":"a","refresh_token":"r"}`))
		}
	}))
	defer s.Close()
	store := &memoryStore{}
	if err := Authenticate(context.Background(), Client{BaseURL: s.URL}, store, strings.NewReader("123456\n"), &bytes.Buffer{}, "me@example.com"); err != nil {
		t.Fatal(err)
	}
	if strings.Join(paths, " ") != "/auth/prelogin /auth/request-otp /auth/verify-otp" || store.tokens.Access != "a" {
		t.Fatalf("paths %v stored %+v", paths, store.tokens)
	}
}

func TestEnviAuthAsksForTheAuthenticatorAndRemembersTheDevice(t *testing.T) {
	t.Setenv("ENVI_TOKEN", "")
	t.Setenv("ENVI_CONFIG_DIR", t.TempDir())
	salt := []byte("0123456789abcdef")
	kdf := kdfSettings{Memory: 65536, Passes: 3, Parallelism: 1}
	want, _ := derivePasswordKeys("a long enough password", salt, kdf)
	var deviceSent []string
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in map[string]any
		_ = json.NewDecoder(r.Body).Decode(&in)
		switch r.URL.Path {
		case "/auth/prelogin":
			_ = json.NewEncoder(w).Encode(map[string]any{"salt": b64(salt), "kdf": kdf})
		case "/auth/sign-in":
			_, _ = w.Write([]byte(`{"challenge":"ch1","next":"email_code"}`))
		case "/auth/sign-in/verify":
			deviceSent = append(deviceSent, in["device_token"].(string))
			if in["device_token"] == "dev1" {
				_, _ = w.Write([]byte(`{"access_token":"a2","refresh_token":"r2","expires_in":900}`))
				return
			}
			_, _ = w.Write([]byte(`{"challenge":"ch1","next":"totp"}`))
		case "/auth/sign-in/totp":
			if in["code"] != "654321" || in["kek"] != b64(want.KEK) || in["remember_device"] != true {
				w.WriteHeader(401)
				return
			}
			_, _ = w.Write([]byte(`{"access_token":"a","refresh_token":"r","expires_in":900,"device_token":"dev1"}`))
		default:
			t.Errorf("unexpected %s", r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer s.Close()
	store := &memoryStore{}
	var out bytes.Buffer
	err := Authenticate(context.Background(), Client{BaseURL: s.URL}, store, strings.NewReader("a long enough password\n123456\n654321\n"), &out, "me@example.com")
	if err != nil || store.tokens.Access != "a" {
		t.Fatalf("err %v stored %+v\n%s", err, store.tokens, out.String())
	}
	if !strings.Contains(out.String(), "authenticator app") {
		t.Fatalf("no authenticator prompt:\n%s", out.String())
	}
	// Next time the remembered device skips the authenticator step.
	store = &memoryStore{}
	err = Authenticate(context.Background(), Client{BaseURL: s.URL}, store, strings.NewReader("a long enough password\n123456\n"), &bytes.Buffer{}, "me@example.com")
	if err != nil || store.tokens.Access != "a2" || deviceSent[1] != "dev1" {
		t.Fatalf("err %v stored %+v sent %v", err, store.tokens, deviceSent)
	}
}

func TestKeyRequiredSaysWhatToDo(t *testing.T) {
	e := &APIError{Status: 403, Code: "key_required", Message: "sign in with your password to open these values"}
	if e.Error() != "sign in with your password to open these values. Run: envi auth" {
		t.Fatalf("got %q", e.Error())
	}
}
