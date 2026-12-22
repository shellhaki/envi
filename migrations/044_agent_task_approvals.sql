-- Approved agent tasks are bound to a fingerprint of what they run, not just
-- a command name. The allowlist stores the approved fingerprint; a changed
-- fingerprint (or a new task, new secret, or production) files a request a
-- person answers with allow once, always allow, or deny.
CREATE TABLE IF NOT EXISTS agent_task_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  task_name text NOT NULL,
  argv jsonb NOT NULL,
  fingerprint text NOT NULL,
  secret_names text[] NOT NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(connection_id, environment_id, task_name)
);
CREATE TABLE IF NOT EXISTS agent_task_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  task_name text NOT NULL,
  argv jsonb NOT NULL,
  fingerprint text NOT NULL,
  secret_names text[] NOT NULL,
  changed_files text[] NOT NULL DEFAULT '{}',
  reason text NOT NULL CHECK(reason IN ('new','changed','new_secret','production')),
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved_once','approved_always','denied','consumed','expired')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX IF NOT EXISTS agent_task_requests_env
  ON agent_task_requests(environment_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS agent_task_requests_open
  ON agent_task_requests(connection_id, environment_id, task_name, fingerprint)
  WHERE status IN ('pending','approved_once','denied');
