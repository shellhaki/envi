# Envi for Mac

A menu bar panel and a window for Envi, built with Tauri 2. It is its own client of the Envi API, like the
CLI and the web dashboard.

- **Menu bar:** Option-Command-E from any app opens a panel. Type to find a secret, press Return to copy it
  (the clipboard clears after 30 seconds) and the panel closes. Switch project or environment, and approve a
  waiting `envi auth` with its code.
- **Window:** everything the web dashboard does. Overview, secrets (keyboard table, inline edit, undo on
  delete, `.env` drag-in), Compare (names missing or different across environments), sharing, service
  tokens, activity, settings (API keys, password, approve a CLI), billing, users on self-hosted instances,
  and the operator admin pages.
- **Keyboard first:** Command-K opens a command menu for pages, projects, environments, actions and secrets.
  The macOS menu bar lists every action with its shortcut (Command-1 to 6 for pages, Command-N for a new
  secret, Command-O to import, Shift-Command-C to copy the environment as `.env`).

## How it works

- Every API call happens in Rust (`src-tauri/src/api.rs`). The interface sends method, path and body to one
  `request` command and never sees a token. `allowed()` in `lib.rs` refuses odd paths and the token routes.
- The app signs in with the CLI's device flow and keeps the session in the CLI's store
  (`session.db` in `~/Library/Application Support/envi`, or `ENVI_CONFIG_DIR`). One sign-in covers both.
- The API address is chosen as the CLI chooses it: `ENVI_API_URL`, then the `api_url` file next to the
  session, then `https://api.envisecrets.com`. `ENVI_TOKEN` overrides the session.
- Secret values stay in memory. Only the chosen project and environment ids are remembered.

## Run and test

```sh
bun install
make dev-desktop                                   # from the repo root
ENVI_API_URL=http://127.0.0.1:8090 bun tauri dev   # against a local API
make test-desktop                                  # bun test, tsc, cargo test
```

`PLAN.md` has the milestones; signing, the `.dmg` and auto-update are still to do.
