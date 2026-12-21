# Dashboard and Vercel rollout

For an existing production database at migration 039 or later, use a direct Neon connection
to the production branch. Confirm the branch in Neon first. The repository .env
may point to development. Run from the repository root in zsh.

```zsh
read -rs 'PROD_DB?Production Neon URI: '; echo
psql "$PROD_DB" -X -v ON_ERROR_STOP=1 --single-transaction \
  -f migrations/040_agent_task_preference.sql \
  -f migrations/041_vercel_integrations.sql -f migrations/042_access_lifetimes.sql
unset PROD_DB
```

Migration 040 creates the task preference with automatic approval enabled by
default. Existing preferences stay unchanged. When that column is missing,
account lookup still works but automatic task approval is disabled.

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

## Extended release film

The 46-second edit lives in `scripts/release/release.cjs`. Run from the repository
root with the web build, Playwright Chromium and ffmpeg available. Set
`ENVI_FILM_ASSETS` to a directory of staged demo dashboard images (overview.jpg,
agents.jpg and integrations.jpg at 1440×900 CSS pixels, dark mode, no personal
data). The default asset directory is ~/Movies/Envi/Source/envi-shots.
Render the keyboard there first. The short and long edits share the request rig.

```sh
blender -b -P scripts/release/keyboard.py
node scripts/release/release.cjs --proof
node scripts/release/release.cjs
```

Check the proof frames for camera alignment when changing the dashboard.
The wide and vertical cuts include the stereo score. Record narration separately
using the cues in [the script](../scripts/release/Release-voiceover.md).
