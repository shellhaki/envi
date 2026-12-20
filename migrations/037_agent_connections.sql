CREATE TABLE IF NOT EXISTS agent_connections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 production boolean NOT NULL DEFAULT false,
 create_env boolean NOT NULL DEFAULT false,
 runtime boolean NOT NULL DEFAULT false,
 UNIQUE(agent_id,project_id)
);
CREATE TABLE IF NOT EXISTS agent_placeholders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
 environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
 key_name text NOT NULL,
 description text NOT NULL,
 recipient bytea,
 sealed_value bytea,
 version_id uuid REFERENCES secret_versions(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(connection_id,environment_id,key_name)
);
CREATE INDEX IF NOT EXISTS agent_placeholders_env ON agent_placeholders(environment_id);
