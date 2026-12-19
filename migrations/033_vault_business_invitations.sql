-- Pending Business invitations never confer company membership.
CREATE TABLE vault_business_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES vault_business_companies(id) ON DELETE CASCADE,
  email text NOT NULL,
  code_digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  sent_at timestamptz,
  UNIQUE (company_id, email)
);
