-- The Business audit trail stores action identifiers and approved metadata only.
CREATE TABLE vault_business_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES vault_business_companies(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('invite_sent', 'invite_accepted', 'invite_canceled', 'group_created', 'group_joined', 'group_left', 'access_granted', 'access_revoked', 'login_reveal', 'offboarded')),
  contact_email text,
  person_id uuid,
  group_id uuid,
  vault_id uuid,
  item_id uuid,
  permission text CHECK (permission IN ('view', 'edit', 'manage')),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX vault_business_activity_company_idx ON vault_business_activity(company_id, id DESC);
