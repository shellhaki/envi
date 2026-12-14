package cli

// Local decryption: open the sealed boxes the server hands out without ever seeing inside them.
// Mirrors server/src/envelope.ts: X25519 sealed boxes (an ephemeral public key plus a wrap under the
// shared secret) and AES-256-GCM wraps bound to what the box is for.

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"io"
)

// sealInfo is the HKDF info for a sealed box key, as on the server.
const sealInfo = "envi/seal/v1"

// deviceKeyInfo derives the key that opens a device-grant box from the device code.
const deviceKeyInfo = "envi/device-key/v1"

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
// HKDF over the secret, salted with both public halves.
func sealKey(shared, ephemeral, recipient []byte) ([]byte, error) {
	salt := make([]byte, 0, len(ephemeral)+len(recipient))
	salt = append(salt, ephemeral...)
	salt = append(salt, recipient...)
	return hkdf.Key(sha256.New, shared, salt, sealInfo, 32)
}

// publicKeyOf returns the X25519 public half of a private key.
func publicKeyOf(privateKey []byte) ([]byte, error) {
	priv, err := ecdh.X25519().NewPrivateKey(privateKey)
	if err != nil {
		return nil, err
	}
	return priv.PublicKey().Bytes(), nil
}

// sealedOpen opens a box sealed to the holder of privateKey.
func sealedOpen(privateKey, box, bound []byte) ([]byte, error) {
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
	key, err := sealKey(shared, box[:32], priv.PublicKey().Bytes())
	if err != nil {
		return nil, err
	}
	return aesOpen(key, box[32:], bound)
}

// sealedBox seals plaintext to a public key. Used in tests; the server does the sealing in production.
func sealedBox(publicKey, plain, bound []byte) ([]byte, error) {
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
	key, err := sealKey(shared, ephemeral.PublicKey().Bytes(), publicKey)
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
	return hkdf.Key(sha256.New, []byte(deviceCode), nil, deviceKeyInfo, 32)
}
