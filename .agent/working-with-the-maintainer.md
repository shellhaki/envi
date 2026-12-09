# Working with the maintainer

## Permissions

- **Commit and push only when asked.** "commit and continue" means commit what's done, then keep going.
- **Deploys, releases, production database, emails, payments: only when asked, every time.** An earlier
  yes doesn't carry over to the next deploy.
- **Never run dev or tests against the production database.** Tests build a throwaway local database from
  `migrations/schema.sql`.
- **Never print secrets**: values, `.env` contents, signing keys (`~/.tauri/envi-desktop.key*`), tokens.
  To show which database a URL points at, print the host only.
- **Never use the maintainer's real CLI session** for testing; use a scratch `ENVI_CONFIG_DIR`.
- **No AI attribution** in commits or PRs: no `Co-Authored-By`, no "Generated with" lines. The project
  reads as professionally authored.

## Hand-overs

At the end of a piece of work, report:
- what changed, in a few lines;
- test results (counts) and what was not verified;
- **every new or changed endpoint**: method, path, middleware, input, what it does;
- **every schema change**: the SQL as a runnable block, whether it's safe while the API is live, and
  that it runs before the API deploy;
- what has to happen to ship it, in order (migration, `make deploy-api`, `make deploy-install`,
  `make deploy-web`, CLI tag `vX.Y.Z`, desktop tag `desktop-vX.Y.Z` after bumping the version in
  `tauri.conf.json`, `package.json` and `Cargo.toml`).

When the maintainer asks for commands to run, give one block per step, no comment lines, each step safe to
stop after. Tag explicit commits.

## Communication

- The maintainer writes short messages with typos. Answer in short, direct sentences. Lead with the answer.
- Recommend one option. Don't list every alternative.
- If something went wrong, say what and how to fix it, plainly. Don't hide a failed step in a long summary.
- Files (docs, comments, commit messages, changelog) are written in plain, complete English for other people.

## The product's voice

- Plain words, one idea per sentence, active voice. Errors end with the fix.
- Competitors (Infisical, Doppler, 1Password, Bitwarden) are good tools; compare fairly, never run them down.
- No emoji in commits, docs or the product.
