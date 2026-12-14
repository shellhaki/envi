package cli

// Interop with server/src/envelope.ts: the goldens below came from the server's own seal/wrap/derive,
// so opening them here proves the CLI reads boxes the server wrote.

import (
	"bytes"
	"encoding/base64"
	"encoding/hex"
	"testing"
)

func mustHex(t *testing.T, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func mustB64(t *testing.T, s string) []byte {
	t.Helper()
	b, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

const (
	goldenPriv = "1111111111111111111111111111111111111111111111111111111111111111"
	goldenDek  = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	goldenBox  = "nlPPFpOcTXpbefkLs87d721OF8LH6cYC2osBOBDNikSM0Bev/9mn0pVagjqrIjK2xgUzcKFzNKo5QhDXlveZtj8OblZU9ijBkAxiexjXB5w3qNiiEfCdxTI61Jw="
	goldenVal  = "s3cr3t-value"
	goldenVbox = "lmw1pK2bbydC6OSNq+Cq0nbaZ9BA/UdTiDyvTg/OaMvSB6oni0T6NA=="
	goldenDkey = "136b9b07ac050e1be648a975c4adca1d3cf64222775115e58a9d1c3f8c43765e"
)

func TestSealedOpenGolden(t *testing.T) {
	priv, dek, box := mustHex(t, goldenPriv), mustHex(t, goldenDek), mustB64(t, goldenBox)
	got, err := sealedOpen(priv, box, []byte("envelope|environment|env-1|1"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, dek) {
		t.Fatalf("opened %x, want %x", got, dek)
	}
}

func TestValueBoxGolden(t *testing.T) {
	dek, box := mustHex(t, goldenDek), mustB64(t, goldenVbox)
	got, err := aesOpen(dek, box, []byte("secret|env-1|API_KEY"))
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != goldenVal {
		t.Fatalf("opened %q, want %q", got, goldenVal)
	}
}

func TestDeviceKeyGolden(t *testing.T) {
	got, err := deviceKey("test-device-code-1234")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, mustHex(t, goldenDkey)) {
		t.Fatalf("derived %x, want %s", got, goldenDkey)
	}
}

func TestSealedRoundTrip(t *testing.T) {
	priv := bytes.Repeat([]byte{0x42}, 32)
	pub, err := publicKeyOf(priv)
	if err != nil {
		t.Fatal(err)
	}
	box, err := sealedBox(pub, []byte("round trip"), []byte("purpose|1"))
	if err != nil {
		t.Fatal(err)
	}
	got, err := sealedOpen(priv, box, []byte("purpose|1"))
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "round trip" {
		t.Fatalf("opened %q", got)
	}
}

func TestOpenRefuses(t *testing.T) {
	priv, box := mustHex(t, goldenPriv), mustB64(t, goldenBox)
	if _, err := sealedOpen(priv, box[:20], []byte("envelope|environment|env-1|1")); err == nil {
		t.Fatal("short box opened")
	}
	if _, err := sealedOpen(priv, box, []byte("envelope|environment|env-1|2")); err == nil {
		t.Fatal("wrong bound opened")
	}
	other := bytes.Repeat([]byte{0x43}, 32)
	if _, err := sealedOpen(other, box, []byte("envelope|environment|env-1|1")); err == nil {
		t.Fatal("wrong key opened")
	}
	tampered := bytes.Clone(box)
	tampered[len(tampered)-1] ^= 1
	if _, err := sealedOpen(priv, tampered, []byte("envelope|environment|env-1|1")); err == nil {
		t.Fatal("tampered box opened")
	}
}
