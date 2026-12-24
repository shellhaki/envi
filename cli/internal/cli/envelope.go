package cli

// Local decryption: open the sealed boxes the server hands out without ever seeing inside them.
// Mirrors server/src/envelope.ts: sealed boxes and AES-256-GCM wraps bound to what the box is for.
//
// There are two kinds of key pair, told apart by length. A post-quantum private key is 64 bytes (an X-Wing
// seed, then an X25519 key that only opens older boxes) and its public key 1216. An X25519 key is 32 and 32.
// X-Wing is X25519 and ML-KEM-768 together (draft-connolly-cfrg-xwing-kem). It and AES-GCM come from
// github.com/envilabs/crypto, the same library the server uses. X25519 on its own is here, to read older boxes.

import (
	"bytes"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"io"

	envicrypto "github.com/envilabs/crypto/go"
)

// sealInfo is the HKDF info for a sealed box key, as on the server.
const sealInfo = "envi/seal/v1"

// xwingHeader starts every post-quantum box.
const xwingHeader = "envi-xw1"

const (
	xwingPublic      = 1216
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
	return envicrypto.Decrypt(key, box, string(bound))
}

// aesSeal wraps plaintext for a purpose, under a fresh nonce.
func aesSeal(key, plain, bound []byte) ([]byte, error) {
	return envicrypto.Encrypt(key, plain, string(bound))
}

// sealKey derives an X25519 box key from the shared secret, the way the server does:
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
		return envicrypto.PublicKeyOf(privateKey[:32])
	}
	priv, err := ecdh.X25519().NewPrivateKey(privateKey)
	if err != nil {
		return nil, err
	}
	return priv.PublicKey().Bytes(), nil
}

func isPostQuantumBox(box []byte) bool { return bytes.HasPrefix(box, []byte(xwingHeader)) }

// sealedOpen opens a box sealed to the holder of privateKey.
func sealedOpen(privateKey, box, bound []byte) ([]byte, error) {
	if isPostQuantumBox(box) {
		if len(privateKey) != postQuantumBytes {
			return nil, errors.New("this box needs a post-quantum key")
		}
		return envicrypto.Open(privateKey[:32], box, string(bound))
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

// sealedBox seals plaintext to a public key. The CLI uses this to share environment keys.
func sealedBox(publicKey, plain, bound []byte) ([]byte, error) {
	if len(publicKey) == xwingPublic {
		return envicrypto.Seal(publicKey, plain, string(bound))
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
	wrapped, err := aesSeal(key, plain, bound)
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
