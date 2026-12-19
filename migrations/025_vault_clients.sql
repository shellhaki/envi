-- Vault's first agency workspace is private to its owner.
CREATE TABLE vault_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  contact_name text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX vault_clients_owner_idx ON vault_clients(owner_id);

CREATE TABLE vault_websites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES vault_clients(id) ON DELETE CASCADE,
  name text NOT NULL,
  domain text NOT NULL,
  live_url text NOT NULL DEFAULT '',
  admin_url text NOT NULL DEFAULT '',
  renewal_date date,
  support_email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, domain)
);
