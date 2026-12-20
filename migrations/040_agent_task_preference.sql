ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_approve_agent_tasks boolean NOT NULL DEFAULT true;
