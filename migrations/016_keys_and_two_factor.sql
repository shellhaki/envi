-- Envelope encryption and two-step sign-in.
--
-- Each person gets an X25519 key pair; the private half is stored wrapped by a key from their password
-- (and a second copy by their recovery key). Each environment, and each project's key-value store, gets
-- its own data key, stored only as envelopes: sealed to a person's public key, wrapped for a service
-- token, or (until cutover) wrapped with the old server key as escrow. Sessions, API keys and device
-- sign-ins carry the person's private key wrapped by a key derived from their token, so a copy of the
-- database alone opens nothing.
--
-- Also: TOTP two-factor sign-in, recovery codes, remembered devices and set-password links.
-- Every change adds a table, a nullable column or a column with a constant default, so this is safe
-- while the API is serving; the old code ignores all of it.

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_is_default boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_sealed bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_sealed bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS remember_devices boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS user_keys (
  user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  public_key          bytea NOT NULL,
  private_by_password bytea NOT NULL,
  private_by_recovery bytea,
  created_at          timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE environments ADD COLUMN IF NOT EXISTS encryption text NOT NULL DEFAULT 'master' CHECK (encryption IN ('master', 'dek'));
ALTER TABLE environments ADD COLUMN IF NOT EXISTS key_version integer NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS kv_encryption text NOT NULL DEFAULT 'master' CHECK (kv_encryption IN ('master', 'dek'));
ALTER TABLE projects ADD COLUMN IF NOT EXISTS kv_key_version integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS key_envelopes (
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
CREATE UNIQUE INDEX IF NOT EXISTS key_envelopes_recipient_idx ON key_envelopes (
  coalesce(environment_id, project_id), key_version,
  coalesce(user_id, api_token_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
CREATE INDEX IF NOT EXISTS key_envelopes_user_idx ON key_envelopes(user_id) WHERE user_id IS NOT NULL;

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_key_by_access bytea;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_key_by_refresh bytea;
ALTER TABLE api_tokens ADD COLUMN IF NOT EXISTS user_key_wrapped bytea;
ALTER TABLE device_authorizations ADD COLUMN IF NOT EXISTS device_public_key bytea;
ALTER TABLE device_authorizations ADD COLUMN IF NOT EXISTS user_key_sealed bytea;

CREATE TABLE IF NOT EXISTS recovery_codes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  bytea NOT NULL UNIQUE,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recovery_codes_user_idx ON recovery_codes(user_id);

CREATE TABLE IF NOT EXISTS trusted_devices (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trusted_devices_user_idx ON trusted_devices(user_id);

CREATE TABLE IF NOT EXISTS password_setup_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  fresh_keys boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_setup_tokens_user_idx ON password_setup_tokens(user_id);

CREATE TABLE IF NOT EXISTS encryption_state (
  id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  phase      text NOT NULL DEFAULT 'master' CHECK (phase IN ('master', 'escrow', 'keys')),
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO encryption_state (id, phase) VALUES (1, 'master') ON CONFLICT (id) DO NOTHING;
