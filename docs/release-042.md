# Dashboard and Vercel rollout

For an existing production database at migration 040, use a direct Neon connection
to the production branch. Confirm the branch in Neon first. The repository .env
may point to development. Run from the repository root in zsh.

```zsh
read -rs 'PROD_DB?Production Neon URI: '; echo
psql "$PROD_DB" -X -v ON_ERROR_STOP=1 --single-transaction \
  -c 'SELECT auto_approve_agent_tasks FROM users LIMIT 0' \
  -f migrations/041_vercel_integrations.sql -f migrations/042_access_lifetimes.sql
unset PROD_DB
```

Stop if psql reports an error. The API reads active_access_grants immediately.
For an older database, apply intervening numbered migrations first.

Register https://cloud.envisecrets.com/vercel/callback in Vercel. Use the slug
`envi-secrets` and production integration credentials. Generate a dedicated sync key
once with `openssl rand -hex 32` and save it in your password manager. Reuse the
original if restoring an existing integration. The uploader prompts only for missing
names and reads no dev files. Leave VERCEL_DASHBOARD_TEAM unset for public installs.
VERCEL_REDIRECT_URL defaults to the callback above.

```sh
python3 scripts/release/vercel-secrets.py && make deploy-api && make deploy-web
```

Verify email and authenticator sign-in, Overview counts, agent permissions, and a
single disposable Preview project before enabling any production sync. Verify the
public Vercel install flow separately from the team dashboard installation.

## Release film

With Playwright and Chromium available to Node and ffmpeg on PATH, run
`node scripts/release/film.cjs`. Set CHROME for a custom Chromium executable.
The two 18-second H.264 edits and synthesized score go to ~/Movies/Envi.
