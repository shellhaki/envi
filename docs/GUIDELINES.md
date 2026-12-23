# Working on Envi

How to make changes in this repository. `AGENTS.md` at the root has the rules that must hold before a change
is done; this file explains how the pieces fit and the habits that keep the code easy to read. For anything
visual, read `docs/DESIGN.md` first.

## The pieces

| Folder | What it is | Language |
|---|---|---|
| `server/` | The API. Every route is in `src/app.ts`; `src/worker.ts` runs it on Cloudflare Workers (production), `src/server.ts` on Bun (local and self-hosted) | TypeScript, Hono |
| `web/` | The website, the Envi Cloud dashboard and the docs, deployed as the `envi-web` Worker with OpenNext | TypeScript, Next.js 16 |
| `cli/` | The `envi` command (`cmd/envi`, `internal/cli`) | Go |
| `desktop/` | The Mac app: a menu bar panel and a window, its own client of the API (`src-tauri/` native side, `src/` interface). | Rust, TypeScript, Tauri 2 |
| `install/` | Install scripts and the Worker that serves them; separate project, no secrets | Shell, TypeScript |
| `selfhost/` | What a self-hosted instance runs (`compose.yml`, `ecosystem.config.cjs`, `envi-instance`) | Shell, YAML |
| `migrations/` | Numbered SQL migrations and `schema.sql`, the full current schema | SQL |
| `docs/` | `ENDPOINTS.md`, the diagram (`excalidraw.json`), this file and `DESIGN.md` | Markdown |

The API is the same for the CLI and the dashboard. The dashboard never talks to the database; it calls the
API through `web/lib/server-api.ts` (server side) and its own `/api` routes. The desktop app calls the API
from Rust and shares the CLI's sign-in (`session.db` in the CLI's config folder).

## Two modes

- **Hosted** (`ENVI_MODE=hosted`, Envi Cloud): people sign in at Envi Auth (`server/src/services/enviAuth.ts`), or with an email code when its settings are missing; billing is on when a Paystack
  key is set. GitHub and Google sign-in are placeholders for now.
- **Self-hosted** (the default): with `ENVI_USERS_FILE` set, people sign in with a password from that file
  and the admin manages them on the Users page. No email provider is needed.

The web app asks `GET /instance` which mode it is in (`sign_in: "email" | "password"`) and shows the matching
sign-in page, sidebar and settings. When you change one mode's flow, check the other still works.

## Running it

```sh
make dev          # hot reload, local data and the envii CLI
make dev-cli      # rebuild ~/.local/bin/envii only
make dev-api      # API on :8080 with isolated PostgreSQL and Redis
make dev-web      # site on localhost:3000, docs on docs.localhost:3000
make test         # every test; the API's run on a throwaway local database
make help         # every target
```

- Point local runs at a local Postgres and Redis. Never point a dev or test run at the production database.
- Next.js 16 allows one `next dev` per project folder. To run a second copy (a demo, a mock), copy `web/`
  with `cp -Rc` (an APFS clone, so `node_modules` comes along); a symlinked `node_modules` does not work
  with Turbopack.
- `web/AGENTS.md` warns that Next.js 16 differs from older versions. Read the guide in
  `node_modules/next/dist/docs/` before using a Next API you have not used in this repo.

## Writing code

- Plain, readable code for an open-source project. Few abstractions: a function that is used once and reads
  fine inline stays inline. No frameworks on top of the framework.
- Comments are one line, and only where the code is not obvious: why something is done, not what.
- A new file under `server/src/services` starts with a one-line `//` comment; its first sentence is what the
  diagram shows. A new Go package starts with `// Package x ...`.
- Follow the patterns next to your change rather than inventing new ones. Match naming, error handling and
  file layout of the surrounding code.
- Keep changes small and focused. Do not reformat or "clean up" code you are not otherwise changing.

## Tests

- `server/`: `bun test` and `bun run typecheck` before committing. The tests also check that
  `docs/ENDPOINTS.md` and `docs/excalidraw.json` match `src/app.ts` and the schema.
- `web/`: `bun test` for component tests next to the component (`*.test.tsx`), `npx tsc --noEmit` for types,
  `bun run lint`.
- `cli/`: `go test ./...`.
- `desktop/`: `make test-desktop` (`bun test src`, `tsc`, `cargo test`).
- Write the test for the behaviour you changed, with expected values worked out by hand. When you change a
  component's markup, update its test in the same change.

## Database changes

- Add the next numbered file in `migrations/`, update `migrations/schema.sql` to match, run `make diagram`.
- Migrations must be safe to run twice. Backfills belong in the same run that adds the column.
- There is no migration runner in production. Put the exact SQL in your hand-over so the maintainer can run
  it in Neon before deploying the API.

## Endpoints

When a route is added, removed or changed: update `docs/ENDPOINTS.md` (method, path, middleware, input, what
it does), run `make diagram`, and say in your hand-over what the endpoint does with its method, input and
middleware.

## User-facing changes

- Anything a user would notice gets an entry at the top of `web/lib/changelog.ts` with today's date. It is
  published at envisecrets.com/changelog. `CHANGELOG.md` at the root is generated from it.
- Self-hosting changes (`install/instance.sh`, `selfhost/`) also update `web/app/docs/self-hosting`, and both
  scripts pass `shellcheck`.

## Secrets and safety

- Never print, log or commit a secret value, an API key or a `.env` file. Mask values in output.
- Never run anything against production (database, Workers, payments) without the maintainer asking for it.
- Production deploys are `make deploy-api` and `make deploy-web`, in that order, after any migration has run.
- `make deploy-web` deploys twice, so pages keep working while Cloudflare swaps versions: first the live version with
  the new files added, then the new version (`web/scripts/deploy.ts`). It keeps the last deployed build in
  `web/.open-next-live`. From a computer without that build, it warns and deploys once.

## Commits

- Commit or push only when asked. Branch first if you are on `main` and the change is large.
- Commit messages describe the change in plain words. Do not add `Co-Authored-By` lines or any AI
  attribution.
- No emoji in commits, docs or the product.
