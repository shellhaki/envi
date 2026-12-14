# Client-side encryption: architecture proposal

Status: proposal. Nothing here is implemented. The current design is documented in
[concepts/secrets-and-encryption](../../web/app/docs/concepts/secrets-and-encryption/page.mdx):
the server receives the password-derived KEK at sign-in, unwraps the user's X25519
private key, holds it in the session, and decrypts values in memory per request.

This document proposes moving the server to a key-blind role: it stores ciphertext
and authorizes access, but never holds a KEK, a private key, or a project data key.
Client applications (CLI, dashboard, desktop app, CI consumers) do all unwrap,
seal, encrypt, and decrypt work locally.

Rule: the existing server-side unwrapping path stays until the new architecture has
a tested recovery and migration path. No flag day that can strand a customer.

## 1. Trust boundaries and threat model

New boundary:

| Responsibility              | Server | Client |
|-----------------------------|--------|--------|
| Authentication              | Yes    | Sends credentials |
| Authorization               | Yes    | Requests access |
| Store encrypted DEKs        | Yes    | Creates envelopes |
| Unwrap private key          | No     | Yes |
| Unwrap project DEK          | No     | Yes |
| Encrypt secrets             | No     | Yes |
| Decrypt secrets             | No     | Yes |
| Manage membership           | Yes    | Participates in key sharing |

What this defends against: a leaked database backup, a compromised API process, a
malicious deploy, or compelled access. None of them yield plaintext secrets, because
the keys are not there.

What it does not defend against: a compromised client, a malicious client update,
or anyone with legitimate read access. See section 8 for why the browser and the
CLI earn different guarantees.

## 2. Key hierarchy and ownership

Unchanged shapes, moved work:

- Password -> Argon2id (client-side, already the case) -> two sub-keys: an auth
  key that proves identity, and a KEK. The KEK never leaves the client anymore.
- KEK unwraps the user's X25519 private key from `private_by_password`, client-side.
  The server stores the wrapped blob but cannot open it.
- Private key opens the user's DEK envelopes (`key_envelopes`), client-side.
- DEK encrypts values with AES-256-GCM. Binding stays in the associated data:
  `secret|<env>|<name>`, `kv|<project>|<name>`, `envelope|<kind>|<id>|<version>`,
  `user-key|<user>|<how>`, `totp|<user>`. Moving ciphertext between contexts must
  fail authentication at decrypt time.
- Envelopes keep their current layout (32-byte ephemeral public key plus a wrap
  under the shared secret), so existing stored envelopes stay readable by clients
  that implement the same open operation.

The server keeps validating what it can without keys: envelope structure, lengths,
version fields, and that a DEK envelope for a user names that user's public key.
It cannot verify that a value contains any intended plaintext. That check moves to
the write contract in section 5.

## 3. Device enrollment and key handoff

This is the foundational piece: a browser must transfer the private key to an
authorized CLI without the server seeing it.

- The CLI generates an ephemeral X25519 keypair when the device flow starts and
  shows its public key with the user code.
- The approving browser client (which holds the unwrapped private key) seals the
  private key to the CLI's ephemeral public key and uploads the sealed box against
  the device grant.
- The CLI opens the box locally, then caches the private key in the OS keychain.
  Later sessions and personal API keys reuse the cached key, so a bare API key
  never needs decryption power on its own.

The server coordinates (grant state, expiry, approval) and sees only sealed boxes
addressed to keys it does not hold. Design the grant so a sealed box is bound to
the exact device code it was approved for.

## 4. Project DEK sharing and rotation

Sharing becomes a client duty with server coordination:

- When membership changes, the server tells clients which members lack a DEK
  envelope for their current public key.
- A member client holding the DEK seals it to each missing member's public key and
  uploads the envelopes. The server stores them without opening them.
- If no member with the DEK is online, the new member waits. Same availability as
  today, but the work needs a member's client to act, not just any server-side read.
- Rotation: a client holding the current DEK generates the next one, re-encrypts
  values, and uploads new envelopes. Old envelopes stay until every value has moved.

## 5. Read/write API contracts

- Reads return ciphertext plus the caller's own DEK envelope, instead of plaintext.
  The client opens the envelope, then the values.
- Writes accept client-sealed ciphertext. The server checks structure and metadata
  (scope ids, key names, format version) but cannot check bindings, since the bound
  values are the associated data only the key holder can verify.
- Misbinding by a buggy client is therefore possible at write time. Two mitigations:
  keep the existing associated-data bindings as the hard guarantee (a value moved
  between contexts fails to open), and require read-back verification in clients:
  after a write, re-fetch the stored row and trial-decrypt against the expected
  bound before reporting success.
- Add a ciphertext format version from day one, so old and new clients coexist
  during migration. The server advertises which versions each scope uses.

## 6. TOTP and recovery

TOTP: verification must stay server-side, or second-factor attestation means nothing
(a client asserting "2FA passed" is self-attestation). TOTP itself is symmetric, so
the server needs the secret to check codes. Two options:

- A: re-home the TOTP secret under a server-held key. Simple, keeps TOTP, but the
  server can always read TOTP secrets. Say so openly.
- B: move second factor to an asymmetric mechanism (for example WebAuthn), where
  the server holds only a public key. Stronger, but a bigger product change.

Either way, keep the existing replay protection (one code per 30-second step) and
rate limiting on guesses. Recovery keeps working through the recovery key, which
unwraps the private key: under this architecture that unwrap happens client-side,
and the client re-wraps under the new KEK after a password change.

Design account recovery before removing escrow. A user with no password, no device
with a cached key, and no recovery key must have a defined path (today: a new key
pair, teammates re-share). Do not remove the old path until the new one is tested.

## 7. Backward compatibility and migration

- The cutover that retires the server key comes first. This project starts after it.
- Phase 1: clients learn the new read contract (ciphertext plus envelope) while the
  server still decrypts for old clients. Format version marks each scope.
- Phase 2: clients take over writes and sharing. The server stops opening DEKs for
  migrated scopes but keeps the code path for the rest.
- Phase 3: only after tested recovery and migration for every client (CLI, web,
  desktop, service-token consumers): remove server-side unwrapping.
- OAuth-only accounts are already keyless (sessions without a key cannot open
  values). They stay that way until the user sets a password. This architecture
  does not change that requirement: with no password there is no KEK to wrap a key
  under.

## 8. Browser and CLI security guarantees

Do not claim absolute zero-knowledge until the malicious-update story is addressed,
not just the database-access story.

- CLI, desktop app, CI consumers: pinned, independently distributed binaries with
  published hashes. These earn the strong claim: no server compromise reads secrets.
- Dashboard: JavaScript served by Envi itself. Client-side crypto there still trusts
  every deploy. Document it as operator-trusted, and keep the dashboard's guarantees
  weaker than the CLI's until there is a story for served-code integrity
  (reproducible web builds with published attestations, at minimum).

The marketing line follows the engineering: Envi cannot casually read customer
secrets, and pinned clients hold Envi to that even during a server compromise.
The browser dashboard is excluded from the strong claim until served-code integrity
exists.
