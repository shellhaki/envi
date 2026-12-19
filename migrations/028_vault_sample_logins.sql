-- Only labels and explicit grants are stored for this sample-only feature.
CREATE TABLE vault_sample_logins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES vault_websites(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
  UNIQUE (id, website_id)
);

ALTER TABLE vault_portal_invites ADD CONSTRAINT vault_portal_invites_site_scope UNIQUE (id, website_id);

CREATE TABLE vault_sample_login_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL,
  login_id uuid NOT NULL,
  invite_id uuid NOT NULL,
  FOREIGN KEY (login_id, website_id) REFERENCES vault_sample_logins(id, website_id) ON DELETE CASCADE,
  FOREIGN KEY (invite_id, website_id) REFERENCES vault_portal_invites(id, website_id) ON DELETE CASCADE,
  UNIQUE (login_id, invite_id)
);

CREATE INDEX vault_sample_login_grants_invite_idx ON vault_sample_login_grants(invite_id);
