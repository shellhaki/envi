package cli

import (
	"bytes"
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEnvFileRoundtrip(t *testing.T) {
	key := bytes.Repeat([]byte{7}, 32)
	plain := []byte("DATABASE_URL=postgres://x\nAPI_KEY=supersecret\n# comment\nEMPTY=\n")
	enc, err := encryptEnvBytes(key, plain, "proj-1")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(enc), "supersecret") {
		t.Fatal("ciphertext leaks plaintext")
	}
	id, err := parseEnvFileHeader(enc)
	if err != nil || id != "proj-1" {
		t.Fatalf("header id = %q, err = %v", id, err)
	}
	gof, err := decryptEnvBytes(key, enc, "proj-1")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(gof, plain) {
		t.Fatalf("roundtrip mismatch: %q", gof)
	}
}

func TestEnvFileRejectsWrongKeyAndProject(t *testing.T) {
	key := bytes.Repeat([]byte{7}, 32)
	other := bytes.Repeat([]byte{9}, 32)
	enc, err := encryptEnvBytes(key, []byte("A=1\n"), "proj-1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := decryptEnvBytes(other, enc, "proj-1"); err == nil {
		t.Fatal("wrong key decrypted")
	}
	if _, err := decryptEnvBytes(key, enc, "proj-2"); err == nil {
		t.Fatal("wrong project decrypted")
	}
	header, body, _ := strings.Cut(string(enc), "\n")
	box, err := base64.StdEncoding.DecodeString(body)
	if err != nil {
		t.Fatal(err)
	}
	box[len(box)-1] ^= 1
	tampered := []byte(header + "\n" + base64.StdEncoding.EncodeToString(box) + "\n")
	if _, err := decryptEnvBytes(key, tampered, "proj-1"); err == nil {
		t.Fatal("tampered file decrypted")
	}
	if _, err := decryptEnvBytes(key, []byte("A=1\n"), "proj-1"); err == nil {
		t.Fatal("plaintext accepted as encrypted")
	}
}

func TestEncryptDecryptFilesViaAPI(t *testing.T) {
	key := bytes.Repeat([]byte{3}, 32)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/projects":
			w.Write([]byte(`[{"ID":"p1","OrgID":"org1","Name":"acme"}]`))
		case r.URL.Path == "/projects/p1/file-key":
			w.Write([]byte(`{"key":"` + base64.StdEncoding.EncodeToString(key) + `"}`))
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
		}
	}))
	defer s.Close()
	c := Client{BaseURL: s.URL}
	dir := t.TempDir()
	original := []byte("API_KEY=topsecret\n")
	if err := os.WriteFile(filepath.Join(dir, ".env"), original, 0o600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	other := filepath.Join(dir, "other")
	if err := os.WriteFile(other, []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	if EncryptFile(context.Background(), c, dir, "acme", "", "other", false, &out) == nil {
		t.Fatal("overwrote existing output")
	}
	if data, err := os.ReadFile(other); err != nil || string(data) != "keep" {
		t.Fatal("existing output changed")
	}
	if err := EncryptFile(context.Background(), c, dir, "acme", "", "other", true, &out); err != nil {
		t.Fatal(err)
	}
	// Default encrypt is in place: .env itself becomes the encrypted file.
	if err := EncryptFile(context.Background(), c, dir, "acme", "", "", false, &out); err != nil {
		t.Fatal(err)
	}
	enc, err := os.ReadFile(filepath.Join(dir, ".env"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(string(enc), "# envi-enc:v1") {
		t.Fatalf("in-place encrypt left %q", enc[:min(40, len(enc))])
	}
	if strings.Contains(string(enc), "topsecret") {
		t.Fatal("encrypted file leaks plaintext")
	}
	if _, err := os.Stat(filepath.Join(dir, ".env.enc")); !os.IsNotExist(err) {
		t.Fatal("encrypt created a separate .env.enc file")
	}
	t.Setenv("API_KEY", "parent")
	for _, preserve := range []bool{true, false} {
		want := "topsecret"
		if preserve {
			want = "parent"
		}
		code, err := RunFile(context.Background(), c, dir, ".env", preserve, []string{"sh", "-c", `test "$API_KEY" = "$1" && exit 17`, "sh", want}, &out, nil)
		if err != nil || code != 17 {
			t.Fatalf("run --file: %v, status %d", err, code)
		}
		if after, err := os.ReadFile(filepath.Join(dir, ".env")); err != nil || !bytes.Equal(enc, after) {
			t.Fatal("run changed ciphertext")
		}
	}
	// A separate --out still refuses to overwrite without force.
	if err := os.WriteFile(filepath.Join(dir, "plain.env"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := DecryptFile(context.Background(), c, dir, "", ".env", "plain.env", false, &out); err == nil {
		t.Fatal("decrypt overwrote an existing separate file without --force")
	}
	if err := DecryptFile(context.Background(), c, dir, "", ".env", "plain.env", true, &out); err != nil {
		t.Fatal(err)
	}
	// Default decrypt is in place too: .env becomes plaintext again.
	if err := DecryptFile(context.Background(), c, dir, "", "", "", false, &out); err != nil {
		t.Fatal(err)
	}
	plain, err := os.ReadFile(filepath.Join(dir, ".env"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(plain, original) {
		t.Fatalf("decrypted = %q, want %q", plain, original)
	}
}
