-- Prototype items point to an approved fictional record. No password or note value is stored.
CREATE TABLE vault_personal_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sample_key text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, sample_key)
);
