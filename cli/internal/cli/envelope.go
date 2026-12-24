package cli

// Local decryption: open the sealed boxes the server hands out without ever seeing inside them.
// Mirrors server/src/envelope.ts: sealed boxes and AES-256-GCM wraps bound to what the box is for.
//
// There are two kinds of key pair, told apart by length. A post-quantum private key is 64 bytes (an X-Wing
// seed, then an X25519 key that only opens older boxes) and its public key 1216. An X25519 key is 32 and 32.
// X-Wing is X25519 and ML-KEM-768 together (draft-connolly-cfrg-xwing-kem).

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/mlkem"
	"crypto/rand"
	"crypto/sha256"
	"crypto/sha3"
	"errors"
	"io"
)

// sealInfo is the HKDF info for a sealed box key, as on the server.
const sealInfo = "envi/seal/v1"

// xwingInfo is the same for a post-quantum box, and xwingHeader starts every one.
const (
	xwingInfo   = "envi/seal/v2"
	xwingHeader = "envi-xw1"
)

const (
	mlkemPublic      = mlkem.EncapsulationKeySize768
	mlkemCiphertext  = mlkem.CiphertextSize768
	xwingPublic      = mlkemPublic + 32
	xwingCiphertext  = mlkemCiphertext + 32
	postQuantumBytes = 64
)

// deviceKeyInfo derives the key that opens a device-grant box from the device code.
const deviceKeyInfo = "envi/device-key/v1"

// devicePostQuantumInfo does the same for the X-Wing half, and previousKeyInfo for the box that holds a
// person's post-quantum key, wrapped by the X25519 key it replaced.
const (
	devicePostQuantumInfo = "envi/device-key/v2"
	previousKeyInfo       = "envi/previous-key/v1"
)

// aesOpen opens a wrap: nonce + ciphertext + tag, bound to its purpose.
func aesOpen(key, box, bound []byte) ([]byte, error) {
	if len(key) != 32 {
		return nil, errors.New("key must be 32 bytes")
	}
	if len(box) < 12+16 {
		return nil, errors.New("box too short")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return gcm.Open(nil, box[:12], box[12:], bound)
}

// aesSeal wraps plaintext for a purpose, under a fresh nonce.
func aesSeal(key, plain, bound []byte, randomness io.Reader) ([]byte, error) {
	if len(key) != 32 {
		return nil, errors.New("key must be 32 bytes")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, 12)
	if _, err = io.ReadFull(randomness, nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, plain, bound), nil
}

// sealKey derives a box key from the shared secret, the way the server does:
// HKDF over the secret, salted with what was sent and the recipient's public key.
func sealKey(shared, sent, recipient []byte, info string) ([]byte, error) {
	salt := make([]byte, 0, len(sent)+len(recipient))
	salt = append(salt, sent...)
	salt = append(salt, recipient...)
	return hkdf.Key(sha256.New, shared, salt, info, 32)
}

// newPostQuantumKey makes a private key: an X-Wing seed, then an X25519 key.
func newPostQuantumKey() ([]byte, error) {
	key := make([]byte, postQuantumBytes)
	_, err := io.ReadFull(rand.Reader, key)
	return key, err
}

// publicKeyOf returns the public half of a private key.
func publicKeyOf(privateKey []byte) ([]byte, error) {
	if len(privateKey) == postQuantumBytes {
		pair, err := openXWing(privateKey[:32])
		if err != nil {
			return nil, err
		}
		return pair.public, nil
	}
	priv, err := ecdh.X25519().NewPrivateKey(privateKey)
	if err != nil {
		return nil, err
	}
	return priv.PublicKey().Bytes(), nil
}

// xwingPair is an X-Wing key pair, expanded from its 32-byte seed.
type xwingPair struct {
	mlkem  *mlkem.DecapsulationKey768
	x25519 *ecdh.PrivateKey
	public []byte
}

func openXWing(seed []byte) (xwingPair, error) {
	expanded := sha3.SumSHAKE256(seed, 96)
	m, err := mlkem.NewDecapsulationKey768(expanded[:64])
	if err != nil {
		return xwingPair{}, err
	}
	x, err := ecdh.X25519().NewPrivateKey(expanded[64:])
	if err != nil {
		return xwingPair{}, err
	}
	return xwingPair{m, x, append(m.EncapsulationKey().Bytes(), x.PublicKey().Bytes()...)}, nil
}

// decapsulate gets the shared secret back out of an X-Wing ciphertext.
func (p xwingPair) decapsulate(ciphertext []byte) ([]byte, error) {
	fromMLKEM, err := p.mlkem.Decapsulate(ciphertext[:mlkemCiphertext])
	if err != nil {
		return nil, err
	}
	peer, err := ecdh.X25519().NewPublicKey(ciphertext[mlkemCiphertext:])
	if err != nil {
		return nil, err
	}
	fromX25519, err := p.x25519.ECDH(peer)
	if err != nil {
		return nil, err
	}
	return combineXWing(fromMLKEM, fromX25519, ciphertext[mlkemCiphertext:], p.public[mlkemPublic:]), nil
}

// encapsulateXWing makes a shared secret for a public key, and the ciphertext that carries it.
func encapsulateXWing(public []byte) (shared, ciphertext []byte, err error) {
	m, err := mlkem.NewEncapsulationKey768(public[:mlkemPublic])
	if err != nil {
		return nil, nil, err
	}
	peer, err := ecdh.X25519().NewPublicKey(public[mlkemPublic:])
	if err != nil {
		return nil, nil, err
	}
	ephemeral, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	fromX25519, err := ephemeral.ECDH(peer)
	if err != nil {
		return nil, nil, err
	}
	fromMLKEM, sent := m.Encapsulate()
	ours := ephemeral.PublicKey().Bytes()
	return combineXWing(fromMLKEM, fromX25519, ours, peer.Bytes()), append(sent, ours...), nil
}

func combineXWing(fromMLKEM, fromX25519, ephemeral, public []byte) []byte {
	sum := sha3.Sum256(bytes.Join([][]byte{fromMLKEM, fromX25519, ephemeral, public, []byte(`\.//^\`)}, nil))
	return sum[:]
}

func isPostQuantumBox(box []byte) bool { return bytes.HasPrefix(box, []byte(xwingHeader)) }

// sealedOpen opens a box sealed to the holder of privateKey.
func sealedOpen(privateKey, box, bound []byte) ([]byte, error) {
	if isPostQuantumBox(box) {
		return xwingOpen(privateKey, box[len(xwingHeader):], bound)
	}
	if len(privateKey) == postQuantumBytes {
		privateKey = privateKey[32:]
	}
	if len(box) < 32+12+16 {
		return nil, errors.New("box too short")
	}
	priv, err := ecdh.X25519().NewPrivateKey(privateKey)
	if err != nil {
		return nil, err
	}
	ephemeral, err := ecdh.X25519().NewPublicKey(box[:32])
	if err != nil {
		return nil, err
	}
	shared, err := priv.ECDH(ephemeral)
	if err != nil {
		return nil, err
	}
	key, err := sealKey(shared, box[:32], priv.PublicKey().Bytes(), sealInfo)
	if err != nil {
		return nil, err
	}
	return aesOpen(key, box[32:], bound)
}

func xwingOpen(privateKey, box, bound []byte) ([]byte, error) {
	if len(privateKey) != postQuantumBytes {
		return nil, errors.New("this box needs a post-quantum key")
	}
	if len(box) < xwingCiphertext+12+16 {
		return nil, errors.New("box too short")
	}
	pair, err := openXWing(privateKey[:32])
	if err != nil {
		return nil, err
	}
	shared, err := pair.decapsulate(box[:xwingCiphertext])
	if err != nil {
		return nil, err
	}
	key, err := sealKey(shared, box[:xwingCiphertext], pair.public, xwingInfo)
	if err != nil {
		return nil, err
	}
	return aesOpen(key, box[xwingCiphertext:], bound)
}

// xwingBox seals plaintext to a post-quantum public key.
func xwingBox(publicKey, plain, bound []byte) ([]byte, error) {
	shared, ciphertext, err := encapsulateXWing(publicKey)
	if err != nil {
		return nil, err
	}
	key, err := sealKey(shared, ciphertext, publicKey, xwingInfo)
	if err != nil {
		return nil, err
	}
	wrapped, err := aesSeal(key, plain, bound, rand.Reader)
	if err != nil {
		return nil, err
	}
	return bytes.Join([][]byte{[]byte(xwingHeader), ciphertext, wrapped}, nil), nil
}

// sealedBox seals plaintext to a public key. The CLI uses this to share environment keys.
func sealedBox(publicKey, plain, bound []byte) ([]byte, error) {
	if len(publicKey) == xwingPublic {
		return xwingBox(publicKey, plain, bound)
	}
	ephemeral, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	peer, err := ecdh.X25519().NewPublicKey(publicKey)
	if err != nil {
		return nil, err
	}
	shared, err := ephemeral.ECDH(peer)
	if err != nil {
		return nil, err
	}
	key, err := sealKey(shared, ephemeral.PublicKey().Bytes(), publicKey, sealInfo)
	if err != nil {
		return nil, err
	}
	wrapped, err := aesSeal(key, plain, bound, rand.Reader)
	if err != nil {
		return nil, err
	}
	return append(ephemeral.PublicKey().Bytes(), wrapped...), nil
}

// deviceKey derives the key that opens a device-grant box from the device code the CLI holds.
func deviceKey(deviceCode string) ([]byte, error) {
	seed, err := hkdf.Key(sha256.New, []byte(deviceCode), nil, devicePostQuantumInfo, 32)
	if err != nil {
		return nil, err
	}
	classic, err := hkdf.Key(sha256.New, []byte(deviceCode), nil, deviceKeyInfo, 32)
	if err != nil {
		return nil, err
	}
	return append(seed, classic...), nil
}

// currentKey opens the box that holds a person's post-quantum key, with the X25519 key it replaced.
func currentKey(oldKey, box []byte, userID string) ([]byte, error) {
	wrapping, err := hkdf.Key(sha256.New, oldKey, nil, previousKeyInfo, 32)
	if err != nil {
		return nil, err
	}
	key, err := aesOpen(wrapping, box, []byte("user-key|"+userID+"|previous"))
	if err != nil {
		return nil, err
	}
	if len(key) != postQuantumBytes {
		return nil, errors.New("unexpected key length")
	}
	return key, nil
}
