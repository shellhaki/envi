-- Minted credentials: a manager opts one agent connection into a provider
-- (GitHub App or AWS role). Provider config is sealed to the same server key
-- as the secret proxy, so the long-lived credential leaves end-to-end
-- encryption only by explicit choice. The agent receives a short-lived
-- scoped credential; cards and receipts carry names and scopes, never values.
CREATE TABLE IF NOT EXISTS agent_mint_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('github','aws')),
  name text NOT NULL,
  sealed_config bytea NOT NULL,
  scope jsonb NOT NULL,
  max_ttl_seconds integer NOT NULL DEFAULT 3600 CHECK(max_ttl_seconds BETWEEN 60 AND 3600),
  allow_production boolean NOT NULL DEFAULT false,
  rate_per_minute integer NOT NULL DEFAULT 10 CHECK(rate_per_minute BETWEEN 1 AND 60),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(connection_id, environment_id, provider, name)
);
CREATE TABLE IF NOT EXISTS agent_mint_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid NOT NULL REFERENCES agent_mint_policies(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('github','aws')),
  name text NOT NULL,
  scope jsonb NOT NULL,
  scope_hash text NOT NULL,
  ttl_seconds integer NOT NULL CHECK(ttl_seconds BETWEEN 60 AND 3600),
  reason text NOT NULL CHECK(reason IN ('scope','production')),
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved_once','approved_always','denied','consumed','expired')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX IF NOT EXISTS agent_mint_requests_env
  ON agent_mint_requests(environment_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS agent_mint_requests_open
  ON agent_mint_requests(connection_id, environment_id, provider, name, scope_hash)
  WHERE status IN ('pending','approved_once','denied');
CREATE TABLE IF NOT EXISTS agent_mints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid REFERENCES agent_mint_policies(id) ON DELETE SET NULL,
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('github','aws')),
  name text NOT NULL,
  scope jsonb NOT NULL,
  sealed_value bytea,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_mints_env
  ON agent_mints(environment_id, created_at DESC);
CREATE TABLE IF NOT EXISTS agent_mint_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL,
  name text NOT NULL,
  scope jsonb NOT NULL DEFAULT '{}',
  outcome text NOT NULL CHECK(outcome IN ('minted','pending','denied','revoked','rate_limited','error')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_mint_receipts_env
  ON agent_mint_receipts(environment_id, created_at DESC);
