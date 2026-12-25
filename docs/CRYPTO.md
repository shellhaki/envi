# Envi end-to-end encryption

> **Not what runs today.** This is a design for end-to-end encryption, set aside on 10 December 2026. For what is live, read
> [POST-QUANTUM.md](POST-QUANTUM.md) and the [security docs](https://docs.envisecrets.com/secrets/security).

Status: draft 1, 2026-12-09. For review before any code is built on it.

This document says exactly how Envi encrypts secrets so that its server cannot read them. Anyone should be
able to check the design from this page alone, and two independent implementations (Go in the CLI,
TypeScript in the dashboard) must produce the same bytes from it. Each section explains why,
not only what.

## 1. What this protects, and what it doesn't

**Protected.** Secret values (and key-value store values) against:
- someone who copies the database, a backup, or the server's logs;
- the people who run the server, including us, and a self-hosted instance's admin;
- a server that is broken into and changes what it sends to clients (an *active* attacker), within the
  limits below.

**Not protected, and said so on the security page:**
- **Names and metadata.** Key names (`STRIPE_KEY`), project and environment names, who has access, when
  things changed, and the audit log stay readable by the server. They power Compare, missing-key warnings,
  `envi diff` and access requests.
- **A compromised device.** Malware on a laptop with Envi signed in can read what that person can read.
- **The browser more than the other clients.** The dashboard's code is sent by the server on every visit, so
  a server that turns malicious could send code that leaks keys. The CLI doesn't have this
  problem: its code is installed, signed and updated separately. People who need the strongest guarantee
  use it.
- **Whole-environment rollback.** A malicious server can show an older, complete, valid state of an
  environment. Clients notice only if they remember a newer revision (the CLI keeps one in `envi.toml`).
- **What a removed member already saw.** Removing someone rotates the key, but they may have copied values.
  People are told to rotate those secrets.
- **Availability.** The server can always refuse to serve data.

## 2. Building blocks

Only standard, widely reviewed primitives. Nothing home-made except how they are put together, which this
document defines.

| Name here | What it is | Standard | Why this one |
|---|---|---|---|
| `X25519` | Key exchange on Curve25519: from my private key and your public key we both get the same shared secret | RFC 7748 | Fast, small keys (32 bytes), no settings to get wrong |
| `AEAD` | XChaCha20-Poly1305: encrypts and detects any change; takes associated data that is checked but not hidden | draft-irtf-cfrg-xchacha, RFC 8439 | A 24-byte random nonce is safe to pick at random every time, so no nonce counters to keep in sync |
| `HKDF` | HKDF-SHA-256: turns one secret into others, each for one purpose | RFC 5869 | Keeps keys for different jobs separate |
| `SHA256` | SHA-256 | FIPS 180-4 | Fingerprints and codes |
| `random(n)` | n bytes from the operating system's secure random source | | |

Libraries: Go uses `golang.org/x/crypto` (`curve25519`, `chacha20poly1305.NewX`, `hkdf`); TypeScript uses
`@noble/curves` (`x25519`) and `@noble/ciphers` (`xchacha20poly1305`) with `@noble/hashes` (`hkdf`,
`sha256`). They are separate codebases, so agreeing on the test vectors is a real check.

**A nonce is a number used once.** AEAD needs a fresh one for every encryption under the same key;
reusing one with the same key can reveal both messages and lets an attacker forge new ones. Every
encryption here draws a new random 24-byte nonce, and the chance of two random 24-byte nonces matching is
negligible even after billions of encryptions.

### Encoding rules

- All multi-byte integers are unsigned, big-endian.
- `u32(n)` is 4 bytes. `lp(bytes)` is `u32(len(bytes)) || bytes`: every field carries its length, so two
  different lists of fields can never encode to the same bytes.
- Text is UTF-8. Ids are the canonical lowercase UUID text (`9b2f…-…`).
- Binary values travel in JSON as unpadded base64url.
- `||` means concatenation.

## 3. The keys

```
device key ──opens──▶ user key ──opens──▶ environment key ──opens──▶ secret values
recovery key ──opens──▶ user key
API key ──opens──▶ user key
service token ──opens──▶ environment key
```

| Key | Type | Made where | Kept where |
|---|---|---|---|
| **Device key** | X25519 pair | On each device, when it first signs in | Never leaves the device. CLI: `device.key` in the config folder, mode 0600. Browser: IndexedDB for that site |
| **User key** | X25519 pair | On the person's first device, at sign-up | Public half on the server. Private half on the server only inside envelopes (section 5): one per device, one for the recovery key, one per API key |
| **Recovery key** | 32 random bytes | At sign-up | Shown once for the person to print or save. The server keeps only the public half of the key pair derived from it |
| **Environment key** | 32 random bytes, numbered from 1 | By a member's device when the environment is created, and again at every rotation | On the server only inside envelopes: one per member with access, one per service token |
| **Service token key** | 32 random bytes in the token | When the token is made | In CI's secret settings, inside the token string. Never sent to the server |

### Key pairs made from a secret

The recovery key, API keys and service tokens are random strings a person copies around; each one becomes an
X25519 key pair like this:

```
private = HKDF(ikm = secret, salt = "", info = label, length = 32)
public  = X25519(private, basepoint)
```

with `label` = `"envi/recovery/v1"`, `"envi/api-key/v1"` or `"envi/service-token/v1"`. X25519 clamps the
private key itself, as RFC 7748 says; implementations pass the 32 bytes unchanged.

### Fingerprints

When a client shows someone else's public key so a person can compare it out of band:

```
fingerprint = first 10 bytes of SHA256("envi/fingerprint/v1" || public)
```

written as 20 lowercase hex characters in groups of four: `3f9a 01c2 77de 5b08 e4a1`.

## 4. Encrypting a value

Every secret value (and key-value store value) is encrypted with the environment key (or project key for
the key-value store) like this:

```
nonce = random(24)
ad    = lp("envi/value/v1") || lp(environment_id) || lp(key_name) || u32(key_version)
box   = 0x01 || nonce || AEAD.encrypt(key = environment_key, nonce, plaintext = value, ad)
```

The first byte is the format version. The server stores `box` as it is and returns it as it is.

**Why the associated data.** It ties each value to its place. If the server moved the box of `STRIPE_KEY` into
`DATABASE_URL`, or into another environment, the `ad` the client rebuilds wouldn't match and decryption fails
instead of silently using the wrong value. `key_version` stops the server from presenting a value
encrypted under an older environment key as current.

**Decrypting.** The client rebuilds `ad` from what it expects (the environment it asked for, the key name it
is reading, the key version it holds), refuses a first byte other than `0x01`, and treats a failed decryption
as an error to show, never as an empty value.

## 5. Envelopes: sealing a key to someone

An envelope carries a key (a user private key or an environment key) to the holder of a public key, without
anyone in between being able to open it.

**Sealing** `payload` to `recipient_public` for a given `context`:

```
eph_private = random(32)
eph_public  = X25519(eph_private, basepoint)
shared      = X25519(eph_private, recipient_public)        refuse if all 32 bytes are zero
key         = HKDF(ikm = shared, salt = eph_public || recipient_public, info = "envi/seal/v1", length = 32)
nonce       = random(24)
ad          = lp("envi/seal/v1") || context
envelope    = 0x01 || eph_public || nonce || AEAD.encrypt(key, nonce, payload, ad)
```

**Opening** with `recipient_private`: read `eph_public` and `nonce`, compute `shared` with
`X25519(recipient_private, eph_public)`, refuse an all-zero result, derive `key` the same way with the
recipient's own public key, rebuild `ad` from the context the client expects, decrypt.

A new throwaway key pair for every envelope means the sender needs no key of their own to seal, and two
envelopes of the same payload look unrelated.

**The context binds an envelope to its slot**, for the same reason as a value's associated data: a server that
hands a client the right key in the wrong place must be caught. Contexts:

| Envelope | `context` |
|---|---|
| User private key for a device | `lp("user-key") \|\| lp(user_id) \|\| lp("device") \|\| lp(device_id)` |
| User private key for the recovery key | `lp("user-key") \|\| lp(user_id) \|\| lp("recovery") \|\| lp("")` |
| User private key for an API key | `lp("user-key") \|\| lp(user_id) \|\| lp("api-key") \|\| lp(api_key_id)` |
| Environment key for a member | `lp("environment-key") \|\| lp(environment_id) \|\| u32(key_version) \|\| lp("user") \|\| lp(user_id)` |
| Environment key for a service token | `lp("environment-key") \|\| lp(environment_id) \|\| u32(key_version) \|\| lp("service-token") \|\| lp(token_id)` |

Example of what this stops: without the environment id in the context, a server could give a member the key
of environment A labelled as environment B's. Their next push to B would then be encrypted under A's key,
readable by everyone in A.

## 6. The flows

### Sign-up (first device)

1. The device makes its device key and a user key, and a recovery key.
2. It seals the user private key to its own device public key, and to the recovery public key.
3. It uploads the user public key, its device public key, the recovery public key and both envelopes.
4. It shows the recovery key once, as `envi-recovery-` followed by the 32 bytes in base32 in groups of
   four, and asks the person to save it. The server never sees it.

### Signing in on a new device

This is the device flow Envi already has (the CLI prints a code, an existing device approves it), with the
key handed over as part of the approval.

1. The new device makes its device key and sends the public half with `POST /auth/device/code`.
2. **The code it prints is computed from that public key**, on the new device:
   `code = first 10 characters of base32(SHA256("envi/device-code/v1" || device_public))`, shown as
   `XXXXX-XXXXX`. The server stores the code it is given but doesn't make it.
3. An existing device (the dashboard in a browser already set up) asks the server for the
   pending request matching the code typed or opened from the link, gets the device public key, **recomputes
   the code from that key**, and shows it: "Approve the device showing `K7M2Q-…`?". The person checks it
   matches the terminal.
4. On approval, the existing device seals the user private key to the new device public key and uploads the
   envelope with the approval.
5. The new device receives its session and its envelope, and opens it.

**Why the code comes from the key.** Without it, a malicious server could replace the new device's public
key with its own and the person would approve the server. With it, the server would need a key pair whose
code matches the one on the person's screen: 50 bits, about a quadrillion tries, inside the 15 minutes the
request lives. The approving device does the check, so a server can't skip it.

A device with no existing device to approve it uses the recovery key instead: the person types it, the
device opens the recovery envelope, and registers itself.

### Pushing and reading secrets

1. The client fetches its envelope for the environment's current key version and opens it with the user
   private key.
2. To write, it encrypts each value (section 4) and uploads the boxes, with the environment's revision as
   today.
3. To read, it fetches the boxes and decrypts each with the key version the server says it used, after
   checking that version is one the client holds an envelope for.

### Sharing (invitations, access requests, the Users page)

1. A manager's device fetches the new member's user public key and shows its fingerprint where the manager
   can compare it (the dashboard, the app, `envi share` output).
2. It seals the environment key (each one the member gets) to that public key and uploads the envelopes.
3. If the new member has no user key yet (no account, or never signed in since this change), the grant is
   recorded as **waiting for a key**. The next time any manager's device is online it seals the key and
   uploads the envelope; the member sees access from then on.

### Removing someone (rotation)

1. The remover's device makes environment key version `n + 1`.
2. It downloads every value, decrypts it with version `n`, encrypts it with `n + 1` (new `ad` with the new
   version), and seals `n + 1` to every remaining member and service token.
3. It uploads all of that in one request; the server swaps it in in one transaction and deletes the
   envelopes of version `n`.

Rotation can also be run on its own (`envi env rotate-key`), for example after a laptop is lost.

### Service tokens (CI)

A service token is

```
envi_st_<id>.<auth>.<key>
```

with `id` 16 random bytes, `auth` 32 random bytes and `key` 32 random bytes, each base64url.

- Requests send only `envi_st_<id>.<auth>`. The server stores `SHA256(auth)` and checks it, as it checks
  tokens today.
- `<key>` never leaves CI. It derives the token's key pair (section 3), which opens the environment key
  envelope made for that token when the token was created.

### Local projects (encrypted .env files)

A local project's file key is generated by the server at creation (32 random bytes), sealed with AES-256-GCM under a key derived by SHA-256 from `ENVI_FILE_KEY_SECRET` (without it, from the pre-login secret or the encryption key, as before that setting existed; `reencrypt.ts --file-keys` moves older ones), bound to the purpose string `envi/file-key/v1`, and stored in `projects.file_key_sealed`. `GET /projects/:id/file-key` returns the key (base64) to anyone who can view the project; the CLI then encrypts `.env` bytes locally (AES-256-GCM, bound to `envi/env-file/v1:<project id>`, nonce-prefixed, base64 text written back over the `.env` file itself (or to a separate `--out` file)). This is the one deliberate exception to client-sealing: an operator holding both the database and the deployment secret can recover a local project's file key. Secret values are never stored server-side for these projects.

### Personal API keys

Same shape as service tokens (`envi_key_<id>.<auth>.<key>`), but `<key>` opens an envelope of the person's
user private key, so a headless server signed in with an API key can read what the person can.

### Recovery

The person types the recovery key on a new device. The device derives the recovery key pair, fetches and
opens the recovery envelope, then registers itself as in "Signing in on a new device", step 1, and seals the
user key to itself. A person can make a new recovery key at any time from a signed-in device; the old
recovery envelope is deleted.

## 7. Rules every client follows

- **Refuse what it doesn't know.** A first byte other than `0x01`, an envelope for a key version it didn't
  ask for, a missing field: error, never a fallback.
- **Never go back to server-side encryption.** Once a client has seen an environment as end-to-end
  encrypted, it refuses to treat it as server-encrypted again, whatever the server says. The CLI records
  this in `envi.toml`; the app and the dashboard in their local storage.
- **Never send a private key, the recovery key, or the `<key>` part of a token** to the server.
- **Fail loudly.** A value that won't decrypt is an error with the fix ("this value was changed or moved by
  someone who couldn't encrypt it. Ask a manager to check the environment's history"), never an empty value.
- **Show fingerprints** wherever a person seals a key to someone else.

## 8. Moving existing projects

Projects made before this change are encrypted with the server's key. Each environment has a flag:
`encryption = 'server'` (today) or `'client'` (this document).

1. Clients that understand both ship first.
2. The next time someone with manage access uses a client on an old project, it offers to upgrade: it reads
   the values the old way, makes environment keys, encrypts every value, seals keys to every member who
   has a user key (the rest wait, as in "Sharing"), and uploads it all in one request. The server deletes
   the server-encrypted copies in the same transaction.
3. Old service tokens keep working on old environments. After an environment is upgraded, they are listed
   for the manager to replace, because the old format has no `<key>` part.
4. When every environment is upgraded, `ENVI_ENCRYPTION_KEY` is deleted from production. The security page
   gives that date: secrets stored before it may still be in database backups encrypted with the old key
   until the backups age out, so we advise rotating anything sensitive stored before then.

## 9. Test vectors

`testdata/crypto/vectors.json` lists fixed inputs and the exact expected outputs for: `lp` encoding, key
pairs from secrets, fingerprints, device codes, value boxes, envelopes for every context, and cases that
must fail (wrong context, wrong key version, a flipped byte, an unknown version byte, an all-zero shared
secret). Randomness (nonces, throwaway keys) is passed in explicitly in the vectors. The Go and TypeScript
implementations both run every vector in their tests.

## 10. Changing this document

The format version byte and every label (`envi/value/v1`, `envi/seal/v1`, ...) end in a version. A change
that alters bytes gets new labels and a new version byte; old ones stay readable until no data uses them.
Every change to this document gets new test vectors and a review before code.
