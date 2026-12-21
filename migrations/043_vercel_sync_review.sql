-- Additive and safe to apply before deploying the API. Existing links keep their settings.
ALTER TABLE vercel_installations ADD COLUMN IF NOT EXISTS team_slug text;
ALTER TABLE vercel_environments ADD COLUMN IF NOT EXISTS conflict_key text;
ALTER TABLE vercel_environments ADD COLUMN IF NOT EXISTS checked_at timestamptz;
ALTER TABLE vercel_variables ADD COLUMN IF NOT EXISTS remote_updated text;
ALTER TABLE vercel_variables ADD COLUMN IF NOT EXISTS imported boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS vercel_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mapping_id uuid NOT NULL REFERENCES vercel_environments(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  result text NOT NULL,
  detail text NOT NULL
);
CREATE INDEX IF NOT EXISTS vercel_runs_recent ON vercel_sync_runs(mapping_id, occurred_at DESC);
