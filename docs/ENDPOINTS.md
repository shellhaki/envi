# Envi API endpoints

Every route the API server registers, grouped by area. 170 in total.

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
| Signature | No credential. Body must carry a valid `Paystack-Signature` (HMAC-SHA512 over `t.body` with the `whsec_` secret, 5 minute tolerance; the legacy `X-Paystack-Signature` is accepted as a fallback). |

---

## Health

Source: `server/src/app.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/health` | none | none | Liveness check. Returns `{"status":"ok"}`. |
| GET | `/instance` | none | none | How this server signs people in: `{mode, sign_in: "email" or "password", passwords, billing, oauth, auth?}`. `passwords` is true when Envi Cloud accounts sign in email-first (a password only when the address is new). `oauth` lists wired providers (`["github"]`), empty when off. `auth` is the address of Envi Auth, present when it signs people in. The dashboard and CLI read it. |

## Sign-in (Envi Auth, Envi Cloud)

On when `ENVI_AUTH_URL`, `ENVI_AUTH_CLIENT_SECRET` and `ENVI_AUTH_HANDOFF_KEY` are set; 404 otherwise. People prove
who they are at Envi Auth and come back with a code. Auth passes along the KEK sealed to this server and can't open
it. While this is on, every endpoint in the next two sections except `/auth/refresh` and `/auth/logout`, and
`/me/password`, answers 410 `use_envi_auth`: an emailed code alone would go around Auth.

Source: `auth.ts` (`enviAuth.ts` for the flow)

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/envi/start` | none | body `{next, origin}` | Returns `{url, state}`: the Envi Auth page to send the browser to, and the state the dashboard keeps in a cookie. Lasts an hour, works once. `origin` picks the dashboard or Vault to return to; anything else means the dashboard. 120 per 15 minutes per IP. |
| POST | `/auth/envi/finish` | none | body `{code, state}` | Swaps the code at Auth, links or makes the account by its checked email, and opens the person's key. Returns tokens whose session holds the key, or `{challenge, next_step}` with `next_step` `"recovery"` (the password was reset). Never asks for an authenticator code, even when two-step sign-in was set up before. Also `next` and `auth_token` (for signing out). 401 `expired`, 403 when the answer wasn't for this sign-in. 120 per 15 minutes per IP. |
| POST | `/auth/envi/step` | none | body `{challenge, code, start_over}` | The recovery key. `start_over` makes a new key pair instead, turns two-step sign-in off and ends every other session. Returns tokens like `finish`. Someone still on a password Envi made for them is never asked for the recovery key while the server keeps its copy of the data keys: they get a new key pair. A challenge lasts 10 minutes. 60 per 15 minutes per IP. |

## Sign-in (email-first, Envi Cloud)

Every Envi Cloud account and every self-hosted instance without a users file (a users-file instance answers
404). The address decides the path: a new one sets a password (making its key pair), proves its inbox with
an emailed code, then enrolls two-step sign-in before its first session exists; an existing one proves its
inbox with an emailed code, then its authenticator only when two-step sign-in is on for it. No password step
exists for existing users. The device runs Argon2id over a new password and sends two keys derived from it:
the auth key (the server keeps only its SHA-256) and the KEK (which unwraps the person's private key;
never stored). The password never reaches the server.

Source: `auth.ts` (`emailAuth.ts` for the flow)

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/start` | none | body `{email}` | Which sign-in path an address takes: `{isNew, password, salt?, kdf?}` (salt and KDF settings only when the account has a password, for the password bridge). 120 an hour per IP. Answering whether the address is new or has a password reveals account existence; accepted so the page can route, and a salt is not secret. |
| POST | `/auth/sign-up` | none | body `{email, salt, kdf_memory, kdf_passes, kdf_parallelism, auth_key, kek}` | Sets a new account's password (making its key pair) and emails its first code. Returns `{challenge, next: "email_code", recovery_key}` (the key shown once); 409 `account_exists` when the address already has a password. 60 per 15 minutes per IP. |
| POST | `/auth/sign-up/verify` | none | body `{challenge, code, kek}` | The emailed code, proving the inbox. Returns `{challenge, next: "totp", secret, uri}` (the secret for the QR code). The KEK must open the new key pair first (401 otherwise, code not spent). A challenge lasts 10 minutes. |
| POST | `/auth/sign-up/totp` | none | body `{challenge, code, kek}` | A code from the new authenticator. Starts the first session, holding the new key, and reports two-step sign-in as on. |
| POST | `/auth/request-otp` | none | body `{email}` | Emails a 6 digit login code to an existing account. Rate limited. 404 `password_sign_in` on a self-hosted instance with a users file. |
| POST | `/auth/verify-otp` | none | body `{email, code, device_token?}` | Checks the code for an existing account. 404 `account_not_found` for a new address (it signs up first, so this step never creates one). 401 `invalid_code` when wrong; 429 after 10 wrong guesses. With two-step sign-in on and no remembered `device_token`, returns `{challenge, next: "totp"}` instead of tokens: no session exists yet. Otherwise returns access and refresh tokens (whose session holds no key). 404 on a password instance. |
| POST | `/auth/verify-totp` | none | body `{challenge, code, remember_device}` | The authenticator code for an existing account (one used before is refused), or the recovery key (for a lost phone; a recovery code from before still works), which turns two-step sign-in off (`used_recovery_code: true`). Returns tokens (holding the key only after a recovery key) and `two_factor`; with `remember_device` and the person's setting on, also `device_token` (30 days). 10 wrong codes per 15 minutes per account. |
| POST | `/auth/password-login` | none | body `{email, kek}` | The password bridge for accounts made before passwordless sign-in: the password-derived KEK opens the account key and backfills the server-sealed authenticator copy from the legacy secret, then returns `{challenge, next: "totp"}` — or tokens holding the key when two-step is off. 401 `invalid_password` (generic, no oracle) when the KEK doesn't open the key; 15 tries per 15 minutes per IP and email. 404 on a password instance. |
| POST | `/auth/refresh` | none | body `{refresh_token, auth_token?}` | Swaps a refresh token for a new pair, in one transaction. Refresh tokens are single use, except that a second use within 30 seconds gets its own pair while the session the first use made is still signed in (two requests refreshing at once). Later reuse is a 401 and is logged. With Envi Auth, also 401 when the account is disabled or was signed out everywhere, or when the Envi sign-in `auth_token` came from was ended; when Auth can't be reached the session goes on. Rate limited per client IP. |
| POST | `/auth/logout` | none | body `{refresh_token, auth_token?}` | Revokes the refresh token, and ends the Secrets sign-in `auth_token` came from at Envi Auth. Other Envi apps stay signed in. 401 when it is unknown or already revoked. Rate limited per client IP. |

## Sign-in (passwords, settings and recovery, Envi Cloud)

Passwords are set at sign-up or in Settings, and changed or recovered here; they are never entered to sign
in. A users-file instance answers 404 on these (it signs in through `/auth/password` instead).

Source: `auth.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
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
| POST | `/me/password` | Auth | users file: body `{current_password, new_password}`; otherwise: body `{salt, kdf_memory, kdf_passes, kdf_parallelism, auth_key, kek, current_auth_key, current_kek}` | Users file: changes your own password, written to the users file as a hash; needs the current one, at least 10 characters. Otherwise: sets your password's salt, Argon2id settings (at least 64 MiB, 3 passes) and auth key hash. A first password makes your key pair and returns `recovery_key` once; a change needs `current_auth_key` and `current_kek` and re-wraps the key pair. Someone still on a default password passes it as the current one, and a new `recovery_key` is returned once. Returns new tokens whose session holds the key. |

## CLI sign-in (device flow)

Source: `auth.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/device/code` | none | none | Starts a CLI login. Returns a device code, a user code and the URL to approve it in the browser. 429 after 30 an hour from one IP. |
| POST | `/auth/device/token` | none | body `{device_code, client_crypto?}` | The CLI polls this. Returns pending, denied, expired, or the tokens once approved. With `client_crypto` it also returns `user_id` and the sealed private-key box `user_key_sealed`, and the new session carries no key: the CLI unwraps its own key. A CLI that doesn't send `X-Envi-Crypto: 2` can't open a post-quantum box, so its session carries the key instead. Rate limited per client IP. |
| POST | `/auth/device/approve` | Auth | body `{user_code}` | The signed-in browser approves a waiting CLI, sealing the person's key (when the session holds it) to a key only the CLI's device code derives. 429 after 10 tries in 10 minutes per account. |
| POST | `/auth/device/deny` | Auth | body `{user_code}` | The signed-in browser rejects a waiting CLI. |

## API keys

Source: `auth.ts` (exchange) and `account.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/auth/api-key` | none | body `{key}` | Exchanges a personal API key for a session (access and refresh tokens), capped at the key's permission. A key made from a session holding the person's key carries a copy wrapped by itself, so its sessions open values too. 401 when the account is disabled at Envi Auth. |
| POST | `/me/api-keys` | Auth | body `{name, permission, ttl_seconds}` | Creates an API key. The raw key is shown once. |
| GET | `/me/api-keys` | Auth | none | Lists your API keys (no raw values). |
| DELETE | `/me/api-keys/:id` | Auth | path `id` | Revokes an API key. |

## Account

Source: `account.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/me` | Auth | none | The signed-in user, their personal org, `Role` (`admin` or `contributor` on a self-hosted instance, empty otherwise), `Onboarded` (whether the welcome screen is done), `PasswordSet`, `DefaultPassword` (still on the re-encryption script's random password), `TwoFactor`, `RememberDevices`, `AutoApproveAgentTasks`, and `KeyInSession` (whether this session holds the person's key, which values under data keys need), `HasRecoveryKey`, and `Username` and `Picture` from Envi Auth (up to 5 minutes old; null on self-hosted instances or when Auth can't be reached). Needs a user session; a service token has no user. |
| GET | `/me/salt` | Auth | none | The salt and Argon2id settings for your own password, so this device can derive its keys (to prove the current password when changing it). 404 without a password of your own. |
| POST | `/me/recovery-key` | Auth | none | Makes a new recovery key and returns `{recovery_key}` once; the old one stops working. 409 `password_session_required` from a session without the key. |
| POST | `/me/totp/start` | Auth | none | A new authenticator secret, `{secret, uri}` (`otpauth://` for a QR code), kept pending and sealed to your public key. 409 `password_session_required` without a password. |
| POST | `/me/totp/confirm` | Auth | body `{code}` | Turns two-step sign-in on when the code matches the pending secret, and returns `{two_factor: true}`. No separate recovery codes: the recovery key gets past a lost phone. Needs a session holding the key. |
| POST | `/me/totp/disable` | Auth | body `{code}` | Turns two-step sign-in off after a current code; deletes recovery codes and remembered devices. |
| PUT | `/me/agent-tasks` | Auth | user session, body `{enabled: boolean}` | Automatically approve newly filled requests for the requesting session when the project allows tasks. Defaults on. Does not modify earlier approvals. |
| PUT | `/me/security` | Auth | body `{remember_devices}` | Whether a device that passed every step may skip the authenticator code for 30 days. Off by default; turning it off forgets every remembered device. |
| PUT | `/me/username` | Auth | user session, body `{username}` | Changes your username at Envi Auth, for every Envi product. 409 `username_taken` or `username_cooldown` (one change every 30 days). 404 without an Envi Auth account. |
| PUT | `/me/picture` | Auth | user session, body `{picture}` (PNG, JPEG or WebP as base64url, up to 1,000,000 characters) | Changes your picture at Envi Auth, for every Envi product. 404 without an Envi Auth account. |
| DELETE | `/me/picture` | Auth | user session | Removes your picture. |
| POST | `/me/onboarded` | Auth | none | Marks the welcome screen done. Idempotent. |

## Vault Personal workspace

| Method | Path | Middleware | Input | What it does |
| --- | --- | --- | --- | --- |
| GET | `/vault/personal/items` | signedIn, vaultOwner | none | Lists the owner's sample item summaries and the fictional sample catalog. |
| POST | `/vault/personal/items` | signedIn, vaultOwner | JSON `sample_key` | Adds a catalog item to My Vault. Re-adding the same sample returns its existing item. |
| GET | `/vault/personal/items/:id` | signedIn, vaultOwner | Item ID | Loads an owned sample note or login details with the password omitted. |
| POST | `/vault/personal/items/:id/reveal` | signedIn, vaultOwner | Login item ID | Returns the fictional password for an owned sample login. |
| DELETE | `/vault/personal/items/:id` | signedIn, vaultOwner | Item ID | Removes an owned sample item. Unknown or foreign IDs return 404. |
| GET | `/vault/personal/shared` | signedIn, vaultOwner | none | Lists owned and accepted shared vaults. |
| POST | `/vault/personal/shared` | signedIn, vaultOwner | JSON `name` | Creates an empty shared Personal vault. |
| GET | `/vault/personal/shared/:id` | signedIn, vaultOwner | Vault ID | Reads current shared items and contacts, or the matching signed-in recipient's pending invitation. |
| POST | `/vault/personal/shared/:id/invites` | signedIn, vaultOwner | Vault ID, JSON `email`, `role` | Owner emails a seven-day invitation to a Viewer or Editor. |
| POST | `/vault/personal/shared/:id/accept` | signedIn, vaultOwner | Vault ID, JSON `code` | Matching account spends the invitation code to join. |
| DELETE | `/vault/personal/shared/:id/invites/:invite` | signedIn, vaultOwner | Vault and invitation IDs | Owner revokes a pending invitation or membership. |
| POST | `/vault/personal/shared/:id/items` | signedIn, vaultOwner | Vault ID, JSON `private_item_id` | Owner or Editor explicitly copies an owned fictional sample into the shared vault. |
| GET | `/vault/personal/shared/:id/items/:item` | signedIn, vaultOwner | Vault and item IDs | Authorized member reads a shared sample with the password omitted. |
| POST | `/vault/personal/shared/:id/items/:item/reveal` | signedIn, vaultOwner | Vault and login IDs | Authorized member requests the fictional password of a shared login. |
| DELETE | `/vault/personal/shared/:id/items/:item` | signedIn, vaultOwner | Vault and item IDs | Owner or Editor removes the shared copy only. |

## Vault Business workspace

| Method | Path | Middleware | Input | What it does |
| --- | --- | --- | --- | --- |
| GET | `/vault/business/companies` | signedIn, vaultOwner | none | Lists owned and joined companies. |
| POST | `/vault/business/companies` | signedIn, vaultOwner | JSON `name` | Creates a company owned by the signed-in person. |
| GET | `/vault/business/companies/:company` | signedIn, vaultOwner | Company ID | Lists accessible vaults and owner-visible people and groups. |
| GET | `/vault/business/companies/:company/activity` | signedIn, vaultOwner | Company ID, optional `before` cursor | Owner lists up to 50 company audit events. Returns `next_before` if more exist. |
| POST | `/vault/business/companies/:company/invites` | signedIn, vaultOwner | Company ID, JSON `email` | Owner emails or resends a seven-day invitation. |
| GET | `/vault/business/companies/:company/invitation` | signedIn, vaultOwner | Company ID | Returns the current account's pending invitation. |
| POST | `/vault/business/companies/:company/invites/accept` | signedIn, vaultOwner | Company ID, JSON `code` | Matching account spends the emailed code and becomes a company member. |
| DELETE | `/vault/business/companies/:company/invites/:invite` | signedIn, vaultOwner | Company and invitation IDs | Owner cancels a pending invitation. |
| DELETE | `/vault/business/companies/:company/people/:person` | signedIn, vaultOwner | Company and person IDs | Owner removes membership and inherited and direct access. |
| POST | `/vault/business/companies/:company/groups` | signedIn, vaultOwner | JSON `name` | Owner creates a group. |
| PUT | `/vault/business/companies/:company/groups/:group/people/:person` | signedIn, vaultOwner | Company, group and person IDs | Owner assigns a company member to a group. |
| DELETE | `/vault/business/companies/:company/groups/:group/people/:person` | signedIn, vaultOwner | Company, group and person IDs | Owner removes a group member. |
| POST | `/vault/business/companies/:company/vaults` | signedIn, vaultOwner | JSON `name` | Owner creates an empty company vault. |
| GET | `/vault/business/companies/:company/vaults/:vault` | signedIn, vaultOwner | Company and vault IDs | Shows capabilities, authorized sample summaries and allowed grants. |
| POST | `/vault/business/companies/:company/vaults/:vault/grants` | signedIn, vaultOwner | JSON `principal`, `id`, `permission` | Owner grants View, Edit or Manage access to a group or person. |
| DELETE | `/vault/business/companies/:company/vaults/:vault/grants/:grant` | signedIn, vaultOwner | Company, vault and grant IDs | Owner revokes any grant. Delegated managers can revoke View and Edit grants. |
| POST | `/vault/business/companies/:company/vaults/:vault/items` | signedIn, vaultOwner | JSON `sample_key` | Owner or Editor adds a fictional sample. |
| GET | `/vault/business/companies/:company/vaults/:vault/items/:item` | signedIn, vaultOwner | Company, vault and item IDs | Authorized Viewer or Editor opens sample details. The password is omitted. |
| POST | `/vault/business/companies/:company/vaults/:vault/items/:item/reveal` | signedIn, vaultOwner | Company, vault and item IDs | Authorized Viewer or Editor requests a fictional password. |
| DELETE | `/vault/business/companies/:company/vaults/:vault/items/:item` | signedIn, vaultOwner | Company, vault and item IDs | Owner or Editor removes a sample. |

## Vault agency workspace

| Method | Path | Middleware | Input | What it does |
| --- | --- | --- | --- | --- |
| GET | `/vault/activity` | signedIn, vaultOwner | Optional `before` cursor | Lists up to 50 metadata-only agency events in newest-first order. Returns `next_before` when more exist. |
| GET | `/vault/clients` | signedIn, vaultOwner | none | Lists the signed-in person's agency clients with their website details. |
| POST | `/vault/clients` | signedIn, vaultOwner | JSON `name`, optional `contact_name`, `contact_email` | Creates a client in the caller's private agency workspace. |
| POST | `/vault/clients/:id/websites` | signedIn, vaultOwner | Client ID, JSON `name`, `domain`, optional `live_url`, `admin_url`, `renewal_date`, `support_email` | Adds a website to a client the caller owns. Unknown or foreign IDs return 404. |
| GET | `/vault/websites/:id` | signedIn, vaultOwner | Website ID | Reads the owner's draft and its last published snapshot. |
| PUT | `/vault/websites/:id` | signedIn, vaultOwner | Website ID and JSON website fields plus `revision` | Replaces the draft fields. A stale revision returns 409. |
| POST | `/vault/websites/:id/publish` | signedIn, vaultOwner | Website ID and JSON `revision` | Publishes the specified draft revision as a frozen handoff snapshot. A stale revision returns 409. |
| GET | `/vault/websites/:id/invites` | signedIn, vaultOwner | Website ID | Lists invited contacts and delivery timestamps. |
| POST | `/vault/websites/:id/invites` | signedIn, vaultOwner | Website ID, JSON `email` | Invites or resends to an email address for an owned, published website. |
| DELETE | `/vault/websites/:id/invites/:invite` | signedIn, vaultOwner | Website and invitation IDs | Revokes the contact and their sessions. |
| POST | `/vault/portals/:id/code` | none | Website ID, JSON `email` | Sends a code only to an invited address. Returns a challenge even for an unrecognized address. |
| POST | `/vault/portals/:id/verify` | none | Website ID, JSON `challenge`, `code` | Spends the one-time code and issues a site-scoped session. |
| GET | `/vault/portals/:id` | none | Website ID, portal session bearer | Returns the current published snapshot and explicitly granted sample login labels after verifying the portal session. |
| DELETE | `/vault/portals/:id/session` | none | Website ID, portal session bearer | Ends the current portal session. |
| GET | `/vault/websites/:id/logins` | signedIn, vaultOwner | Website ID | Lists sample login labels and invited contacts with explicit grants. |
| POST | `/vault/websites/:id/logins` | signedIn, vaultOwner | Website ID, JSON `label` | Creates an agency-only sample login. Accepts no password. |
| POST | `/vault/websites/:id/logins/:login/shares` | signedIn, vaultOwner | Website and login IDs, JSON `invite_id` | Grants the named contact access to this sample login. |
| DELETE | `/vault/websites/:id/logins/:login/shares/:invite` | signedIn, vaultOwner | Website, login and invite IDs | Removes one contact's access to the sample login. |
| POST | `/vault/portals/:id/logins/:login/code` | none | Website and login IDs, portal session bearer, JSON `purpose` | Emails a fresh code for reveal or copy of a login explicitly granted to this contact. |
| POST | `/vault/portals/:id/logins/:login/confirm` | none | Website and login IDs, portal session bearer, JSON `purpose`, `challenge`, `code` | Spends a matching code and returns one fake password. |

## Projects and environments

Source: `projects.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/projects` | Auth | body `{org_id, name, description?, kind?}` | Creates a project with one default environment. The optional description defaults to empty. `kind: "local"` makes an encrypted-.env project: Envi stores only a sealed file-encryption key (no secret values), which the CLI fetches to encrypt/decrypt `.env` files locally. On a self-hosted instance with a users file, only the admin may. |
| GET | `/projects` | Auth | optional query `summary=counts` | With summary, returns only `{secrets: number, keys: number}` across the environments you can see, excluding deleted secrets. `keys` counts names that look like a key, token, password or database address (`isKeyName` in `services/keyNames.ts`); no value is opened. Otherwise, Projects you own or were invited to, each with its description and environment count. |
| PATCH | `/projects/:id` | Auth | path `id`, body `{name, description?}` | Update project details. |
| DELETE | `/projects/:id` | Auth | path `id` | Deletes a project and everything in it. Owner only. |
| POST | `/projects/:id/environments` | Auth | path `id`, body `{name, is_production}` | Adds an environment. |
| GET | `/projects/:id/environments` | Auth | path `id` | Lists the environments you can see in the project. |
| GET | `/projects/:id/keys` | Auth | path `id` | The secret names in each environment you can see, as `[{ID, Name, Keys}]`, never values: nothing is decrypted or logged as a read. The CLI uses it to warn about a name one environment has and another lacks. |
| GET | `/projects/:id/file-key` | Auth | path `id` | The project's file-encryption key (base64), for anyone who can view the project; audit-logged as `file_key.read`. The CLI uses it to encrypt/decrypt `.env` files locally. 404 when the project has no key yet. |
| POST | `/projects/:id/file-key` | Auth | path `id` | Creates the project's file-encryption key if it has none (manage permission), audit-logged as `file_key.create`, and returns it; repeat calls return the existing key. Every project is a normal project; the key is an optional feature, and legacy `kind: "local"` creation just makes one up front. |
| GET | `/projects/:id/live` | Auth | path `id`, header `Upgrade: websocket` | Opens a WebSocket held by the project's Durable Object. It sends `{"type":"changed"}` after any successful write to the project or its environments, and nothing else; send `ping` to get `pong`. 403 if you can't see the project, 426 without the upgrade header, 501 `live_unavailable` on a server without Durable Objects (self-hosted), where apps poll instead. |
| PATCH | `/environments/:id` | Auth | path `id`, body `{name, is_production}` | Renames an environment or flips its production flag. |
| DELETE | `/environments/:id` | Auth | path `id` | Deletes an environment and its secrets. |

## Secrets

Source: `secrets.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/environments/:id/secrets` | Auth | path `id` | Lists secret keys and values for the environment. |
| GET | `/environments/:id/secrets/snapshot` | Auth | path `id`, optional header `If-None-Match` | All values as `{KEY: value}` plus the current `revision`, with `ETag: "rev-<revision>"` and `Cache-Control: no-store`. A person who sends back the ETag of the current revision gets 304 with no body: no decryption and no audit event. This is what `envi run` and `envi pull` read, and what the desktop app checks in the background. |
| GET | `/environments/:id/secrets/client-snapshot` | Auth | path `id` | `{format, values, revision, envelope, key_version, user_id, previous_key?}`: ciphertext values as base64 plus the caller's DEK envelope, for clients that decrypt locally. Person-only: service tokens are refused. Scopes still on the server key answer 409 `dek_required`; so do callers with no envelope yet, and CLIs that can't open a post-quantum one (no `X-Envi-Crypto: 2`), while the server can still read for them. After cutover a missing envelope answers 403 `key_required`. `previous_key` holds the caller's current private key, wrapped by the X25519 key an older sign-in cached. Reads are audited like server-side reads. |
| PUT | `/environments/:id/secrets` | Auth | path `id`, body `{KEY: value, ...}` | Sets or updates the given keys. Others are left alone. |
| PUT | `/environments/:id/secrets/snapshot` | Auth | path `id`, body `{values, expected_revision, rotate_keys?}` | Optional array of eligible names included in values. Starts new 30-day schedules atomically and preserves active intervals. Writes every given key in one write; keys left out are kept. Returns 409 `stale_revision` if someone else wrote first. This is what `envi push` uses. |
| PUT | `/environments/:id/secrets/client-snapshot` | Auth | path `id`, body `{values: {KEY: base64box}, expected_revision}` | Stores client-sealed boxes without opening them; the client proves them by reading back. Write-keyed service tokens may use it like the server-side write; read-only tokens are refused. Sealed writes are audited with `local: true`. Scopes still on the server key answer 409 `dek_required`; a moved revision answers 409 `stale_revision`. |
| GET | `/environments/:id/key-recipients` | Auth | path `id` | Lists readers who have a key pair but no DEK envelope for the current version, with their public keys, so a member client can seal them one. Person-only. |
| POST | `/environments/:id/key-envelopes` | Auth | path `id`, body `{version, envelopes: [{user_id, sealed}]}` | Stores client-sealed DEK envelopes for readers; boxes for non-readers and boxes already stored are skipped and counted. Person-only. Boxes over 1300 bytes are refused, and X25519 boxes are skipped once post-quantum keys are on. A moved key answers 409 `stale_key`. Uploads are audited with stored and skipped counts. |
| DELETE | `/environments/:id/secrets/:key` | Auth | path `id`, `key` | Deletes one secret and moves the environment's revision forward. |
| POST | `/environments/:id/secrets/:key/rotate` | Auth | path `id`, `key` | Rejects ineligible variables. Replaces the value with a fresh random one through the normal write path (master and dek scopes alike), audited as `secret.rotate`. Returns `{revision}`. A write service token may use it; a read token is refused. |
| GET | `/environments/:id/rotations` | Auth | Environment ID, requires read access | List all active secret names and rotation schedules without values. |
| GET | `/environments/:id/secrets/:key/rotation` | Auth | path `id`, `key` | The secret's rotation schedule as `{enabled, interval_days, rotated_at}`. Off and every 30 days unless set. |
| PUT | `/environments/:id/secrets/:key/rotation` | Auth | path `id`, `key`, body `{enabled, interval_days}` | Enabling requires an eligible stored value. Turns per-secret rotation on or off with an interval of 1 to 3650 days (400 otherwise). A write service token may use it. |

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
| POST | `/projects/:id/invitations` | Auth | path `id`, body `{email, environment_id, permission, ttl_seconds, access_minutes?}` | Invites someone by email. The optional access timer starts on acceptance. Returns 402 if billing refuses the extra member. |
| POST | `/invitations/accept` | Auth | body `{token}` | Accepts an invitation and creates the access grant. Can also return 402. |
| GET | `/projects/:id/collaborators` | Auth | path `id` | Lists grants with their deadlines and active, disabled or expired status, plus pending invitations. |
| POST | `/projects/:id/collaborators` | Auth | path `id`, body `{user_id, permission, environment_id, access_minutes?}` | Self-hosted only. Grants or replaces scoped access, optionally with an immediate timer. 404 on an email-sign-in server. |
| PATCH | `/projects/:id/collaborators/:grantID` | Auth | path `id`, `grantID`, body `{enabled?, expires_in_minutes?}` | Workspace owner/admin only. `enabled` pauses or resumes all the person’s collaborator grants for this project. `expires_in_minutes` sets this grant’s deadline (1–525600 minutes from now, or null to clear it). Omitted fields stay unchanged. |
| DELETE | `/projects/:id/invitations/:invitationID` | Auth | path `id`, `invitationID` | Cancels a pending invitation. |
| DELETE | `/projects/:id/collaborators/:grantID` | Auth | path `id`, `grantID` | Removes someone's access. |

## Access requests

Someone with a project's envi.toml but no access asks for it; the project's managers approve or deny it.

Source: `sharing.ts`

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| POST | `/projects/:id/access-requests` | Auth | path `id`, body `{environment_id}` (optional) | Asks for access to the project. 201 and an email to its owners, admins and managers for a new request; 200 with the open one when asked again (no email). 404 for no such project, 409 `already_has_access`, 429 after 10 an hour or within a day of a denial. |
| GET | `/access-requests` | Auth | none | Open requests on every project the caller manages: `[{id, project_id, project_name, environment_id, environment_name, email, created_at}]`. |
| POST | `/access-requests/:requestID/approve` | Auth | path `requestID`, body `{permission, environment_id, access_minutes?}` | Approves the requested scope with an optional timer starting immediately. Needs permanent manage access or workspace admin. Emails the requester. Returns 402 if billing refuses the extra member. |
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
| GET | `/projects/:id/audit-events` | Auth | path `id` (project UUID) | Owners and admins can read the latest 100 audit events attributed to this project, including environment, secret and service token activity. |
| GET | `/orgs/:id/audit-events` | Auth | path `id` | Recent audit events for the org: who read or changed what, and when. |

## Billing

Source: `billing.ts`. All `/billing` routes act on the caller's personal org.

| Method | Path | Middleware | Input | What it does |
|---|---|---|---|---|
| GET | `/billing` | Owner | none | `{enabled, account, prices: {team}, next_invoice, invoices}`: whether billing is enabled, the caller's account, the Team price in the account currency (integer minor units), the earliest open/failed invoice, and recent invoices (newest first, ISO timestamps). |
| POST | `/billing/team` | Owner | none | Starts one card-free calendar month for an eligible new USD workspace, returning `{started: true}` with no URL. The first $4 invoice is due at trial expiry. Paid starts return a checkout URL when needed. Already on Team returns `{started: false}`. |
| POST | `/billing/invoices/:id/pay` | Owner | path `id` | Pays one of the caller's own invoices: charges the saved card when there is one (an explicit succeeded charge settles and renews Team), otherwise mints a hosted Paystack checkout. Returns `{charged, invoice}`, plus `url` when a checkout was minted. 404 for an unknown or another org's invoice; an already-paid invoice is a no-op. |
| POST | `/webhooks/paystack` | Signature | raw body | Paystack events. The signature is verified, the event is recorded once, and the delivery is acknowledged; duplicate events are ignored. A `charge.success` whose reference is `invoice-<id>` settles the matching invoice, renews Team, and stores the reusable card authorization for future months. |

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

## Workspace agents

| Method | Path | Middleware | Input | Purpose |
|---|---|---|---|---|
| GET | `/agents` | Auth | human session | List administered scopes, roles, agents, requests and recent events. Each environment includes its `project_id` and project name. Each org carries `agents_used` (non-revoked agents) and `agent_limit` (3 on the free plan, null when unlimited: Team, pay as you go with a saved card, or self-hosted). |
| POST | `/agents` | Auth | org, action (role, remove_role, create, rotate, suspend, resume, revoke, grant, ungrant, approve, deny), relevant IDs and settings | Owner/admin manages identities, grants and decisions. Only create and rotate return a credential. Create can attach distinct cloud projects with `projects: [{project, create_env, production, runtime}]`. Create, rotate and edit support `expires_in_minutes` (1–525600 or null to clear). New agents default to no expiry. Rotation and edits keep the deadline when omitted. Create and rotate still support legacy `days` values. Creating beyond the free plan's 3 non-revoked agents is refused with 402 `payment_required` (nothing stored); existing agents over the limit keep working, and revoking or deleting frees a slot. |
| POST | `/agent/:action` | none | Agent bearer verified by handler. Action is whoami (optional integer mcp_revision, returns MCP instructions, revision, latest_revision, update_available and access guidance), discover, activity, request, requests, use, read, create, update or delete. Send grant, value, reason or request as applicable. | Enforce current named grant and optional single-use approval. |
| GET | `/environments/:id/placeholders` | Auth | human with write permission | Pending names, description, how_to_get, optional flag, agent attribution and readiness without values. |
| POST | `/environments/:id/placeholders` | Auth | manager session, id, value or existing, runtime (boolean or "default" for the account preference on a new value) or dismiss | Fill an absent name, approve the current version for a session or dismiss. |
| GET | `/environments/:id/task-approvals` | Auth | human with write permission | Pending agent task approval cards (agent, command, secret names, changed files, egress destinations, reason), the approved-task allowlist, and recent egress receipts for the environment. |
| POST | `/environments/:id/task-approvals` | Auth | manager session, id, decision (once, always, deny or revoke) | Answer a task card: allow once, always allow that exact code fingerprint, deny that fingerprint, or revoke an allowlist entry. |
| GET | `/environments/:id/proxy` | Auth | human with write permission | Secret proxy state for the environment: whether it is configured, policies (with source manual/auto/approved), pending proxy cards, recent receipts (secret names only), agent connections, secret names and per-secret default-proxy state (provider host, opt-out). |
| POST | `/environments/:id/proxy` | Auth | manager session; either id + decision (once, always, deny or revoke) or a policy (connection, secret, host, methods, path_prefix, header_name, header_template, rate_per_minute, allow_production) | Answer a proxy card, create/revoke a proxy policy, or opt a secret out of the default proxy (decision opt_out, secret, opt_out; opting out deletes its policies). Known-provider API keys get an auto policy when a manager saves them; production auto policies ask first. Creating or always-allowing seals a copy of the secret to the proxy key; the agent never receives the value. |
| GET | `/environments/:id/minted` | Auth | human with write permission | Minted credentials state: whether configured, policies, pending mint cards, active mints with expiry, recent receipts (names and scopes only), agent connections. |
| POST | `/environments/:id/minted` | Auth | manager session; either id + decision (once, always, deny, revoke or revoke_mint) or a policy (connection, provider github/aws, name, config, scope, max_ttl_seconds, allow_production) | Answer a mint card, revoke a policy or active mint, or create a policy. Creating seals provider config to the server key by explicit opt-in; values never return in list payloads. |

Migration 049 must precede the API rollout. GET /agents returns active session metadata (id, agent_id, started_at, seen_at), environment project IDs, and scoped requests. POST /agents accepts `{org,agent,action:"end_session",session}` for workspace owners and administrators. Suspend terminates all sessions. Approve and deny take a request ID and an optional project ID which must match the requested scope. A capability approval acknowledges intent only. Deployment approval rechecks the mapping and queues sync with redeploy.

POST /agent/rotation uses the agent bearer and a named grant. Send grant and operation. Generate requires create on a missing key and accepts length 16–256 (default 32). Status, enable, disable and rotate require update. Enable requires interval_days 1–3650. Status returns eligibility and schedule metadata. Every mutation returns 202 for owner approval, then accepts identical arguments with request in the same session once. No secret value is returned.

POST /agent/:action uses the agent bearer. Revision 6 supplies a random UUID in X-Envi-Session. The first whoami registers it. Heartbeat and session_end accept empty objects and task_result takes environment, task and result (completed or failed). Session check-ins expire after 60 seconds. Legacy callers without a session header use key authentication only. Single-use decisions for session-aware clients are bound to that session.

* `workflows` takes environment and returns allowed policy metadata and an eligible Vercel target.
* `capability` takes environment, capability (task.run, http.proxy, github.token, aws.session or secret.use), resource and reason.
* `deploy` takes environment and reason. Both request actions return 202 with a pending request ID. Poll requests for the decision.

GET /environments/:id/{task-approvals,proxy,minted} adds agent_id to pending cards and receipts. The corresponding POST decisions recheck active access and project scope. Production task approvals only permit once or deny. Existing human authentication and environment management checks apply.

POST /agents also accepts `edit_agent` (agent, name), `delete_agent` (agent), and `edit_connection` (agent, connection, production, create_env, runtime). Permission edits retain the connection and clear runtime approvals that go out of scope. Deleting an agent removes its access and activity history. POST /agents also accepts connect (project, agent, production, create_env, runtime) and disconnect (agent, connection). POST /agent/:action supports connections, environment (connection, name, production), placeholders (environment, keys, session recipient), readiness and runtime (environment, recipient). Each placeholder key accepts name, description (purpose, up to 240 characters), how_to_get (plain-text setup steps, up to 480 characters) and optional (boolean, default false). Readiness lists the agent’s requests with purpose, setup guidance, missing required names, and task approval status. Filled requests include current version author ID, set time and rotation metadata where available. It excludes undeclared keys and secret values. Runtime also requires a task (name, argv, fingerprint of the command and working tree computed by the CLI wrapper, changed files, egress destinations as exact host:port pairs): secrets move only when that fingerprint is on the approved-task allowlist for the same secret set and egress destinations, was allowed once, or a person answers the pending card in Secrets (new task, changed code, new secret, new destination, and every production run ask; a denial is remembered). Runtime returns sealed values for the approved recipient plus the approved egress hosts. Egress_receipt (environment, task_name, host, port, outcome allowed/blocked) records a wrapper proxy call; names and destinations only, never values. Proxy (environment, secret, method, https url, headers, body) calls an upstream API with the secret attached server-side under a deny-by-default policy (host, methods, path prefix, rate limit, explicit production allowance); known-provider API keys are proxied by default unless opted out, and a request outside policy files an approval card in Secrets and returns 403 until a person answers. Proxy_routes (environment) lists host to secret-name routes for the transparent local proxy (names and hosts only). Only the upstream response returns to the agent. Private, loopback and metadata hosts, non-443 ports and redirects are refused. Mint (environment, provider github/aws, name, scope, ttl_seconds) returns a short-lived scoped credential (GitHub App installation token or AWS STS session) under a deny-by-default policy (exact scope, TTL cap up to 3600s, rate limit, explicit production allowance); scope outside policy or production files an approval card in Secrets and returns 403 until a person answers. The credential returns once to the requesting agent; cards and receipts carry names and scopes, never values.

### Vercel integration

| Method | Path | Middleware | Input | Behavior |
| --- | --- | --- | --- | --- |
| GET | `/integrations/vercel` | Auth | Human session | List owner/admin workspaces, team and project mappings, secret counts, conflict keys, sync state and the last five runs per environment. |
| POST | `/integrations/vercel` | Auth | Human session. JSON action `start` with org and team slug, `callback` with attempt, code and optional state and next URL, `connect` with attempt, `discover` with installation, `addProjects` with installation and projects (up to 25 IDs), `inventory` with mapping, `import` with mapping and keys (up to 25 names), `map` with mapping and environment, `configure` with mapping, enabled and redeploy, `retry` with mapping, `restore` with mapping and key, or `disconnect` with installation | Owners and admins can link a team, discover and import selected projects, review variable names and import missing keys, choose an unused same-project source of the same production class before first sync or import, configure or recheck sync, resolve a conflict using Envi’s version, or disconnect. Variable imports require environment management access. No values are returned. The team may be pinned by the server. |
