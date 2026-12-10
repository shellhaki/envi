-- Account passwords for Envi Cloud: sign in with a password, then the emailed code.
--
-- The password never reaches the server. The device runs Argon2id over it with the salt and settings
-- stored here, and sends an "auth key" derived from the result; only SHA-256 of that auth key is stored.
-- Nullable columns, so safe while the API is serving; the old code never reads them.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_salt bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_key_hash bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS kdf_memory integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS kdf_passes integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS kdf_parallelism integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_set_at timestamptz;
