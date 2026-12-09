# Writing code in Envi

The project is open source and its maintainer is strongest in TypeScript. Code is written so a newcomer reads
it easily.

## Everywhere

- Plain and direct. Few abstractions. A helper used once that reads fine inline stays inline.
- Comments: one line, only where the code isn't obvious, saying why. No essays, no history.
- Names say what a thing is: `missingFor`, `askForAccess`, `listKeyNames`. No `data`, `info`, `handle`,
  `utils`. Full words, not `cfg`, `req`, `res`, `fn` (in new code).
- Match the file you are in. If the file uses `fail(c, 404, ...)`, so do you.
- Every user-facing error ends with the fix: what went wrong, then `Run: envi ...` or the exact next step.
  "no environment named staging; this project has none yet. Create it: envi env create staging".
- Never print a secret value. Mask values in output, logs and test failure messages.

## Go (cli/)

- Errors are values: return `fmt.Errorf("...: %w", err)` when the caller may test for it, plain messages
  otherwise. Typed errors for things callers branch on (`signInNeeded`, `projectctx.ErrNotInitialized`).
- Functions that need I/O take it as parameters (`in io.Reader`, `out io.Writer`, an `edit func(path) error`)
  so tests can pass fakes. `Mod(ctx, c, in, out, dir, env, edit, ready)` is the model.
- Tests use `httptest.NewServer` with a small fake of the API (`originServer` in `origin_test.go`). Extend
  that fake rather than writing a new one.
- Files holding secrets: temporary dir from `os.MkdirTemp`, files `0600`, removed with `defer`.
- `gofmt` every file you touch. `go vet ./...` and `go test ./...` before you're done.
- Flags: check the command doesn't already define the name. `envi workers` owns `--env` for Wrangler, so its
  Envi environment flag is `--from`. Redefining a flag panics at startup.

## TypeScript server (server/)

- Every route is in `src/app.ts`. A route handler in `src/routes/*.ts` reads input, calls a service, maps
  errors to status codes. The logic and SQL live in `src/services/*.ts`.
- Services throw typed errors (`Forbidden`, `NotFound`, `Conflict`, `Invalid`, `RateLimited` from
  `src/errors.ts`); routes map them. Don't return error objects from services.
- Permission checks happen in the service, inside the same transaction as the write when a race matters
  (`FOR UPDATE`, then check, then write).
- Validate ids before they reach SQL (a UUID regex), so a bad id is a 404, not a Postgres error.
- Rate limit anything that sends email or that one user can repeat to bother another.
- Emails: escape every user-typed value in HTML (`escapeHtml`), keep subjects to one line.
- New service file: first line is a one-sentence `//` comment (the diagram shows it).
- Tests in `server/test/*.test.ts` use `testDeps()`, `newUser()`, `newProject()` and `call()` from
  `helpers.ts`. Test through the HTTP routes, as a client would.

## Web (web/)

- Next.js 16. Read the bundled docs before using an API you haven't used here.
- Client state: no `setState` inside `useEffect` for derived values (ESLint flags it); use
  `useSyncExternalStore` for browser facts (platform, media queries) or compute during render.
- Use the shared components (`components/select.tsx`, buttons, `Toast`) and the CSS in
  `app/(app)/globals.css`. Read `docs/DESIGN.md` before any UI work.
- Grids that hold long text use `minmax(0, 1fr)`, or phones overflow.

## Desktop (desktop/)

- Rust side (`src-tauri/src`) holds the session and passes API calls through an allowlist (`allowed()` in
  `lib.rs`). New API routes usually need no Rust change; check `allowed()`.
- React side calls the API through `src/lib/envi.ts`. Pages in `src/pages/`.
- `make test-desktop` before you're done.

## Shell (install/, selfhost/)

- POSIX `sh` for `install.sh` and `desktop.sh` (they run with `| sh`), bash for `instance.sh` and
  `envi-instance`. `set -eu` (or `-euo pipefail` in bash).
- `fail()` helper that prints `envi: <problem>` and exits.
- Run `shellcheck` on scripts you change. If it isn't installed, at least `sh -n` / `bash -n`, and say
  shellcheck wasn't run.
- An environment variable read from the caller (`ENVI_API_URL`) must be unset before calling a binary that
  also reads it, if the binary should save it rather than use it.

## SQL (migrations/)

- Next numbered file, plus the same change in `schema.sql`, plus `make diagram`.
- Safe to run twice: `IF NOT EXISTS`, guarded backfills. Self-hosted instances re-run every migration on
  each update.
- Comment at the top: what it's for, and whether it's safe while the API is live.
