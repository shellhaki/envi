-- Business owns its vaults independently of Personal and Agency.
CREATE TABLE vault_business_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80)
);
CREATE INDEX vault_business_companies_owner_idx ON vault_business_companies(owner_id);

CREATE TABLE vault_business_people (
  company_id uuid NOT NULL REFERENCES vault_business_companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (company_id, user_id)
);
CREATE INDEX vault_business_people_user_idx ON vault_business_people(user_id);

CREATE TABLE vault_business_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES vault_business_companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  UNIQUE (company_id, id),
  UNIQUE (company_id, name)
);

CREATE TABLE vault_business_group_people (
  company_id uuid NOT NULL,
  group_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (company_id, group_id, user_id),
  FOREIGN KEY (company_id, group_id) REFERENCES vault_business_groups(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, user_id) REFERENCES vault_business_people(company_id, user_id) ON DELETE CASCADE
);

CREATE TABLE vault_business_vaults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES vault_business_companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  UNIQUE (company_id, id),
  UNIQUE (company_id, name)
);

CREATE TABLE vault_business_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  vault_id uuid NOT NULL,
  group_id uuid,
  user_id uuid,
  permission text NOT NULL CHECK (permission IN ('view', 'edit', 'manage')),
  FOREIGN KEY (company_id, vault_id) REFERENCES vault_business_vaults(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, group_id) REFERENCES vault_business_groups(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, user_id) REFERENCES vault_business_people(company_id, user_id) ON DELETE CASCADE,
  CHECK ((group_id IS NULL) <> (user_id IS NULL)),
  UNIQUE (vault_id, group_id, permission),
  UNIQUE (vault_id, user_id, permission)
);

CREATE TABLE vault_business_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vault_id uuid NOT NULL REFERENCES vault_business_vaults(id) ON DELETE CASCADE,
  sample_key text NOT NULL,
  UNIQUE (vault_id, sample_key)
);
