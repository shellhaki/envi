package cli

// Interop with server/src/envelope.ts: the goldens below came from the server's own seal/wrap/derive,
// so opening them here proves the CLI reads boxes the server wrote.

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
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
	// The X25519 half; the X-Wing half comes before it.
	if len(got) != 64 || !bytes.Equal(got[32:], mustHex(t, goldenDkey)) {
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
	key, err := sealKey(shared, ephPub, recipPub, sealInfo)
	if err != nil {
		t.Fatal(err)
	}
	// Sealed by hand, because aesSeal always picks its own nonce.
	block, err := aes.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	box := append(ephPub, gcm.Seal(nonce, nonce, plain, bound)...)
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

// xwingVectors holds the published X-Wing vector and boxes both languages must open (server/test).
func xwingVectors(t *testing.T) map[string]string {
	t.Helper()
	raw, err := os.ReadFile("../../../server/test/xwing-vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v map[string]string
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestXWingPublishedVector(t *testing.T) {
	v := xwingVectors(t)
	// The shared secret is checked in github.com/envilabs/crypto. This checks we hand it the right half of a key.
	private := append(mustHex(t, v["seed"]), bytes.Repeat([]byte{0x42}, 32)...)
	public, err := publicKeyOf(private)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(public, mustHex(t, v["publicKey"])) {
		t.Fatal("public key differs from the published vector")
	}
}

func TestXWingBoxes(t *testing.T) {
	v := xwingVectors(t)
	got, err := sealedOpen(mustHex(t, v["serverPrivateKey"]), mustHex(t, v["serverBox"]), []byte("test|box"))
	if err != nil || string(got) != "from the server" {
		t.Fatalf("server box: %q, %v", got, err)
	}

	key, err := newPostQuantumKey()
	if err != nil {
		t.Fatal(err)
	}
	public, err := publicKeyOf(key)
	if err != nil {
		t.Fatal(err)
	}
	box, err := sealedBox(public, []byte("hello"), []byte("a"))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := sealedOpen(key, box, []byte("a")); err != nil || string(got) != "hello" {
		t.Fatalf("round trip: %q, %v", got, err)
	}
	if _, err := sealedOpen(key, box, []byte("b")); err == nil {
		t.Fatal("opened for another purpose")
	}
	if _, err := sealedOpen(key[32:], box, []byte("a")); err == nil {
		t.Fatal("an X25519 key opened a post-quantum box")
	}
	if _, err := sealedOpen(key, box[:200], []byte("a")); err == nil {
		t.Fatal("opened a cut box")
	}

	// The X25519 half opens boxes from before the upgrade.
	classic, err := publicKeyOf(key[32:])
	if err != nil {
		t.Fatal(err)
	}
	old, err := sealedBox(classic, []byte("older"), []byte("a"))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := sealedOpen(key, old, []byte("a")); err != nil || string(got) != "older" {
		t.Fatalf("older box: %q, %v", got, err)
	}
}

func TestCurrentKeyFromPreviousOne(t *testing.T) {
	v := xwingVectors(t)
	got, err := currentKey(mustHex(t, v["previousKey"]), mustHex(t, v["previousBox"]), "user-1")
	if err != nil || !bytes.Equal(got, mustHex(t, v["serverPrivateKey"])) {
		t.Fatalf("previous key box: %v", err)
	}
	if _, err := currentKey(mustHex(t, v["previousKey"]), mustHex(t, v["previousBox"]), "user-2"); err == nil {
		t.Fatal("opened for another person")
	}
}
