ALTER TABLE agent_placeholders
  ADD COLUMN IF NOT EXISTS how_to_get text NOT NULL DEFAULT '';
