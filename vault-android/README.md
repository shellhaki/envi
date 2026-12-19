# Envi Vault — Android app

Native Android client for Envi Vault (the free personal vault). The web PWA (`web/app/(app)/vault`) is the
iOS/installable surface; this app is where real Android autofill and biometric unlock live.

## Prerequisites (this machine currently has JDK only)
- JDK 17+ (present: OpenJDK 27)
- Android SDK: `brew install --cask android-commandlinetools`, then accept licenses and install
  `platforms;android-35` and `build-tools;35.0.0` with sdkmanager
- Gradle wrapper: run `gradle wrapper` once Gradle is installed (or open in Android Studio, which generates it)

## Build / run
```bash
./gradlew :app:assembleDebug   # after SDK + wrapper exist
adb install app/build/outputs/apk/debug/app-debug.apk
```

## Architecture notes
- Min SDK 26 (Android 8): AutofillService + BiometricPrompt baseline.
- Unlock chain: vault password → Argon2id → KEK → unwrap vault key → decrypt items locally.
  Biometrics re-unlock the same vault key through an Android Keystore key (BIOMETRIC_STRONG).
- Autofill: `VaultAutofillService` parses the view structure, matches package/host to vault items,
  and fills behind FLAG_AUTHENTICATE so a biometric is required before credentials are revealed.
- Sync (next slice): item ciphertexts sync from the Envi API; the server stores envelopes and
  blobs only and can never decrypt (same model as Envi Cloud client-sealed writes).
- Shared test vectors with the web PWA are required before trusting interop: same Argon2id
  parameters, HKDF labels, AES-GCM bounds, and X25519 envelope format as the server.

## Status
Scaffold only (UI shell + service shells). Crypto, storage, sync, and autofill matching are TODOs
documented in each file — deliberately not faked.
