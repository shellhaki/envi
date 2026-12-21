ALTER TABLE access_grants
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

ALTER TABLE invitations
  ADD COLUMN IF NOT EXISTS access_minutes integer CHECK (access_minutes BETWEEN 1 AND 525600);

CREATE TABLE IF NOT EXISTS project_collaborator_pauses (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  paused_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE OR REPLACE VIEW active_access_grants AS
SELECT g.* FROM access_grants g
WHERE (g.expires_at IS NULL OR g.expires_at > statement_timestamp())
  AND NOT EXISTS (
    SELECT 1 FROM project_collaborator_pauses p WHERE p.project_id = g.project_id AND p.user_id = g.subject_user_id
  );
