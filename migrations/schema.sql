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
  -- The confirmed secret sealed to the server key, so sign-in can check authenticator codes without
  -- the account key (which a passwordless session does not hold).
  totp_login_sealed   bytea,
  -- Whether a device that passed every sign-in step may skip the authenticator code for 30 days.
  auto_approve_agent_tasks boolean NOT NULL DEFAULT true,
  email_notifications boolean NOT NULL DEFAULT true,
  push_notifications boolean NOT NULL DEFAULT true,
  remember_devices    boolean NOT NULL DEFAULT false,
  -- The person's id at Envi Auth (Envi Cloud only), set at their first sign-in there.
  auth_id             uuid UNIQUE
);

-- Each person's key pair: X-Wing (a 1216-byte public key), or X25519 (32 bytes) until they next use Envi. The private half is stored only wrapped: by the key derived from their
-- password (the KEK, which the server never stores) and by their recovery key.
CREATE TABLE user_keys (
  user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  public_key          bytea NOT NULL,
  private_by_password bytea NOT NULL,
  private_by_recovery bytea,
  -- The X-Wing private key wrapped by the X25519 one it replaced, for sessions and keys that still hold that.
  private_by_previous bytea,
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
  -- 'cloud': secret values live in Envi (encrypted). 'local': secret values stay
  -- in git (.env.enc files the CLI encrypts); Envi stores only the sealed file key.
  kind             text NOT NULL DEFAULT 'cloud' CHECK (kind IN ('cloud', 'local')),
  file_key_sealed  bytea,
  kv_key_version integer NOT NULL DEFAULT 0,
  kv_pq_key_version integer NOT NULL DEFAULT 0, -- as environments.pq_key_version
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
  -- Equal to key_version when that data key was never in an X25519 box, so quantum computers can't reach it.
  pq_key_version integer NOT NULL DEFAULT 0,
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
  -- Per-secret value rotation: off unless turned on; interval in days; last rotation.
  rotate_enabled       boolean NOT NULL DEFAULT false,
  -- Transparent proxy opt-out: known-provider API keys are proxyable by default.
  proxy_opt_out        boolean NOT NULL DEFAULT false,
  rotate_interval_days integer NOT NULL DEFAULT 30,
  rotate_started_at    timestamptz,
  rotated_at           timestamptz,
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
  expires_at      timestamptz,
  UNIQUE (subject_user_id, project_id, environment_id, permission)
);

CREATE TABLE project_collaborator_pauses (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  paused_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE VIEW active_access_grants AS
SELECT g.* FROM access_grants g
WHERE (g.expires_at IS NULL OR g.expires_at > statement_timestamp())
  AND NOT EXISTS (
    SELECT 1 FROM project_collaborator_pauses p WHERE p.project_id = g.project_id AND p.user_id = g.subject_user_id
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
  access_minutes integer CHECK (access_minutes BETWEEN 1 AND 525600),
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
  -- New key pairs use X-Wing. Turned on by scripts/post-quantum.ts --start in a database from before X-Wing.
  post_quantum boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT now()
);
-- A new database has no older API to stay readable for, so it starts on X-Wing.
INSERT INTO encryption_state (id, phase, post_quantum) VALUES (1, 'master', true);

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
  paystack_customer_email text,
  -- The reusable Paystack authorization captured from a successful charge.
  paystack_authorization_code text,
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
  -- The newest subscription event applied. Paystack does not guarantee
  -- delivery order, so an older event arriving late must not overwrite a
  -- newer state.
  last_event_at        timestamptz,
  -- When a free Team trial ends. After this, the monthly charge goes to the
  -- saved card; NULL when never trialled or once the trial has converted.
  trial_ends_at        timestamptz,
  -- One free trial per organization, ever. Set when the trial is granted and
  -- never cleared, so cancelling cannot buy another one.
  trial_used           boolean NOT NULL DEFAULT false,
  -- Failed Team conversion/renewal charges in a row; once they reach the
  -- retry bound the organization drops to free instead of retrying forever.
  conversion_attempts  integer NOT NULL DEFAULT 0,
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
  --   pending    — created; an attempt claims it by moving it to processing
  --   processing — sent to Paystack, waiting for its webhook
  --   succeeded  — paid
  --   failed     — refused; retried until attempts run out
  --   settled    — a carried month paid as part of a later charge
  status          text NOT NULL CHECK (status IN ('carried', 'pending', 'processing', 'succeeded', 'failed', 'settled')),
  settled_by      uuid REFERENCES payg_charges(id) ON DELETE SET NULL,
  paystack_charge_id text,
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  last_error      text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, month)
);

CREATE INDEX payg_charges_retry_idx ON payg_charges(next_attempt_at) WHERE status = 'failed';

-- Every Paystack event applied, by id. Paystack delivers at least once; an
-- id already here means the event has been applied and the delivery is
-- acknowledged without doing anything.
CREATE TABLE paystack_events (
  id          text PRIMARY KEY,
  type        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- One row per organization per monthly Team period. Envi owns the ledger;
-- Paystack only moves the money (a saved-authorization charge, or the
-- hosted checkout the customer pays by card, transfer, USSD or QR). A
-- charge.success webhook settles the invoice and renews Team for the next
-- period. Amounts are integer minor units.
CREATE TABLE invoices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number           text NOT NULL UNIQUE,
  currency         text NOT NULL CHECK (currency IN ('USD', 'NGN')),
  amount_minor     integer NOT NULL CHECK (amount_minor >= 0),
  --   open   — created, awaiting payment
  --   paid   — payment settled; the period it bought is active
  --   failed — a collection attempt failed; a later payment still settles it
  --   void   — cancelled before payment
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'failed', 'void')),
  hosted_url       text,
  period_start     timestamptz NOT NULL,
  period_end       timestamptz NOT NULL CHECK (period_end > period_start),
  due_at           timestamptz,
  paid_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, period_start)
);

-- Coupons give a workspace free months of Team. Envi's admins make them, and each works once.
CREATE TABLE coupons (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  months       integer NOT NULL CHECK (months BETWEEN 1 AND 5),
  sent_to      text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  redeemed_at  timestamptz,
  redeemed_org uuid REFERENCES organizations(id) ON DELETE SET NULL
);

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

-- Website edits update the draft; publication retains an explicit snapshot.
ALTER TABLE vault_websites ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);

CREATE TABLE vault_website_publications (
  website_id uuid PRIMARY KEY REFERENCES vault_websites(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  snapshot jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);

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

-- Prototype items point to an approved fictional record. No password or note value is stored.
CREATE TABLE vault_personal_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sample_key text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, sample_key)
);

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
CREATE TABLE agent_roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name text NOT NULL,
 permissions text[] NOT NULL,
 UNIQUE(org_id,name)
);
CREATE TABLE agents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name text NOT NULL,
 key_hash bytea UNIQUE,
 public_key bytea NOT NULL,
 state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','suspended','revoked')),
 expires_at timestamptz NOT NULL,
 last_used_at timestamptz,
 UNIQUE(org_id,name)
);
CREATE TABLE agent_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
 role_id uuid NOT NULL REFERENCES agent_roles(id) ON DELETE CASCADE,
 secret_name text NOT NULL,
 repository text NOT NULL,
 approval boolean NOT NULL,
 envelope bytea,
 key_version integer NOT NULL,
 UNIQUE(agent_id,environment_id,secret_name)
);
CREATE TABLE agent_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 grant_id uuid REFERENCES agent_grants(id) ON DELETE CASCADE,
 action text NOT NULL,
 reason text NOT NULL,
 argument_tag text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending',
 expires_at timestamptz NOT NULL DEFAULT now()+interval '1 hour'
);
CREATE TABLE agent_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL,
 target text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_events_recent ON agent_events(agent_id,created_at DESC);
CREATE INDEX IF NOT EXISTS agent_requests_actor ON agent_requests(agent_id,expires_at);
CREATE TABLE agent_connections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 production boolean NOT NULL DEFAULT false,
 create_env boolean NOT NULL DEFAULT false,
 runtime boolean NOT NULL DEFAULT false,
 UNIQUE(agent_id,project_id)
);
CREATE TABLE agent_placeholders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
 environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
 key_name text NOT NULL,
 description text NOT NULL,
 optional boolean NOT NULL DEFAULT false,
 how_to_get text NOT NULL DEFAULT '',
 recipient bytea,
 sealed_value bytea,
 version_id uuid REFERENCES secret_versions(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(connection_id,environment_id,key_name)
);
CREATE INDEX IF NOT EXISTS agent_placeholders_env ON agent_placeholders(environment_id);
-- Approved agent tasks are bound to a fingerprint of what they run, not just
-- a command name. The allowlist stores the approved fingerprint; a changed
-- fingerprint (or a new task, new secret, or production) files a request a
-- person answers with allow once, always allow, or deny.
CREATE TABLE agent_task_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  task_name text NOT NULL,
  argv jsonb NOT NULL,
  fingerprint text NOT NULL,
  description text NOT NULL DEFAULT '',
  secret_names text[] NOT NULL,
  egress_hosts text[] NOT NULL DEFAULT '{}',
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(connection_id, environment_id, task_name)
);
CREATE TABLE agent_task_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  task_name text NOT NULL,
  argv jsonb NOT NULL,
  fingerprint text NOT NULL,
  description text NOT NULL DEFAULT '',
  secret_names text[] NOT NULL,
  changed_files text[] NOT NULL DEFAULT '{}',
  egress_hosts text[] NOT NULL DEFAULT '{}',
  reason text NOT NULL
    CHECK(reason IN ('new','changed','new_secret','production','new_destination','unlock')),
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved_once','approved_always','denied','consumed','expired')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX IF NOT EXISTS agent_task_requests_env
  ON agent_task_requests(environment_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS agent_task_requests_open
  ON agent_task_requests(connection_id, environment_id, task_name, fingerprint)
  WHERE status IN ('pending','approved_once','denied');
CREATE TABLE vercel_installations (
  team_slug text,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  installation_id text NOT NULL UNIQUE,
  team_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vercel_projects (
  installation_id uuid NOT NULL REFERENCES vercel_installations(id) ON DELETE CASCADE,
  remote_project_id text NOT NULL,
  project_id uuid NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (installation_id, remote_project_id)
);

CREATE TABLE vercel_environments (
  conflict_key text,
  checked_at timestamptz,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES vercel_projects(project_id) ON DELETE CASCADE,
  environment_id uuid NOT NULL UNIQUE REFERENCES environments(id) ON DELETE CASCADE,
  target text NOT NULL CHECK (target IN ('production', 'preview', 'development')),
  enabled boolean NOT NULL DEFAULT false,
  redeploy boolean NOT NULL DEFAULT false,
  authorized_by uuid REFERENCES users(id) ON DELETE SET NULL,
  sealed_key bytea,
  key_version integer,
  encryption text,
  applied_revision bigint NOT NULL DEFAULT -1,
  synced_at timestamptz,
  deployment_id text,
  needs_redeploy boolean NOT NULL DEFAULT false,
  error text,
  UNIQUE (project_id, target)
);

CREATE TABLE vercel_variables (
  remote_updated text,
  imported boolean NOT NULL DEFAULT false,
  mapping_id uuid NOT NULL REFERENCES vercel_environments(id) ON DELETE CASCADE,
  key_name text NOT NULL,
  remote_id text NOT NULL,
  version_id uuid,
  PRIMARY KEY (mapping_id, key_name)
);

CREATE TABLE vercel_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mapping_id uuid NOT NULL REFERENCES vercel_environments(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  result text NOT NULL,
  detail text NOT NULL
);
CREATE INDEX vercel_runs_recent ON vercel_sync_runs(mapping_id, occurred_at DESC);
-- Secret proxy: a person opts one secret into proxy use for one agent
-- connection. The value is sealed to the proxy's public key (the private half
-- lives only in the API server's environment), so the agent never receives
-- it: Envi attaches it to an approved upstream request and returns only the
-- response. Policy is deny-by-default per host, method and path prefix.
CREATE TABLE agent_proxy_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  secret_name text NOT NULL,
  sealed_value bytea NOT NULL,
  version_id uuid,
  host text NOT NULL,
  methods text[] NOT NULL,
  path_prefix text NOT NULL DEFAULT '/',
  header_name text NOT NULL DEFAULT 'Authorization',
  header_template text NOT NULL DEFAULT 'Bearer {secret}',
  rate_per_minute integer NOT NULL DEFAULT 60 CHECK(rate_per_minute BETWEEN 1 AND 600),
  allow_production boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','auto','approved')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(connection_id, environment_id, secret_name, host, path_prefix)
);
CREATE TABLE agent_proxy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  secret_name text NOT NULL,
  host text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  reason text NOT NULL CHECK(reason IN ('new_destination','production')),
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved_once','approved_always','denied','consumed','expired')),
  sealed_value bytea,
  version_id uuid,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX agent_proxy_requests_env
  ON agent_proxy_requests(environment_id, status, created_at);
CREATE UNIQUE INDEX agent_proxy_requests_open
  ON agent_proxy_requests(connection_id, environment_id, secret_name, host, method, path)
  WHERE status IN ('pending','approved_once','denied');
CREATE TABLE agent_proxy_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  secret_name text NOT NULL,
  host text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  outcome text NOT NULL CHECK(outcome IN ('allowed','pending','denied','rate_limited','error')),
  status_code integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_proxy_receipts_env
  ON agent_proxy_receipts(environment_id, created_at DESC);

CREATE TABLE agent_egress_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  task_name text NOT NULL,
  host text NOT NULL,
  port integer NOT NULL CHECK(port BETWEEN 1 AND 65535),
  outcome text NOT NULL CHECK(outcome IN ('allowed','blocked')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_egress_receipts_env
  ON agent_egress_receipts(environment_id, created_at DESC);

-- Minted credentials: a manager opts one agent connection into a provider
-- (GitHub App or AWS role). Provider config is sealed to the same server key
-- as the secret proxy, so the long-lived credential leaves end-to-end
-- encryption only by explicit choice. The agent receives a short-lived
-- scoped credential; cards and receipts carry names and scopes, never values.
CREATE TABLE agent_mint_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('github','aws')),
  name text NOT NULL,
  sealed_config bytea NOT NULL,
  scope jsonb NOT NULL,
  max_ttl_seconds integer NOT NULL DEFAULT 3600 CHECK(max_ttl_seconds BETWEEN 60 AND 3600),
  allow_production boolean NOT NULL DEFAULT false,
  rate_per_minute integer NOT NULL DEFAULT 10 CHECK(rate_per_minute BETWEEN 1 AND 60),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(connection_id, environment_id, provider, name)
);
CREATE TABLE agent_mint_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid NOT NULL REFERENCES agent_mint_policies(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('github','aws')),
  name text NOT NULL,
  scope jsonb NOT NULL,
  scope_hash text NOT NULL,
  ttl_seconds integer NOT NULL CHECK(ttl_seconds BETWEEN 60 AND 3600),
  reason text NOT NULL CHECK(reason IN ('scope','production')),
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved_once','approved_always','denied','consumed','expired')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX agent_mint_requests_env
  ON agent_mint_requests(environment_id, status, created_at);
CREATE UNIQUE INDEX agent_mint_requests_open
  ON agent_mint_requests(connection_id, environment_id, provider, name, scope_hash)
  WHERE status IN ('pending','approved_once','denied');
CREATE TABLE agent_mints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid REFERENCES agent_mint_policies(id) ON DELETE SET NULL,
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('github','aws')),
  name text NOT NULL,
  scope jsonb NOT NULL,
  sealed_value bytea,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_mints_env
  ON agent_mints(environment_id, created_at DESC);
CREATE TABLE agent_mint_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  provider text NOT NULL,
  name text NOT NULL,
  scope jsonb NOT NULL DEFAULT '{}',
  outcome text NOT NULL CHECK(outcome IN ('minted','pending','denied','revoked','rate_limited','error')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_mint_receipts_env
  ON agent_mint_receipts(environment_id, created_at DESC);

CREATE TABLE agent_sessions (
  id uuid PRIMARY KEY,
  agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX agent_sessions_active ON agent_sessions(agent_id,seen_at DESC) WHERE ended_at IS NULL;

ALTER TABLE agent_requests
  ADD COLUMN session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE,
  ADD COLUMN environment_id uuid REFERENCES environments(id) ON DELETE CASCADE,
  ADD COLUMN connection_id uuid REFERENCES agent_connections(id) ON DELETE CASCADE,
  ADD COLUMN capability text,
  ADD COLUMN resource text,
  ADD COLUMN mapping_id uuid REFERENCES vercel_environments(id) ON DELETE CASCADE;
ALTER TABLE agent_task_requests ADD COLUMN session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE;
ALTER TABLE agent_proxy_requests ADD COLUMN session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE;
ALTER TABLE agent_mint_requests ADD COLUMN session_id uuid REFERENCES agent_sessions(id) ON DELETE CASCADE;
