-- Per-secret value rotation: each secret carries its own rotation policy.
-- rotate_enabled is off unless someone turns it on; rotate_interval_days is
-- how often a value is replaced, in days; rotated_at is the last rotation.
ALTER TABLE secrets
  ADD COLUMN IF NOT EXISTS rotate_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rotate_interval_days integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS rotated_at timestamptz;
