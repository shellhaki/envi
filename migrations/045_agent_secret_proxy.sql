-- Secret proxy: a person opts one secret into proxy use for one agent
-- connection. The value is sealed to the proxy's public key (the private half
-- lives only in the API server's environment), so the agent never receives
-- it: Envi attaches it to an approved upstream request and returns only the
-- response. Policy is deny-by-default per host, method and path prefix.
CREATE TABLE IF NOT EXISTS agent_proxy_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  secret_name text NOT NULL,
  sealed_value bytea NOT NULL,
  version_id uuid,
  host text NOT NULL,
  methods text[] NOT NULL,
  path_prefix text NOT NULL DEFAULT '/',
  header_name text NOT NULL DEFAULT 'Authorization',
  header_template text NOT NULL DEFAULT 'Bearer {secret}',
  rate_per_minute integer NOT NULL DEFAULT 60 CHECK(rate_per_minute BETWEEN 1 AND 600),
  allow_production boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(connection_id, environment_id, secret_name, host, path_prefix)
);
CREATE TABLE IF NOT EXISTS agent_proxy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  secret_name text NOT NULL,
  host text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  reason text NOT NULL CHECK(reason IN ('new_destination','production')),
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved_once','approved_always','denied','consumed','expired')),
  sealed_value bytea,
  version_id uuid,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX IF NOT EXISTS agent_proxy_requests_env
  ON agent_proxy_requests(environment_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS agent_proxy_requests_open
  ON agent_proxy_requests(connection_id, environment_id, secret_name, host, method, path)
  WHERE status IN ('pending','approved_once','denied');
CREATE TABLE IF NOT EXISTS agent_proxy_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  secret_name text NOT NULL,
  host text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  outcome text NOT NULL CHECK(outcome IN ('allowed','pending','denied','rate_limited','error')),
  status_code integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_proxy_receipts_env
  ON agent_proxy_receipts(environment_id, created_at DESC);
