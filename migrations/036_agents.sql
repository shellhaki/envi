CREATE TABLE IF NOT EXISTS agent_roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name text NOT NULL,
 permissions text[] NOT NULL,
 UNIQUE(org_id,name)
);
CREATE TABLE IF NOT EXISTS agents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name text NOT NULL,
 key_hash bytea UNIQUE,
 public_key bytea NOT NULL,
 state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','suspended','revoked')),
 expires_at timestamptz NOT NULL,
 last_used_at timestamptz,
 UNIQUE(org_id,name)
);
CREATE TABLE IF NOT EXISTS agent_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
 role_id uuid NOT NULL REFERENCES agent_roles(id) ON DELETE CASCADE,
 secret_name text NOT NULL,
 repository text NOT NULL,
 approval boolean NOT NULL,
 envelope bytea,
 key_version integer NOT NULL,
 UNIQUE(agent_id,environment_id,secret_name)
);
CREATE TABLE IF NOT EXISTS agent_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 grant_id uuid REFERENCES agent_grants(id) ON DELETE CASCADE,
 action text NOT NULL,
 reason text NOT NULL,
 argument_tag text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending',
 expires_at timestamptz NOT NULL DEFAULT now()+interval '1 hour'
);
CREATE TABLE IF NOT EXISTS agent_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL,
 target text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_events_recent ON agent_events(agent_id,created_at DESC);
CREATE INDEX IF NOT EXISTS agent_requests_actor ON agent_requests(agent_id,expires_at);
