  <p align="center">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="web/public/envi-logo-with-text-dark-mode.png">
      <img src="web/public/envi-logo-with-text-light-mode.png" alt="Envi" width="280">
    </picture>
  </p>

  <p align="center"><strong>Environment secrets, encrypted, scoped, and audited — as a hosted product, or run entirely on your own infrastructure.</strong></p>

  <p align="center">
    <img alt="License" src="https://img.shields.io/badge/license-MIT-0c111d">
    <img alt="TypeScript" src="https://img.shields.io/badge/typescript-bun-3178C6?logo=typescript&logoColor=white">
    <img alt="Go" src="https://img.shields.io/badge/cli-go-00ADD8?logo=go&logoColor=white">
    <img alt="Next.js" src="https://img.shields.io/badge/next.js-16-000000?logo=next.js&logoColor=white">
    <img alt="Postgres" src="https://img.shields.io/badge/postgres-18-4169E1?logo=postgresql&logoColor=white">
    <img alt="Cloudflare Workers" src="https://img.shields.io/badge/cloudflare-workers-F38020?logo=cloudflare&logoColor=white">
  </p>

  ---

  <img src="web/public/envi-icon.png" width="20" align="left">

  **Envi** is an environment-secret manager: encrypted `.env` values, scoped access, an audit trail, and a CLI that gets a secret from your database into a running process without anyone typing it into Slack. Envi is built and run as a product — this repository is also the entire self-hostable stack, for teams who'd rather keep everything on infrastructure they control.

  Full documentation: **[docs.envisecrets.com](https://docs.envisecrets.com)**

## Products

- **[Envi Cloud](https://cloud.envisecrets.com)** — encrypted secrets for developers: projects, environments, a CLI and API, scoped access and an audit trail. Team billing runs on Paystack.
- **[Envi Vault](https://vault.envisecrets.com)** — Personal, Business and Agency workspaces for logins, clients and websites, with a client portal for handing work over. Free for individuals, sponsored by the paid products.
- **Local encrypted .env files** — a CLI workflow for teams who want secret values in their repo, encrypted: Envi stores only the file key, and the `.env` itself becomes safe to commit (see below).

## Envi Agents

Create an identity in **Dashboard → Agents** and save its one-time key in your MCP client’s secret store as `ENVI_AGENT_KEY`. Create a role and assign it to an environment and exact secret name. Launch `envi mcp` over stdio. Self-hosted clients also need `ENVI_API_URL`.

Use checks a configured service without returning the token. Read allows the client to retain the raw credential. Assign it only when needed. See the [setup guide](web/app/docs/agents/page.mdx) and [agent skill](skills/envi-agents/SKILL.md).

## Install the CLI

```bash
curl -fsSL https://install.envisecrets.com | sh
```

```powershell
irm https://install.envisecrets.com/install.ps1 | iex
```

The script detects your OS and CPU architecture, verifies a SHA-256 checksum before installing, and works on macOS, Linux, Termux, and Windows.

## What it does

- **Encrypted at rest** — every secret is sealed with AES-256-GCM before it touches Postgres. Nothing is ever stored in plaintext, including in the version history kept for every change.
- **Scoped access** — grant a collaborator `read`, `write`, or `manage` on a project or a single environment. Production doesn't get touched by accident.
- **Passwordless auth on Envi Cloud** — sign in with a one-time email code or approve a device from your browser. No password to leak; self-hosted instances use admin-managed accounts instead.
- **Service tokens** — long-lived, scoped credentials for CI/CD pipelines and deploy scripts, independent of any human's session.
- **Multiple environments** — dev, staging, prod as separate sets of secrets in one project. `envi origin switch prod` repoints your working directory; `envi push .env origin prod` writes to one you aren't on.
- **No `.env` on disk** — `envi run -- npm start` injects secrets into the process that needs them and exits with that process's own status. `envi mod` edits them in a terminal editor, and `envi push --clean` removes the file once it is up. Nothing plaintext has to stay on your filesystem.
- **Commit-safe `.env` files (local projects)** — a project created with `envi project create <name> --local` stores only its encryption key in Envi, never the values. `envi encrypt` encrypts your `.env` **in place**, so the file itself is safe to commit; `envi decrypt` turns it back into plaintext on your machine; and `envi hooks install` adds a git pre-commit guard that checks staged files for Envi’s encrypted format and offers to encrypt matching working copies. Reinstall after upgrading or call `envi hooks check` from your existing hook. `envi run --file .env -- <command>` injects the values without decrypting anything to disk.
- **Runs in a container** — `ENTRYPOINT ["envi", "run", "--"]` and one `ENVI_TOKEN` variable. No `.env` in the image, no environment id baked into a layer, same image in every environment.
- **Key-value store** — a project-wide store your application reads and writes at runtime over HTTP, encrypted like everything else. Separate from your secrets: if your code writes it, it goes here; if you deploy it, it's a secret.
- **Full audit trail** — every write and delete is logged against the org, the actor, and the exact secret touched. Reads are logged once per environment with the number of secrets they covered, so a command you run all day stays readable in the feed.
- **Email invitations** — invite a teammate by address; they click through, sign in (or sign up on the spot if they're new), and land with access already waiting.
- **Copy a whole environment out** — platforms that build and run your code themselves, like Vercel or Netlify, have no process for `envi run` to wrap. **Copy all** on the dashboard puts every secret on your clipboard as `.env` text, which their environment-variable screens parse in one paste. `envi copy` does the same from the terminal, and `envi copy --single` picks out one value.
- **CLI and dashboard, one API** — `envi pull`/`push`/`diff` your `.env` files from the terminal, or manage everything visually. Same backend, same permissions, your choice of interface.

## Self-host it

On a Linux server, run this and choose **2) An Envi instance**:

```bash
curl -fsSL https://install.envisecrets.com | sh
```

It asks for an admin email and password, an optional domain (HTTPS through Caddy and Let's Encrypt), and whether to run on Docker or pm2. Then it starts Postgres, Redis, the API and the dashboard, and prints where each one is. Everything on an instance is free and needs no email provider: the admin adds people from the dashboard and gives them their passwords.

Point the CLI at it with `envi set-url https://api.your-domain && envi auth`. The [self-hosting docs](https://docs.envisecrets.com/self-hosting) cover users and passwords, backups and updates.

## How it fits together

```mermaid
flowchart LR
    CLI["envi CLI"] -->|bearer token| API["API\nCloudflare Worker"]
    Web["Next.js dashboard + Vault"] -->|session cookie| API
    API --> PG[("Neon Postgres\nencrypted secrets\n+ key-value store")]
    API --> Redis[("Upstash Redis\nOTP codes")]
    API --> Mail["Resend\nemail delivery"]
```

The CLI and the dashboard are two clients of the same API — neither one is a special case. Secrets are encrypted before they reach Postgres and decrypted only in memory, on demand, for a request that has already passed the access-grant check.

See [Contributing](CONTRIBUTING.md), [Security reporting](SECURITY.md) and the [Code of conduct](CODE_OF_CONDUCT.md).

## Repository layout

| Path | What it is |
|---|---|
| `server/` | The API server in TypeScript (Hono): Cloudflare Workers in production, Bun for local runs. Every route is in `src/app.ts` |
| `install/` | The install scripts (CLI and instance) and the Worker that serves them on install.envisecrets.com |
| `selfhost/` | What an instance runs from: the Compose file, the pm2 config and the `envi-instance` command |
| `cli/` | The CLI in Go (`cmd/envi`, `internal/cli`), released for macOS, Linux, Termux, and Windows |
| `web/` | The Next.js app on Cloudflare Workers: the marketing site on envisecrets.com, the Envi Cloud dashboard on cloud.envisecrets.com, **Envi Vault on vault.envisecrets.com**, and the docs (`app/docs`) on docs.envisecrets.com |
| `migrations/` | `schema.sql` for a fresh database, numbered files to catch one up |
| `docs/` | `ENDPOINTS.md` (every route) and `excalidraw.json` (system diagram, data model), rebuilt with `make diagram` |

## Security, briefly

- Secret values: AES-256-GCM, one key, sealed before every write.
- Tokens: access, refresh, service, and invitation tokens are all stored as hashes — the plaintext exists only once, at issuance, in the response the caller already has.
- Sessions: HMAC-signed, HTTP-only cookies on the web (`SameSite=Lax`, so returning from a hosted checkout works); rotating refresh tokens everywhere.
- Rate limits: OTP requests and attempts are capped; invitations are capped per sender, so a compromised account can't be used to burn a sending domain's reputation.

## The CLI

| Command | What it does |
|---|---|
| `envi auth` | Sign in — browser device flow by default, `--email` for a one-time code |
| `envi init` | Link the current directory to a project and environment |
| `envi pull` | Write the environment's secrets to `.env` |
| `envi push` | Send local `.env` changes up, with conflict detection |
| `envi push <file> [origin <name>]` | Push a named file, optionally to another environment |
| `envi push --clean` | Push, then delete the file |
| `envi diff` | Show what's changed between local and remote before you push |
| `envi get KEY` | Print one secret's value (`$(envi get DATABASE_URL)` in scripts) |
| `envi set KEY=value` | Add or update secrets; `envi set KEY` asks for the value so it stays out of shell history |
| `envi delete KEY` | Delete secrets, after asking |
| `envi run -- <command>` | Run a command with the secrets injected, without writing a `.env` |
| `envi run --file .env -- <command>` | Run a command with an encrypted local `.env` file's values injected, decrypted in memory only |
| `envi encrypt` | Encrypt a local project's `.env` in place, so the file itself is safe to commit |
| `envi decrypt` | Decrypt an encrypted `.env` back to plaintext on your machine |
| `envi hooks install` | Git pre-commit guard: stop plaintext `.env` commits, offer to encrypt in place (`hooks uninstall` removes it) |
| `envi workers push` | Send the origin's secrets to a Cloudflare Worker through your own wrangler (also `status`, `delete`, `dev`, `deploy`) |
| `envi vercel push --env preview` | Send the origin's secrets to your linked Vercel project using your Vercel CLI login |
| `envi mod` | Edit this origin's secrets in a terminal editor, nothing written to disk |
| `envi clean` | Delete the local `.env` once the server already has it |
| `envi copy` | Copy the whole origin to the clipboard as `.env` text |
| `envi copy <key>` | Copy one secret's value |
| `envi copy --single` | Pick a secret from a list and copy it |
| `envi project create <name>` | Create a project |
| `envi project create <name> --local` | Create a local project: Envi stores only the encryption key; values stay in your encrypted `.env` |
| `envi key create --name <name>` | Create a personal API key |
| `envi auth --key <key>` | Sign in with an API key instead of the browser |
| `envi origin list` | List the project's environments, marking the current one |
| `envi origin switch <name>` | Point this directory at another environment and pull it |
| `envi origin create <name>` | Create an environment under the current project |
| `envi share <email>` | Invite a collaborator with scoped access |
| `envi invite accept <token>` | Accept an invitation |
| `envi token create --name <name>` | Mint a scoped service token for CI/CD |
| `envi activity` | Recent reads and writes across your org |
| `envi logout` | Revoke the current session |
| `envi update` | Check for or install a new version |
| `envi uninstall` | Remove envi from this machine |

Full reference, including flags and exit codes: [docs.envisecrets.com/cli](https://docs.envisecrets.com/cli).

## Development

Install Go, Bun, Node.js, Python 3, PostgreSQL (including its server tools) and Redis on your PATH.
Run `bun install` in both `server/` and `web/` once. Then run `make dev` from the repository root.

Open [the local dashboard](http://localhost:3000/dashboard) and sign in as `dev@example.test`.
The initial password is `DEV_PASSWORD` in the generated, git-ignored `.envi/dev/.dev.vars`.
Use `envii auth` in a second terminal. The binary lives in `~/.local/bin`, uses its own session
directory and always connects to the local API. Run `make dev-cli` again after editing Go code.

The dashboard and API reload on save. Ctrl+C stops the stack. PostgreSQL on port 55432 keeps
its data under `.envi/dev/`. New databases use `migrations/schema.sql` and later starts apply
new numbered migrations. Redis on port 56379 is temporary. Keep the generated keys with the
database. To enable agent endpoints, add `ENVI_AGENT_ENDPOINTS` to the dev vars file and restart.
The local self-hosted profile uses password login with billing and external email off.
It does not need the root `.env`, Worker credentials or a running database service.

```bash
make dev          # hot reload, local data and the envii CLI
make dev-cli      # rebuild ~/.local/bin/envii only
make dev-api      # API on :8080 with isolated PostgreSQL and Redis
make dev-web      # site on localhost:3000, docs on docs.localhost:3000
make test         # every test; the API's run on a throwaway local database
make cli          # build the CLI
make deploy       # every Worker (API, install, web)
make db-migrate   # apply migrations/*.sql to DATABASE_URL
make diagram      # rebuild docs/excalidraw.json after route/schema changes

# CLI releases (tag vX.Y.Z, then the Release workflow builds binaries):
make release-patch   # e.g. v1.11.1 -> v1.11.2
make release-minor   # e.g. v1.11.1 -> v1.12.0
make release-major   # e.g. v1.11.1 -> v2.0.0
```

`make help` lists every target.

## License

MIT — see [LICENSE](LICENSE).

### Push variables with the Vercel CLI

With Vercel CLI 65.7 or newer, run `vercel login` if you need to sign in, then `vercel link` in your project. If the folder is already linked to both Envi and Vercel, you can push directly.

```sh
envi vercel push --origin development --env preview --dry-run
envi vercel push --origin development --env preview
```

Choose `development`, `preview`, or `production` as the destination. Omit `--origin` to use the linked Envi origin. Filter with `--only API_KEY,DATABASE_URL` or `--except 'NEXT_PUBLIC_*'`. Values are stored as Vercel Secret variables by default. Use `--type config --only 'NEXT_PUBLIC_*'` for values intended to be readable.

Use `--force` to replace existing variables. Production transfers ask for confirmation. The command sends one variable at a time and reports how many succeeded if Vercel rejects a write. The dashboard integration below handles automatic sync and redeploys.

### Test the dashboard Vercel integration locally

Configure Envi’s Connectable Account integration with project read access and integration-owned variable read/write access. Add deployment read/write access if you want auto-redeploy. Set the registered Redirect URL and the matching Envi settings.

| Local setting in `.envi/dev/.dev.vars` | Value |
| --- | --- |
| `VERCEL_INTEGRATION_SLUG` | The integration slug |
| `VERCEL_CLIENT_ID` and `VERCEL_CLIENT_SECRET` | Integration credentials from Vercel |
| `VERCEL_DASHBOARD_TEAM` | Optional Vercel team slug for installing from an internal team dashboard |
| `VERCEL_REDIRECT_URL` | Optional registered redirect. Defaults to `http://localhost:3000/vercel/callback`. To reuse `http://localhost:8765/vercel/callback`, set it here and the dev launcher will start a loopback bridge. |
| `ENVI_VERCEL_SYNC_KEY` | A dedicated 32-byte key in hex. The dev launcher generates one when needed. Keep it stable or reauthorize enabled environments after changing it. |

Start `make dev`, open **Integrations**, and connect Vercel. Select **Specific Projects** in Vercel. Envi imports those projects with Development, Preview, and Production environments. Open an environment to enter values and turn on sync in the integration card. Envi syncs variables it creates and can redeploy an existing compatible deployment. Development only syncs variables. Production sync and redeploy require separate enablement. Existing Vercel variables and custom environments are outside this version.

For deployment, set the credentials and dedicated sync key as API worker secrets, register the deployed dashboard’s `/vercel/callback` URL, and apply migration `041` before enabling the Vercel configuration.

### Dashboard release notes

Email sign-in opens a six-digit dialog. Paste the code or enter it one digit at a time.
If two-step verification is enabled, enter the current authenticator code in the next
dialog or choose **Use a recovery key**. Escape cancels verification.

See [the deployment guide](docs/release-042.md) for Vercel setup and the access expiry migrations.

<!-- auto-merge test -->
