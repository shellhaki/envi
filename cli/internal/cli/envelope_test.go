package cli

// Interop with server/src/envelope.ts: the goldens below came from the server's own seal/wrap/derive,
// so opening them here proves the CLI reads boxes the server wrote.

import (
	"bytes"
	"crypto/ecdh"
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

// TestSealedLayoutPinned rebuilds a sealed box from fixed keys and a fixed nonce and asserts its
// exact bytes. The pinned box was opened with server/src/envelope.ts during review, so this also
// locks Go-to-TypeScript interop: any change to the salt order, info string or layout breaks it.
func TestSealedLayoutPinned(t *testing.T) {
	recipientPriv := []byte{
		0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
		0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10,
		0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18,
		0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x20,
	}
	ephPriv := []byte{
		0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
		0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf,
		0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7,
		0xb8, 0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf,
	}
	nonce := []byte{0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b}
	plain, bound := []byte("envi interop vector"), []byte("envelope|environment|interop|1")

	rp, err := ecdh.X25519().NewPrivateKey(recipientPriv)
	if err != nil {
		t.Fatal(err)
	}
	ep, err := ecdh.X25519().NewPrivateKey(ephPriv)
	if err != nil {
		t.Fatal(err)
	}
	ephPub, recipPub := ep.PublicKey().Bytes(), rp.PublicKey().Bytes()
	shared, err := ep.ECDH(rp.PublicKey())
	if err != nil {
		t.Fatal(err)
	}
	key, err := sealKey(shared, ephPub, recipPub)
	if err != nil {
		t.Fatal(err)
	}
	wrapped, err := aesSeal(key, plain, bound, bytes.NewReader(nonce))
	if err != nil {
		t.Fatal(err)
	}
	box := append(ephPub, wrapped...)
	const pinned = "YFpyXSpK3+6xop4X7dYhwbdZPujNvESsbEq24vgF0jwAAQIDBAUGBwgJCgv0L0NpKCRoX1EWmsUuhTOSGdfJR5KfkS4BP+VVW8B81WwDtw=="
	if got := base64.StdEncoding.EncodeToString(box); got != pinned {
		t.Fatalf("layout changed:\n got %s\nwant %s", got, pinned)
	}
	if got, err := sealedOpen(recipientPriv, box, bound); err != nil || !bytes.Equal(got, plain) {
		t.Fatalf("pinned box doesn't open: %v", err)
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
