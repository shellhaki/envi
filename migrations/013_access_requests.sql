-- Access requests: someone who cloned a repo with an envi.toml asks the project's owners for access.
--
-- A new table and index, so nothing that exists changes and the running code is unaffected. Self-hosted
-- instances re-run every migration on each update, hence IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS access_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- The environment named in their envi.toml; NULL when it was deleted or not given.
  environment_id uuid REFERENCES environments(id) ON DELETE SET NULL,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  decided_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- One open request per person and project: asking again doesn't email the owners again.
CREATE UNIQUE INDEX IF NOT EXISTS access_requests_one_pending ON access_requests (project_id, user_id) WHERE status = 'pending';
