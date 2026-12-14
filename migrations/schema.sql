CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Accounts --------------------------------------------------------------------

CREATE TABLE users (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL UNIQUE,
  name       text,
  onboarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Envi Cloud passwords. The device runs Argon2id (kdf_* settings, password_salt) and sends an auth key;
  -- only its SHA-256 is kept. The password itself never reaches the server.
  password_salt   bytea,
  auth_key_hash   bytea,
  kdf_memory      integer,
  kdf_passes      integer,
  kdf_parallelism integer,
  password_set_at timestamptz,
  -- Set by the re-encryption script: the password is a random one sent in a set-password link.
  password_is_default boolean NOT NULL DEFAULT false,
  -- The TOTP secret, sealed to the user's public key; pending until the first code confirms it.
  totp_sealed         bytea,
  totp_pending_sealed bytea,
  totp_enabled_at     timestamptz,
  -- Whether a device that passed every sign-in step may skip the authenticator code for 30 days.
  remember_devices    boolean NOT NULL DEFAULT false
);

-- Each person's X25519 key pair. The private half is stored only wrapped: by the key derived from their
-- password (the KEK, which the server never stores) and by their recovery key.
CREATE TABLE user_keys (
  user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  public_key          bytea NOT NULL,
  private_by_password bytea NOT NULL,
  private_by_recovery bytea,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organizations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  type          text NOT NULL DEFAULT 'personal' CHECK (type IN ('personal','team')),
  -- Whether this organization wants announcements. Honoured without exception.
  is_subscribed boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('owner','admin','member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, org_id)
);

-- Projects and secrets --------------------------------------------------------

CREATE TABLE projects (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       text NOT NULL,
  description text NOT NULL DEFAULT '',
  -- How the key-value store is encrypted, as environments.encryption.
  kv_encryption  text NOT NULL DEFAULT 'master' CHECK (kv_encryption IN ('master', 'dek')),
  kv_key_version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, name)
);

CREATE TABLE environments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name          text NOT NULL,
  is_production boolean NOT NULL DEFAULT false,
  revision      bigint NOT NULL DEFAULT 0,
  -- 'master': values encrypted with the server key (before the move); 'dek': with this environment's data key.
  encryption    text NOT NULL DEFAULT 'master' CHECK (encryption IN ('master', 'dek')),
  key_version   integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, name)
);

CREATE TABLE secrets (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment_id     uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  key_name           text NOT NULL,
  -- The foreign key is added after secret_versions exists, below.
  current_version_id uuid,
  deleted_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment_id, key_name)
);

CREATE TABLE secret_versions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_id      uuid NOT NULL REFERENCES secrets(id) ON DELETE CASCADE,
  ciphertext     bytea NOT NULL,
  nonce          bytea NOT NULL,
  version_number integer NOT NULL CHECK (version_number > 0),
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (secret_id, version_number)
);
ALTER TABLE secrets ADD CONSTRAINT secrets_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES secret_versions(id) ON DELETE SET NULL;

CREATE TABLE kv_entries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  key_name   text NOT NULL,
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, key_name)
);

-- Sharing ---------------------------------------------------------------------

CREATE TABLE access_grants (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- NULL means every non-production environment in the project.
  environment_id  uuid REFERENCES environments(id) ON DELETE CASCADE,
  permission      text NOT NULL CHECK (permission IN ('read','write','manage')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_user_id, project_id, environment_id, permission)
);

CREATE TABLE invitations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid REFERENCES projects(id) ON DELETE CASCADE,
  org_id         uuid REFERENCES organizations(id) ON DELETE CASCADE,
  environment_id uuid REFERENCES environments(id) ON DELETE CASCADE,
  email          text NOT NULL,
  role           text NOT NULL DEFAULT 'member',
  permission     text NOT NULL DEFAULT 'read' CHECK (permission IN ('read','write','manage')),
  token_hash     bytea NOT NULL UNIQUE,
  invited_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','expired','revoked')),
  expires_at     timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (project_id IS NOT NULL OR org_id IS NOT NULL)
);

-- Someone who cloned a repo with an envi.toml asks the project's owners for access. One open request per
-- person and project.
CREATE TABLE access_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment_id uuid REFERENCES environments(id) ON DELETE SET NULL,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  decided_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX access_requests_one_pending ON access_requests (project_id, user_id) WHERE status = 'pending';

-- Sign-in and tokens ----------------------------------------------------------

CREATE TABLE sessions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash bytea NOT NULL UNIQUE,
  access_token_hash  bytea NOT NULL UNIQUE,
  access_expires_at  timestamptz NOT NULL,
  expires_at         timestamptz NOT NULL,
  revoked_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  -- NULL for an ordinary login; set when the session came from an API key that
  -- caps what it may do.
  permission         text CHECK (permission IN ('read','write','manage')),
  -- The foreign key is added after api_tokens exists, below.
  api_key_id         uuid,
  -- The session a refresh rotated this one into; lets a concurrent second refresh through briefly.
  replaced_by        uuid REFERENCES sessions(id) ON DELETE SET NULL,
  -- The user's private key, wrapped by keys derived from the access and the refresh token. Only the
  -- holder of a token can unwrap it; NULL for a session that never had it (an email-code sign-in).
  user_key_by_access  bytea,
  user_key_by_refresh bytea
);

CREATE TABLE service_identities (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  name           text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, environment_id, name)
);

-- Personal API keys (user_id set) and service tokens (service_identity_id set).
-- Exactly one of the two is set.
CREATE TABLE api_tokens (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid REFERENCES users(id) ON DELETE CASCADE,
  service_identity_id uuid REFERENCES service_identities(id) ON DELETE CASCADE,
  token_hash          bytea NOT NULL UNIQUE,
  name                text,
  permission          text NOT NULL CHECK (permission IN ('read','write','manage')),
  expires_at          timestamptz,
  revoked_at          timestamptz,
  last_used_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  -- For an API key: the user's private key wrapped by a key derived from the API key itself.
  user_key_wrapped    bytea,
  CHECK ((user_id IS NULL) <> (service_identity_id IS NULL))
);
ALTER TABLE sessions ADD CONSTRAINT sessions_api_key_id_fkey
  FOREIGN KEY (api_key_id) REFERENCES api_tokens(id) ON DELETE CASCADE;

CREATE TABLE device_authorizations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_code_hash bytea NOT NULL UNIQUE,
  user_code        text NOT NULL UNIQUE,
  user_id          uuid REFERENCES users(id) ON DELETE CASCADE,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','redeemed')),
  expires_at       timestamptz NOT NULL,
  approved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- A public key derived from the device code; the approving session seals the user's key to it.
  device_public_key bytea,
  user_key_sealed   bytea
);

-- Keys ------------------------------------------------------------------------

-- Envelopes for data keys: one environment's (or one project's key-value store's) key, at one version,
-- for one recipient. user_id: sealed to that person's public key. api_token_id: wrapped by a key derived
-- from that service token. Neither: escrow, wrapped with the server key until cutover.
CREATE TABLE key_envelopes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment_id uuid REFERENCES environments(id) ON DELETE CASCADE,
  project_id     uuid REFERENCES projects(id) ON DELETE CASCADE,
  key_version    integer NOT NULL,
  user_id        uuid REFERENCES users(id) ON DELETE CASCADE,
  api_token_id   uuid REFERENCES api_tokens(id) ON DELETE CASCADE,
  sealed         bytea NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((environment_id IS NULL) <> (project_id IS NULL)),
  CHECK (user_id IS NULL OR api_token_id IS NULL)
);
CREATE UNIQUE INDEX key_envelopes_recipient_idx ON key_envelopes (
  coalesce(environment_id, project_id), key_version,
  coalesce(user_id, api_token_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
CREATE INDEX key_envelopes_user_idx ON key_envelopes(user_id) WHERE user_id IS NOT NULL;

-- Where the move to data keys is: 'master' (not started), 'escrow' (data keys, with escrow copies),
-- 'keys' (after cutover: no escrow).
CREATE TABLE encryption_state (
  id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  phase      text NOT NULL DEFAULT 'master' CHECK (phase IN ('master', 'escrow', 'keys')),
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO encryption_state (id, phase) VALUES (1, 'master');

-- Two-step sign-in ---------------------------------------------------------------

-- Single-use codes for when the authenticator is lost. Only hashes are kept.
CREATE TABLE recovery_codes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  bytea NOT NULL UNIQUE,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recovery_codes_user_idx ON recovery_codes(user_id);

-- Devices that may skip the authenticator code for 30 days, when the person has turned that on.
CREATE TABLE trusted_devices (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trusted_devices_user_idx ON trusted_devices(user_id);

-- Set-password links. Each shows a default password once. password_sealed: that password, wrapped by a key
-- from the link's token. fresh_keys: the link carries none, so opening it makes a new default password and
-- a new key pair (team members then re-share access).
CREATE TABLE password_setup_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  fresh_keys boolean NOT NULL DEFAULT false,
  password_sealed bytea,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_setup_tokens_user_idx ON password_setup_tokens(user_id);

-- Audit -----------------------------------------------------------------------

CREATE TABLE audit_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  target_type text NOT NULL,
  target_id   uuid,
  metadata    jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX environments_project_idx ON environments(project_id);
CREATE INDEX secrets_environment_idx ON secrets(environment_id);
CREATE INDEX secret_versions_secret_idx ON secret_versions(secret_id);
CREATE INDEX grants_project_env_idx ON access_grants(project_id, environment_id);
CREATE UNIQUE INDEX grants_project_wide_unique ON access_grants(subject_user_id, project_id, permission) WHERE environment_id IS NULL;
CREATE INDEX kv_entries_project_idx ON kv_entries(project_id);
CREATE INDEX api_tokens_user_idx ON api_tokens(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX sessions_api_key_idx ON sessions(api_key_id) WHERE api_key_id IS NOT NULL;
CREATE INDEX audit_org_created_idx ON audit_events(org_id, created_at DESC);
CREATE INDEX invitations_email_idx ON invitations(email);
CREATE INDEX device_authorizations_user_code_idx ON device_authorizations(user_code);

-- Operators -------------------------------------------------------------------

-- What the instance costs to run, recorded by an operator. Money is stored in
-- whole minor units (kobo, cents) and never as a float, and currency is carried
-- per row because no exchange rate is applied anywhere.
CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency IN ('NGN','USD')),
  category text NOT NULL, description text NOT NULL DEFAULT '',
  spent_on date NOT NULL DEFAULT current_date,
  recurring text NOT NULL DEFAULT 'once' CHECK (recurring IN ('once','monthly','yearly')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expenses_spent_on_idx ON expenses(spent_on DESC);
CREATE INDEX expenses_recurring_idx ON expenses(recurring) WHERE recurring <> 'once';

-- Operators act on the instance as a whole. Separate from users because an
-- operator is a job, not an account. ENVI_ADMINS is the bootstrap list and
-- still wins; rows here are operators an admin added.
CREATE TABLE operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','announcer')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- What was announced, by whom, to how many. A mass email nobody is
-- accountable for is not a feature.
CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text NOT NULL, body text NOT NULL,
  sent_by uuid REFERENCES users(id) ON DELETE SET NULL,
  sent_by_email text NOT NULL DEFAULT '',
  recipients integer NOT NULL DEFAULT 0 CHECK (recipients >= 0),
  failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX announcements_created_idx ON announcements(created_at DESC);
CREATE INDEX organizations_subscribed_idx ON organizations(is_subscribed) WHERE is_subscribed;

-- Billing ---------------------------------------------------------------------
CREATE TABLE billing_accounts (
  org_id               uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  plan                 text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'payg', 'team')),
  -- The currency pay as you go is charged in. Team is always USD.
  currency             text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'NGN')),
  bachs_customer_id    text UNIQUE,
  card_saved           boolean NOT NULL DEFAULT false,
  card_brand           text NOT NULL DEFAULT '',
  card_last4           text NOT NULL DEFAULT '',
  subscription_id      text UNIQUE,
  subscription_status  text NOT NULL DEFAULT '',
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  current_period_end   timestamptz,
  -- The most extra people pay as you go will allow, so a runaway invitation
  -- script cannot produce a surprise bill.
  payg_cap             integer NOT NULL DEFAULT 20 CHECK (payg_cap >= 0),
  -- The newest subscription event applied. Bachs does not guarantee delivery
  -- order, so an older event arriving late must not overwrite a newer state.
  last_event_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- Who counted, in which month. A person counts for a month if they held access
-- at any point in it, so this is written when they are added and again by an
-- hourly sweep — removing someone before the 1st does not erase the month they
-- were there for.
CREATE TABLE billable_members (
  org_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month   date NOT NULL CHECK (month = date_trunc('month', month)::date),
  PRIMARY KEY (org_id, user_id, month)
);

-- One row per organization per month on pay as you go.
CREATE TABLE payg_charges (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  month           date NOT NULL CHECK (month = date_trunc('month', month)::date),
  currency        text NOT NULL CHECK (currency IN ('USD', 'NGN')),
  members         integer NOT NULL CHECK (members >= 0),
  -- This month's own amount, in minor units.
  amount_minor    bigint NOT NULL CHECK (amount_minor >= 0),
  -- Earlier months too small to charge on their own, added to this one.
  carried_minor   bigint NOT NULL DEFAULT 0 CHECK (carried_minor >= 0),
  --   carried    — below the minimum; waiting to be added to a later month
  --   processing — sent to Bachs, waiting for its webhook
  --   succeeded  — paid
  --   failed     — refused; retried until attempts run out
  --   settled    — a carried month paid as part of a later charge
  status          text NOT NULL CHECK (status IN ('carried', 'processing', 'succeeded', 'failed', 'settled')),
  settled_by      uuid REFERENCES payg_charges(id) ON DELETE SET NULL,
  bachs_charge_id text,
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  last_error      text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, month)
);

CREATE INDEX payg_charges_retry_idx ON payg_charges(next_attempt_at) WHERE status = 'failed';

-- Every Bachs event applied, by id. Bachs delivers at least once; an id already
-- here means the event has been applied and the delivery is acknowledged
-- without doing anything.
CREATE TABLE bachs_events (
  id          text PRIMARY KEY,
  type        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
