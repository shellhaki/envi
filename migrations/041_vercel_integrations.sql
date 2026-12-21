CREATE TABLE IF NOT EXISTS vercel_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  installation_id text NOT NULL UNIQUE,
  team_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vercel_projects (
  installation_id uuid NOT NULL REFERENCES vercel_installations(id) ON DELETE CASCADE,
  remote_project_id text NOT NULL,
  project_id uuid NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (installation_id, remote_project_id)
);

CREATE TABLE IF NOT EXISTS vercel_environments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES vercel_projects(project_id) ON DELETE CASCADE,
  environment_id uuid NOT NULL UNIQUE REFERENCES environments(id) ON DELETE CASCADE,
  target text NOT NULL CHECK (target IN ('production', 'preview', 'development')),
  enabled boolean NOT NULL DEFAULT false,
  redeploy boolean NOT NULL DEFAULT false,
  authorized_by uuid REFERENCES users(id) ON DELETE SET NULL,
  sealed_key bytea,
  key_version integer,
  encryption text,
  applied_revision bigint NOT NULL DEFAULT -1,
  synced_at timestamptz,
  deployment_id text,
  needs_redeploy boolean NOT NULL DEFAULT false,
  error text,
  UNIQUE (project_id, target)
);

CREATE TABLE IF NOT EXISTS vercel_variables (
  mapping_id uuid NOT NULL REFERENCES vercel_environments(id) ON DELETE CASCADE,
  key_name text NOT NULL,
  remote_id text NOT NULL,
  version_id uuid,
  PRIMARY KEY (mapping_id, key_name)
);
