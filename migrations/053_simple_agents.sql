-- Simple agent workflow: a command carries the agent's description of what it does, an always-allowed
-- command can ask to unlock its secrets for a new session, and people choose how they are told.
ALTER TABLE agent_task_requests ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE agent_task_approvals ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_notifications boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_notifications boolean NOT NULL DEFAULT true;
ALTER TABLE agent_task_requests DROP CONSTRAINT IF EXISTS agent_task_requests_reason_check;
ALTER TABLE agent_task_requests ADD CONSTRAINT agent_task_requests_reason_check
  CHECK(reason IN ('new','changed','new_secret','production','new_destination','unlock'));
