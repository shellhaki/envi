
CREATE TABLE IF NOT EXISTS agent_sessions (
  id uuid PRIMARY KEY,
  agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_sessions_active ON agent_sessions(agent_id,seen_at DESC) WHERE ended_at IS NULL;

ALTER TABLE agent_requests
  ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS environment_id uuid REFERENCES environments(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS connection_id uuid REFERENCES agent_connections(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS capability text,
  ADD COLUMN IF NOT EXISTS resource text,
  ADD COLUMN IF NOT EXISTS mapping_id uuid REFERENCES vercel_environments(id) ON DELETE CASCADE;
ALTER TABLE agent_task_requests ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE;
ALTER TABLE agent_proxy_requests ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE;
ALTER TABLE agent_mint_requests ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE;
