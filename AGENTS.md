# Envi: start here

Read these before changing anything:
* docs/GUIDELINES.md: how the repo fits together, how to run and test it, and the habits for code, commits and safety.
* .agent/: how to think, write code, avoid past mistakes and hand work over. Start with .agent/README.md.
* docs/DESIGN.md: colours, type, components, motion and writing for the website, dashboard and docs. Read it before any UI work, and update it when you change a design token or a shared component.

# rules for makig changes to the api:
* the API server is the TypeScript app in server/ (Hono). src/app.ts holds every route; src/worker.ts runs it on Cloudflare Workers (production), src/server.ts on Bun (local). install/ holds the install scripts and the Worker that serves them, a separate project with no secrets. web/ is the Next.js site, docs and Envi Cloud dashboard, deployed as the envi-web Worker with OpenNext (`make deploy-web`). The only Go left is the CLI, in cli/ (cmd/envi, internal/cli). desktop/ is the Mac app (Tauri: Rust in src-tauri/, React in src/), another client of the same API; run `make test-desktop` before committing changes there.
* if you make a new endpoint, or any new endpoints added, report back to me what they do and the endpoint (method & param/body & middleware if possible)
* when an endpoint is added, removed or changed, update docs/ENDPOINTS.md (method, path, middleware, input, what it does) and run `make diagram` to rebuild docs/excalidraw.json. `bun test` in server/ fails until both match src/app.ts.
* when the schema changes, add the numbered migration, update migrations/schema.sql to match, and run `make diagram` to redraw the data model. `bun test` fails if a table is missing from docs/excalidraw.json. Tests build a throwaway local database from schema.sql, never a real one.
* when a service is added under server/src/services, start the file with a one-line `//` comment; its first sentence is what the diagram shows. The same goes for a CLI package (`// Package x ...`). Run `make diagram`.
* when the deployment changes (a new service, domain, port or outside provider), update the architecture section of scripts/diagram.py and run `make diagram`.
* before committing server changes, run `bun test` and `bun run typecheck` in server/.
* self-hosted instances are installed by install/instance.sh and run from selfhost/ (compose.yml, ecosystem.config.cjs, envi-instance). When either changes, keep web/app/docs/self-hosting in step, and shellcheck both scripts.
* when a change is something users would notice (a feature, a fix, a new command, a removed thing), add an entry at the top of web/lib/changelog.ts with today's date. It is published at envisecrets.com/changelog.
