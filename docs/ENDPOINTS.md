# Envi API endpoints

Every route the API server registers, grouped by area. 64 in total.

All source paths are under `server/src/routes/`. Every route is registered in one place: `server/src/app.ts`.
`server/test/routes.test.ts` fails when this file and the routes stop matching.

## Middleware

| Name | Meaning |
|---|---|
| none | Public. No credential needed. |
| Auth | `signedIn` (`server/src/middleware.ts`). Accepts a user session (`Authorization: Bearer <access token>`) or a service token. Sets `user_id`, or `service_env` and the token permission for a service token. A service token is only accepted on the secrets routes, `/values` and `/kv` (403 elsewhere). A session from a read API key may only use GET; one from a write key may only write through projects, environments, secrets and `/kv`. |
| Owner | Auth, plus the caller must own the personal org. Service tokens are refused. |
| Operator | Auth, plus the caller's email is in `ENVI_ADMINS` or the `operators` table (`operator`). Refusal is a 404, so the admin area looks like it does not exist. |
| Manage | Operator with the `admin` role (`canManage`). 404 on refusal. |
| Announce | Operator with the `admin` or `announcer` role (`canAnnounce`). 404 on refusal. |
| Instance admin | Auth, plus the caller is the `admin` in a self-hosted instance's users file (`instanceAdmin`, `server/src/routes/instance.ts`). 404 when the server signs in by email, 403 for anyone else. |
| Signature | No credential. Body must carry a valid `X-Bachs-Signature-V2` (HMAC-SHA256 over `t.body`, 5 minute tolerance). |

---

## Health

Source: `server/src/app.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/health` | none | none | Liveness check. Returns `{"status":"ok"}`. |
| GET | `/instance` | none | none | How this server signs people in: `{mode, sign_in: "email" or "password", passwords, billing, oauth}`. `passwords` is true when Envi Cloud accounts sign in with a password and an emailed code. `oauth` lists wired providers (`["github"]`), empty when off. The dashboard and CLI read it. |

## Sign-in (email code)

Source: `auth.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/request-otp` | none | body `{email}` | Emails a 6 digit login code. Rate limited. 404 `password_sign_in` on a self-hosted instance with a users file. |
| POST | `/auth/verify-otp` | none | body `{email, code}` | Checks the code, creates the account on first sign-in (and sends the welcome email), returns access and refresh tokens. 401 `invalid_code` when wrong; 429 after 10 wrong guesses. 404 on a password instance. 409 `password_required` (after a right code) for an account with an Envi Cloud password, which signs in through `/auth/sign-in`. |
| POST | `/auth/refresh` | none | body `{refresh_token}` | Swaps a refresh token for a new pair, in one transaction. Refresh tokens are single use, except that a second use within 30 seconds gets its own pair while the session the first use made is still signed in (two requests refreshing at once). Later reuse is a 401 and is logged. Rate limited per client IP. |
| POST | `/auth/logout` | none | body `{refresh_token}` | Revokes the refresh token. 401 when it is unknown or already revoked. Rate limited per client IP. |

## Sign-in (password, Envi Cloud)

Every Envi Cloud account and every self-hosted instance without a users file (a users-file instance answers
404). The device runs Argon2id over the password and sends two keys derived from it: the auth key (to sign
in; the server keeps only its SHA-256) and the KEK (which unwraps the person's private key for the new
session; never stored). The password never reaches the server. Signing in is three steps: password, the
emailed code (always), then the authenticator code once two-step sign-in is on.

Source: `auth.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/prelogin` | none | body `{email}` | Returns `{salt, kdf: {memory, passes, parallelism}}` for the email's password. An email without one gets a steady made-up salt, so the answer doesn't reveal who has an account. 120 an hour per IP. |
| POST | `/auth/sign-in` | none | body `{email, auth_key}` | Checks the auth key (32 bytes, base64url) and emails a login code. Returns `{challenge, next: "email_code"}`; 401 "wrong email or password" for any mismatch, with no email sent. 10 tries per 15 minutes per email, 60 per IP. |
| POST | `/auth/sign-in/verify` | none | body `{challenge, code, kek, device_token}` | The emailed code. Checks the KEK opens the account's key first (401 otherwise, code not spent). With two-step sign-in on and no remembered `device_token`, returns `{challenge, next: "totp"}`; otherwise tokens (whose session holds the key) and `two_factor`. A challenge lasts 10 minutes. |
| POST | `/auth/sign-in/totp` | none | body `{challenge, code, kek, remember_device}` | The authenticator code (one used before is refused), or the recovery key (for a lost phone; a recovery code from before still works), which turns two-step sign-in off (`used_recovery_code: true`). Returns tokens; with `remember_device` and the person's setting on, also `device_token` (30 days). 10 wrong codes per 15 minutes per account. |
| POST | `/auth/github/start` | none | body `{next}` | Returns the one-time GitHub authorize page; its state remembers where to land and is single use (10 minutes). 404 when GitHub sign-in is off (no client id/secret, or a users-file instance). 60 per 15 minutes per IP. |
| POST | `/auth/github/callback` | none | body `{code, state}` | Trades GitHub's code for tokens, creating the account on a new verified primary email. 401 on unknown or reused state or unverifiable email; 409 `password_required` for an account with an Envi password. 120 per 15 minutes per IP. |
| POST | `/auth/password-setup` | none | body `{token}` | Opens a set-password link: returns `{email, password}`, the default password, once (`Cache-Control: no-store`). The script's links carry it wrapped by a key from the token; a link asked for later makes a new default password and key pair, and ends every session. Spends every open link for that person. 401 `expired` when used, past 7 days, or the person already chose their own password. 60 an hour per IP. |
| POST | `/auth/password-setup/new-link` | none | body `{email}` | Emails a set-password link to someone without a password of their own (on the default one, or none yet). Nothing changes until the link is opened. Always 202, so it doesn't reveal accounts. 3 an hour per email. |
| POST | `/auth/recover/start` | none | body `{email}` | Emails a code to reset a forgotten password (to accounts with a password of their own; silent otherwise). Always 202. |
| POST | `/auth/recover` | none | body `{email, code, recovery_key, two_factor_code, salt, kdf_*, auth_key, kek}` | Sets a new password with the emailed code. With the recovery key the key pair (and all access) survives; without it a new key pair is made and teammates re-share access. With two-step sign-in on, the recovery key is required (a recovery code from before still works as `two_factor_code`). |

## Sign-in (password, self-hosted)

Source: `instance.ts`. Only when `ENVI_USERS_FILE` is set; otherwise these answer 404.

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/password` | none | body `{email, password}` | Checks the password against the users file and returns access and refresh tokens. 401 `invalid_credentials` when wrong; 429 after 10 tries in 15 minutes. |
| POST | `/me/password` | Auth | users file: body `{current_password, new_password}`; otherwise: body `{salt, kdf_memory, kdf_passes, kdf_parallelism, auth_key, kek, current_auth_key, current_kek}` | Users file: changes your own password, written to the users file as a hash; needs the current one, at least 10 characters. Otherwise: sets your password's salt, Argon2id settings (at least 64 MiB, 3 passes) and auth key hash. A first password makes your key pair and returns `recovery_key` once; a change needs `current_auth_key` and `current_kek` and re-wraps the key pair. Someone still on a default password leaves them empty: the key their session holds is used, and a new `recovery_key` is returned once. Returns new tokens whose session holds the key. |

## CLI sign-in (device flow)

Source: `auth.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/device/code` | none | none | Starts a CLI login. Returns a device code, a user code and the URL to approve it in the browser. 429 after 30 an hour from one IP. |
| POST | `/auth/device/token` | none | body `{device_code, client_crypto?}` | The CLI polls this. Returns pending, denied, expired, or the tokens once approved. With `client_crypto` it also returns `user_id` and the sealed private-key box `user_key_sealed`, and the new session carries no key: the CLI unwraps its own key. Rate limited per client IP. |
| POST | `/auth/device/approve` | Auth | body `{user_code}` | The signed-in browser approves a waiting CLI, sealing the person's key (when the session holds it) to a key only the CLI's device code derives. 429 after 10 tries in 10 minutes per account. |
| POST | `/auth/device/deny` | Auth | body `{user_code}` | The signed-in browser rejects a waiting CLI. |

## API keys

Source: `auth.ts` (exchange) and `account.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/api-key` | none | body `{key}` | Exchanges a personal API key for a session (access and refresh tokens), capped at the key's permission. A key made from a session holding the person's key carries a copy wrapped by itself, so its sessions open values too. |
| POST | `/me/api-keys` | Auth | body `{name, permission, ttl_seconds}` | Creates an API key. The raw key is shown once. |
| GET | `/me/api-keys` | Auth | none | Lists your API keys (no raw values). |
| DELETE | `/me/api-keys/:id` | Auth | path `id` | Revokes an API key. |

## Account

Source: `account.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/me` | Auth | none | The signed-in user, their personal org, `Role` (`admin` or `contributor` on a self-hosted instance, empty otherwise), `Onboarded` (whether the welcome screen is done), `PasswordSet`, `DefaultPassword` (still on the re-encryption script's random password), `TwoFactor`, `RememberDevices`, and `KeyInSession` (whether this session holds the person's key, which values under data keys need). Needs a user session; a service token has no user. |
| POST | `/me/recovery-key` | Auth | none | Makes a new recovery key and returns `{recovery_key}` once; the old one stops working. 409 `password_session_required` from a session without the key. |
| POST | `/me/totp/start` | Auth | none | A new authenticator secret, `{secret, uri}` (`otpauth://` for a QR code), kept pending and sealed to your public key. 409 `password_session_required` without a password. |
| POST | `/me/totp/confirm` | Auth | body `{code}` | Turns two-step sign-in on when the code matches the pending secret, and returns `{two_factor: true}`. No separate recovery codes: the recovery key gets past a lost phone. Needs a session holding the key. |
| POST | `/me/totp/disable` | Auth | body `{code}` | Turns two-step sign-in off after a current code; deletes recovery codes and remembered devices. |
| PUT | `/me/security` | Auth | body `{remember_devices}` | Whether a device that passed every step may skip the authenticator code for 30 days. Off by default; turning it off forgets every remembered device. |
| POST | `/me/onboarded` | Auth | none | Marks the welcome screen done. Idempotent. |

## Projects and environments

Source: `projects.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/projects` | Auth | body `{org_id, name, description?}` | Creates a project with one default environment. The optional description defaults to empty. On a self-hosted instance with a users file, only the admin may. |
| GET | `/projects` | Auth | none | Projects you own or were invited to, each with its description and environment count. |
| DELETE | `/projects/:id` | Auth | path `id` | Deletes a project and everything in it. Owner only. |
| POST | `/projects/:id/environments` | Auth | path `id`, body `{name, is_production}` | Adds an environment. |
| GET | `/projects/:id/environments` | Auth | path `id` | Lists the environments you can see in the project. |
| GET | `/projects/:id/keys` | Auth | path `id` | The secret names in each environment you can see, as `[{ID, Name, Keys}]`, never values: nothing is decrypted or logged as a read. The CLI uses it to warn about a name one environment has and another lacks. |
| GET | `/projects/:id/live` | Auth | path `id`, header `Upgrade: websocket` | Opens a WebSocket held by the project's Durable Object. It sends `{"type":"changed"}` after any successful write to the project or its environments, and nothing else; send `ping` to get `pong`. 403 if you can't see the project, 426 without the upgrade header, 501 `live_unavailable` on a server without Durable Objects (self-hosted), where apps poll instead. |
| PATCH | `/environments/:id` | Auth | path `id`, body `{name, is_production}` | Renames an environment or flips its production flag. |
| DELETE | `/environments/:id` | Auth | path `id` | Deletes an environment and its secrets. |

## Secrets

Source: `secrets.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/environments/:id/secrets` | Auth | path `id` | Lists secret keys and values for the environment. |
| GET | `/environments/:id/secrets/snapshot` | Auth | path `id`, optional header `If-None-Match` | All values as `{KEY: value}` plus the current `revision`, with `ETag: "rev-<revision>"` and `Cache-Control: no-store`. A person who sends back the ETag of the current revision gets 304 with no body: no decryption and no audit event. This is what `envi run` and `envi pull` read, and what the desktop app checks in the background. |
| GET | `/environments/:id/secrets/client-snapshot` | Auth | path `id` | Ciphertext values as base64 plus the caller's DEK envelope and the key version, for clients that decrypt locally. Person-only: service tokens are refused. Scopes still on the server key answer 409 `dek_required`; callers with no envelope answer 403 `key_required`. Reads are audited like server-side reads. |
| PUT | `/environments/:id/secrets` | Auth | path `id`, body `{KEY: value, ...}` | Sets or updates the given keys. Others are left alone. |
| PUT | `/environments/:id/secrets/snapshot` | Auth | path `id`, body `{values, expected_revision}` | Writes every given key in one write; keys left out are kept. Returns 409 `stale_revision` if someone else wrote first. This is what `envi push` uses. |
| PUT | `/environments/:id/secrets/client-snapshot` | Auth | path `id`, body `{values: {KEY: base64box}, expected_revision}` | Stores client-sealed boxes without opening them; the client proves them by reading back. Write-keyed service tokens may use it like the server-side write; read-only tokens are refused. Sealed writes are audited with `local: true`. Scopes still on the server key answer 409 `dek_required`; a moved revision answers 409 `stale_revision`. |
| GET | `/environments/:id/key-recipients` | Auth | path `id` | Lists readers who have a key pair but no DEK envelope for the current version, with their public keys, so a member client can seal them one. Person-only. |
| POST | `/environments/:id/key-envelopes` | Auth | path `id`, body `{version, envelopes: [{user_id, sealed}]}` | Stores client-sealed DEK envelopes for readers; boxes for non-readers and boxes already stored are skipped and counted. Person-only. Boxes over 256 bytes are refused. A moved key answers 409 `stale_key`. Uploads are audited with stored and skipped counts. |
| DELETE | `/environments/:id/secrets/:key` | Auth | path `id`, `key` | Deletes one secret and moves the environment's revision forward. |

Values are encrypted with the environment's data key once the move to data keys has started (and the
environment has been moved, or was empty at its first write); before that, with the server key. A caller
holding no key that opens the environment's data key gets 403 `key_required`: a session from an email-code
sign-in after cutover, a teammate not yet given the key (it is sealed to them the next time a teammate with
access opens the environment), or a service token from before the move that was never used before cutover.
The key-value store (`/kv`) works the same way with one data key per project.

A service token only reaches its own environment (`service_env`). A read-only service token or key cannot use the PUT and DELETE routes; a write service token can use all of them. One write takes at most 1000 keys, names of 1 to 256 characters without `=`, newlines or null bytes, and values up to 64 KiB (400 `invalid_request` otherwise); `PUT /environments/:id/secrets` writes them in one transaction. Every read and write is recorded in the audit log.

## Lookup by name

Source: `secrets.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/values` | Auth | query `project`, `environment` | Values for an environment found by project and environment name instead of ids. A service token ignores the names and gets its own environment. |
| GET | `/kv` | Auth | query `project` | Lists the project-level key-value entries. |
| PUT | `/kv` | Auth | body `{project, key, value}` | Sets one key-value entry. |
| DELETE | `/kv` | Auth | body `{project, key}` | Deletes one key-value entry. |

## Service tokens

Source: `sharing.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/projects/:id/environments/:env/service-tokens` | Auth | path `id`, `env`, body `{name, permission, ttl_seconds}` | Creates a token bound to one environment, for CI and servers. The raw token is shown once. The environment's (and project's key-value) data key is wrapped for it by a key derived from the token. |
| DELETE | `/service-tokens` | Auth | header `X-Service-Token` | Revokes the token passed in the header. 404 if it is not yours. |

## Invitations and collaborators

Source: `sharing.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/invitations/:token` | none | path `token` | Preview of an invitation (project, inviter, environment) for the accept page. |
| POST | `/projects/:id/invitations` | Auth | path `id`, body `{email, environment_id, permission, ttl_seconds}` | Invites someone by email to one environment. Returns 402 if billing refuses the extra member. |
| POST | `/invitations/accept` | Auth | body `{token}` | Accepts an invitation and creates the access grant. Can also return 402. |
| GET | `/projects/:id/collaborators` | Auth | path `id` | People with access to the project, and pending invitations. |
| POST | `/projects/:id/collaborators` | Auth | path `id`, body `{user_id, permission, environment_id}` | Self-hosted only: gives a user of this instance the project (or one environment of it) at `read`, `write` or `manage`, replacing what they had there. Needs manage on the project. 404 on an email-sign-in server. |
| DELETE | `/projects/:id/invitations/:invitationID` | Auth | path `id`, `invitationID` | Cancels a pending invitation. |
| DELETE | `/projects/:id/collaborators/:grantID` | Auth | path `id`, `grantID` | Removes someone's access. |

## Access requests

Someone with a project's envi.toml but no access asks for it; the project's managers approve or deny it.

Source: `sharing.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/projects/:id/access-requests` | Auth | path `id`, body `{environment_id}` (optional) | Asks for access to the project. 201 and an email to its owners, admins and managers for a new request; 200 with the open one when asked again (no email). 404 for no such project, 409 `already_has_access`, 429 after 10 an hour or within a day of a denial. |
| GET | `/access-requests` | Auth | none | Open requests on every project the caller manages: `[{id, project_id, project_name, environment_id, environment_name, email, created_at}]`. |
| POST | `/access-requests/:requestID/approve` | Auth | path `requestID`, body `{permission, environment_id}` | Gives the requester a grant at `read` (default), `write` or `manage`: on `environment_id`, else the environment they asked about, else every non-production environment. Emails them. Needs manage on the project; 402 when the plan doesn't allow another person; 404 when the request isn't open. |
| POST | `/access-requests/:requestID/deny` | Auth | path `requestID` | Declines the request. They can't ask for that project again for a day. |

## Instance users (self-hosted)

Source: `instance.ts`. The people in the users file. Nothing is emailed: a new or reset password is in the reply, once.

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/instance/users` | Instance admin | none | Everyone who can sign in, with their role and the projects each one has been given. |
| POST | `/instance/users` | Instance admin | body `{email}` | Adds a contributor and returns `{id, email, password}` with a generated password. |
| POST | `/instance/users/:id/password` | Instance admin | path `id` | Gives the user a new generated password, returned once. |
| DELETE | `/instance/users/:id` | Instance admin | path `id` | Removes a contributor: they can't sign in, their sessions and API keys stop working, and their project access is removed. The admin can't be removed. |

## Audit log

Source: `account.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/orgs/:id/audit-events` | Auth | path `id` | Recent audit events for the org: who read or changed what, and when. |

## Billing

Source: `billing.ts`. All `/billing` routes act on the caller's personal org.

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/billing` | Owner | none | Plan, currency, billable members this month, amount due, card on file, failed charges. |
| POST | `/billing/payg` | Owner | body `{currency}` (`USD` or `NGN`) | Starts pay as you go. Returns a Bachs checkout URL that saves a card. |
| POST | `/billing/team` | Owner | none | Starts the flat Team plan. Returns a Bachs subscription checkout URL. |
| POST | `/billing/cancel` | Owner | none | Cancels at the end of the period. |
| POST | `/billing/portal` | Owner | none | Returns a Bachs customer portal URL to manage the card. |
| POST | `/billing/retry` | Owner | none | Retries a failed charge now instead of waiting for the next attempt. |
| POST | `/webhooks/bachs` | Signature | raw body | Bachs payment events. Records the plan and charges. Duplicate events are ignored. |

## Operator (admin area)

Source: `admin.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/admin/whoami` | Operator | none | Your operator role. The dashboard uses it to show or hide the admin link. |
| GET | `/admin/stats` | Manage | none | Live numbers: users, projects, secrets, revenue, expenses, recent activity. |
| POST | `/admin/expenses` | Manage | body `{amount_minor, currency, category, description, spent_on, recurring}` | Records an expense. |
| DELETE | `/admin/expenses/:id` | Manage | path `id` | Deletes an expense. |
| GET | `/admin/operators` | Manage | none | Lists operators and their roles. |
| POST | `/admin/operators` | Manage | body `{email, name, role}` (`admin` or `announcer`) | Adds an operator. |
| DELETE | `/admin/operators/:id` | Manage | path `id` | Removes an operator. People in `ENVI_ADMINS` cannot be removed here. |
| GET | `/admin/announcements` | Announce | none | Past announcements. |
| POST | `/admin/announcements` | Announce | body `{subject, body, confirm: true}` | Emails an announcement to every user. `confirm` must be true. |

---

## Notes

- Error bodies use one shape: `{"code": "...", "error": "..."}`.
- Common codes: 400 bad input, 401 bad or expired credential, 402 billing refused, 403 not allowed, 404 not found (also used to hide the admin area), 409 stale revision, 413 body too large (webhook), 429 rate limited (`rate_limited`).
- Every reply carries the standard security headers (`hono/secure-headers`). There are no CORS headers: browsers reach the API through the web app's server-side proxy.
