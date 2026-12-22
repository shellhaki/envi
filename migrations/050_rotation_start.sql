ALTER TABLE secrets ADD COLUMN IF NOT EXISTS rotate_started_at timestamptz;
