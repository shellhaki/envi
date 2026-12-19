-- Personal sharing uses copies of sample catalog entries and explicit, per-vault membership.
CREATE TABLE vault_personal_shared (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX vault_personal_shared_owner_idx ON vault_personal_shared(owner_id);

CREATE TABLE vault_personal_shared_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vault_id uuid NOT NULL REFERENCES vault_personal_shared(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('viewer', 'editor')),
  member_id uuid REFERENCES users(id) ON DELETE CASCADE,
  code_digest text,
  expires_at timestamptz NOT NULL,
  sent_at timestamptz,
  UNIQUE (vault_id, email),
  UNIQUE (vault_id, member_id)
);

CREATE INDEX vault_personal_shared_member_idx ON vault_personal_shared_access(member_id);

CREATE TABLE vault_personal_shared_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vault_id uuid NOT NULL REFERENCES vault_personal_shared(id) ON DELETE CASCADE,
  sample_key text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vault_id, sample_key)
);
