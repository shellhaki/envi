-- Egress allowlist: an approved task declares the outbound destinations it
-- may reach (host:port). A new destination files a fresh approval card, and
-- the CLI wrapper's local filtering proxy blocks and receipts the rest.
-- This is layered enforcement, not a firewall: raw sockets and clients that
-- ignore proxy settings can bypass it, which the UI and docs state plainly.
ALTER TABLE agent_task_approvals
  ADD COLUMN IF NOT EXISTS egress_hosts text[] NOT NULL DEFAULT '{}';
ALTER TABLE agent_task_requests
  ADD COLUMN IF NOT EXISTS egress_hosts text[] NOT NULL DEFAULT '{}';
ALTER TABLE agent_task_requests
  DROP CONSTRAINT IF EXISTS agent_task_requests_reason_check;
ALTER TABLE agent_task_requests
  ADD CONSTRAINT agent_task_requests_reason_check
  CHECK(reason IN ('new','changed','new_secret','production','new_destination'));
CREATE TABLE IF NOT EXISTS agent_egress_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  task_name text NOT NULL,
  host text NOT NULL,
  port integer NOT NULL CHECK(port BETWEEN 1 AND 65535),
  outcome text NOT NULL CHECK(outcome IN ('allowed','blocked')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_egress_receipts_env
  ON agent_egress_receipts(environment_id, created_at DESC);
