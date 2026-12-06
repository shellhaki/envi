# Envi for Mac

A menu bar panel and a window for Envi, built with Tauri 2. It is its own client of the Envi API, like the
CLI and the web dashboard.

- **Menu bar:** find a secret in the chosen project and environment and copy it (the clipboard clears after
  30 seconds), switch project or environment, and approve a waiting `envi auth` with its code.
- **Window:** projects, environments, the secrets table (reveal, copy, edit, add several, delete, drop a
  `.env` file in), and recent activity.

## How it works

- Every API call happens in Rust (`src-tauri/src/api.rs`). The interface calls Tauri commands and never sees
  a token.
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
