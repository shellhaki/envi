# Post-quantum cryptography in Envi Secrets

24 December 2026. The machine-readable inventory is [cryptography-bom.json](cryptography-bom.json) (CycloneDX 1.6).
This covers the code in this repository. It is our own review, not an outside audit.

## 1. The threat

A large quantum computer running Shor's algorithm would break X25519, ECDSA, Ed25519 and RSA. None exists today.
Two things follow, and they are not equally urgent:

- **Encryption is at risk now.** Someone can copy encrypted data today and open it once such a machine exists
  ("harvest now, decrypt later"). Secrets often live for years.
- **Signatures are not at risk yet.** Forging one needs the machine at the time of the forgery. Nothing
  collected today becomes forgeable in the past.

Symmetric encryption and hashes hold. Grover's algorithm at most halves the strength of a key on paper, so 256-bit
keys keep a comfortable margin. **No key length in Envi had to grow. One algorithm had to be replaced.**

## 2. Inventory

### Breakable by a quantum computer

| # | What | Algorithm | What it protects | Where | Stored? |
|---|---|---|---|---|---|
| Q1 | Envelopes for people | X25519 | Every environment and key-value data key | `server/src/envelope.ts`, `cli/internal/cli/envelope.go`, `key_envelopes`, `user_keys` | Yes, for years |
| Q2 | Envelopes for agents | X25519 | The same data keys | `routes/agents.ts`, `agent_grants` | Yes |
| Q3 | Two-step sign-in secrets | X25519 | The secret behind authenticator codes | `services/twoFactor.ts`, `users.totp_sealed` | Yes |
| Q4 | Values for agent sessions | X25519 | Single values, for one running process | `routes/connections.ts`, `agent_placeholders` | Until replaced |
| Q5 | CLI sign-in box | X25519 | A person's private key | `services/device.ts` | About 10 minutes |
| Q6 | Sign-in handoff | X25519 | The key that opens a private key | `services/enviAuth.ts` | Not in this database |
| Q7 | Agent proxy and minted credentials | X25519 | Values someone opted in | `routes/proxy.ts`, `routes/minted.ts` | Yes |
| Q8 | Connections to our sites | TLS | Everything in transit | Cloudflare; Caddy when self-hosted | No |
| Q9 | Mac app updates | Ed25519 (minisign) | Update authenticity | `desktop/src-tauri/tauri.conf.json` | Signature |
| Q10 | GitHub App tokens | RS256 | Requests to GitHub | `services/minted.ts` | No |
| Q11 | Local certificate authority | ECDSA P-256 | One task on one machine, 24 hours | `cli/internal/cli/transparent_proxy.go` | No |

### Safe as it is

| What | Algorithm |
|---|---|
| Secret values, key-value stores, `.env` files | AES-256-GCM |
| Passwords | Argon2id, then HKDF-SHA-256 |
| Recovery keys, API keys, service tokens, sessions | 256 random bits, HKDF-SHA-256 and AES-256-GCM |
| Stored tokens | SHA-256 |
| Escrow copies, Vercel sync keys | AES-256-GCM |
| Authenticator codes, webhooks, session cookies | HMAC |

## 3. Order of work

Ranked by how sensitive the data is, how long it has to stay secret, and whether an attacker can collect it today.

| Priority | Items | Decision | State |
|---|---|---|---|
| 1 | Q1, Q2, Q3 | X-Wing, and new data keys for every environment, production first | Built |
| 1 | Q4, Q5 | X-Wing | Built |
| 2 | Q6 | X-Wing. This side accepts the new key; the sending side changes next | Half built |
| 2 | Q7 | Nothing sent to a client reveals the public key, which an attacker needs as well. Remove the feature or wrap with AES | Open |
| Done | Q8 | X25519MLKEM768 was negotiated with `api.` and `envisecrets.com` on 24 December 2026 | In use |
| 3 | Q9, Q11 | ML-DSA, once the tools around them support it | Waiting |
| 3 | Q10 | GitHub decides | Waiting |

## 4. What replaces X25519

**X-Wing** ([draft-connolly-cfrg-xwing-kem](https://datatracker.ietf.org/doc/draft-connolly-cfrg-xwing-kem/)) combines X25519
with ML-KEM-768 ([FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)). An attacker has to break both, so a flaw found in the
newer one leaves us no worse off than before.

- It is still an Internet-Draft. Every box starts with `envi-xw1`, so a later format can be told apart.
- The API uses `@noble/post-quantum`, which has not had an independent audit. The CLI uses ML-KEM from Go's standard
  library. Both are tested against the published vector and open each other's boxes (`server/test/xwing-vectors.json`).

| | X25519 | X-Wing |
|---|---|---|
| Public key | 32 bytes | 1,216 bytes |
| Box around a data key | 92 bytes | 1,188 bytes |

```
private key = X-Wing seed (32) || X25519 private key (32)
box         = "envi-xw1" || X-Wing ciphertext (1120) || nonce (12) || AES-256-GCM(data)
box key     = HKDF-SHA-256(shared secret, salt = ciphertext || public key, info = "envi/seal/v2")
```

The X25519 half of the private key opens older boxes and nothing else.

## 5. How the change works

**A new key per person.** The new key is random. Deriving it from the old one would be useless, since a quantum computer
could work the old private key out from its public half. It is made the next time the person uses Envi, because only then
is their old key available. Nobody has to sign in again: the new key is stored wrapped by the old one, for sessions, API
keys, recovery keys and CLIs that still hold that.

**A new data key per environment.** Sealing the same data key again would leave it exposed in older copies of the
database. So each environment gets a new one, and every version of every value is encrypted again.

**Older CLIs.** They can still read, through the API, while escrow exists. They can't write to an environment that has
moved until they are updated.

## 6. What this does not fix

- **Copies that already exist.** Someone who copied the database before the change still has the old envelopes and
  values. Only changing the secrets themselves makes that copy worthless.
- **The step between the old and new key.** A person's new key is stored wrapped by their old one. An attacker with a copy
  from before, a copy from after, and a quantum computer could follow it. Dropping `user_keys.private_by_previous`
  closes this, once everyone's sessions, API keys and recovery keys have been renewed.
- **Signatures**, until priority 3 is done.

## 7. Running the upgrade

Do all of it on a copy of the database first. Take a backup before touching the real one.

1. Apply `migrations/052_post_quantum.sql`. It only adds columns.
2. Deploy the API everywhere. Nothing changes yet.
3. Look, then rehearse. Neither writes anything:
   ```
   bun scripts/post-quantum.ts --status
   bun scripts/post-quantum.ts --dry-run
   ```
4. Turn it on. **From here an older API can't read new keys, so don't roll the API back past this release.**
   ```
   bun scripts/post-quantum.ts --start --host <database host>
   ```
5. Replace the data keys. Each environment is one transaction. It can be stopped and run again.
   ```
   bun scripts/post-quantum.ts --host <database host>
   ```
6. Check:
   ```
   bun scripts/post-quantum.ts --verify
   bun scripts/post-quantum.ts --status
   ```
7. Run step 5 again some days later. It finishes environments with agents that hadn't been used yet.

It needs `DATABASE_URL`, the API's `ENVI_ENCRYPTION_KEY`, and the `VERCEL_*` settings if environments sync to Vercel. It has
to run before `reencrypt.ts --cutover`, because it opens the current data keys through escrow. Cutover refuses to run
while escrow is the only way into an environment.

A new self-hosted instance starts on X-Wing. An older one does the same steps; `envi-instance` applies the migration
on its next update.
