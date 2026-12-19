-- Invitations authorize one email for one website. Deleting an invitation
-- also removes its portal sessions, without changing the website URL.
CREATE TABLE vault_portal_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES vault_websites(id) ON DELETE CASCADE,
  email text NOT NULL,
  sent_at timestamptz,
  UNIQUE (website_id, email)
);

CREATE TABLE vault_portal_sessions (
  token_hash bytea PRIMARY KEY,
  invite_id uuid NOT NULL REFERENCES vault_portal_invites(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX vault_portal_sessions_invite_idx ON vault_portal_sessions(invite_id);
CREATE INDEX vault_portal_sessions_expiry_idx ON vault_portal_sessions(expires_at);
