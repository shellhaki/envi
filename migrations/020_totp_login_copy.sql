-- Passwordless sign-in verifies authenticator codes without the account key, so the confirmed TOTP
-- secret is also kept sealed to the server key (used only to check codes at sign-in).
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS totp_login_sealed bytea;
