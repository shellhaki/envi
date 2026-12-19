-- A fixed metadata schema keeps credentials, codes and request bodies out of activity.
CREATE TABLE vault_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  website_id uuid NOT NULL REFERENCES vault_websites(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('published', 'invite_sent', 'invite_revoked', 'login_shared', 'login_unshared', 'login_reveal', 'login_copy')),
  contact_email text,
  login_id uuid,
  revision integer CHECK (revision > 0),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((action = 'published') = (revision IS NOT NULL)),
  CHECK ((action <> 'published') = (contact_email IS NOT NULL)),
  CHECK ((action IN ('login_shared', 'login_unshared', 'login_reveal', 'login_copy')) = (login_id IS NOT NULL))
);

CREATE INDEX vault_activity_website_idx ON vault_activity(website_id, id DESC);
