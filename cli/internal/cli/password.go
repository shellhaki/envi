package cli

// Password keys: the device runs Argon2id over the password and derives the auth key (sent to sign in) and
// the KEK (unwraps the person's key later). The password itself never leaves the device.

import (
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"

	"golang.org/x/crypto/argon2"
	"golang.org/x/text/unicode/norm"
)

// The weakest settings envi accepts from a server, so a malicious one can't make passwords cheap to guess.
const (
	minKDFMemory      = 65536
	minKDFPasses      = 3
	minKDFParallelism = 1
	// Ceilings so a malicious server can't force unbounded Argon2id work (finding: OOM/hang on sign-in).
	maxKDFMemory      = 1 << 20
	maxKDFPasses      = 100
	maxKDFParallelism = 16
)

type kdfSettings struct {
	Memory      uint32 `json:"memory"`
	Passes      uint32 `json:"passes"`
	Parallelism uint8  `json:"parallelism"`
}

type passwordKeys struct {
	AuthKey []byte
	KEK     []byte
}

// derivePasswordKeys turns a password into the auth key and the KEK. The password is NFC-normalised first,
// so the same password typed on a Mac and on Linux gives the same keys.
func derivePasswordKeys(password string, salt []byte, kdf kdfSettings) (passwordKeys, error) {
	if kdf.Memory < minKDFMemory || kdf.Passes < minKDFPasses || kdf.Parallelism < minKDFParallelism {
		return passwordKeys{}, fmt.Errorf("the server asked for weaker password settings than envi allows (memory %d KiB, %d passes); refusing", kdf.Memory, kdf.Passes)
	}
	if kdf.Memory > maxKDFMemory || kdf.Passes > maxKDFPasses || kdf.Parallelism > maxKDFParallelism {
		return passwordKeys{}, fmt.Errorf("the server asked for stronger password settings than envi allows (memory %d KiB, %d passes, parallelism %d); refusing", kdf.Memory, kdf.Passes, kdf.Parallelism)
	}
	if len(salt) != 16 {
		return passwordKeys{}, errors.New("the server sent a salt of the wrong length; refusing")
	}
	master := argon2.IDKey([]byte(norm.NFC.String(password)), salt, kdf.Passes, kdf.Memory, kdf.Parallelism, 32)
	auth, err := hkdf.Key(sha256.New, master, nil, "envi/auth/v1", 32)
	if err != nil {
		return passwordKeys{}, err
	}
	kek, err := hkdf.Key(sha256.New, master, nil, "envi/kek/v1", 32)
	if err != nil {
		return passwordKeys{}, err
	}
	return passwordKeys{AuthKey: auth, KEK: kek}, nil
}

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }
