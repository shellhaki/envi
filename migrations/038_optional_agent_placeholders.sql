ALTER TABLE agent_placeholders
  ADD COLUMN IF NOT EXISTS optional boolean NOT NULL DEFAULT false;
