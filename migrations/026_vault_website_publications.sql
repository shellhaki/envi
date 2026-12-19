-- Website edits update the draft; publication retains an explicit snapshot.
ALTER TABLE vault_websites ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);

CREATE TABLE vault_website_publications (
  website_id uuid PRIMARY KEY REFERENCES vault_websites(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  snapshot jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
