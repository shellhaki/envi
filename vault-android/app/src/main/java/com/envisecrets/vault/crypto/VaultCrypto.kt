package com.envisecrets.vault.crypto

// Vault cryptography — must interoperate byte-for-byte with the web PWA and
// the Envi server envelope format (server/src/services/keys.ts):
//  - Password -> Argon2id (memory 64 MiB, passes 3, parallelism 1, dkLen 32)
//    -> HKDF-SHA256 split into auth key + KEK. Android has no built-in Argon2id:
//    use a vetted native/JNI implementation and KAT vectors shared with web tests.
//  - User/vault keys: X25519 key pairs; wraps are AES-256-GCM with the bound
//    string as associated data (same bounds as the server: user-key|<id>|password).
//  - Biometric unlock: wrap the vault key with an Android Keystore AES key that
//    requires BIOMETRIC_STRONG auth per use (KeyGenParameterSpec.setUserAuthenticationRequired).
// Storage: EncryptedFile / DataStore with the wrapped blobs only — no plaintext keys on disk.
object VaultCrypto {
    // TODO: deriveKek(password, salt, kdf) -> ByteArray (Argon2id + HKDF, test vectors shared with web).
    // TODO: wrapVaultKey / unwrapVaultKey (AES-GCM, bound associated data).
    // TODO: biometricWrap / biometricUnwrap (Keystore-backed).
}
