-- Transparent default proxy: known-provider API keys get an auto policy on
-- save (source='auto') unless the manager opted the secret out. Opting out
-- deletes its policies. Production auto policies still ask the first time
-- (allow_production stays false until a person always-allows).
ALTER TABLE secrets ADD COLUMN IF NOT EXISTS proxy_opt_out boolean NOT NULL DEFAULT false;
ALTER TABLE agent_proxy_policies ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual'
  CHECK(source IN ('manual','auto','approved'));
