-- Local encrypted-.env projects: kinds 'cloud' (secrets stored in Envi, as today)
-- and 'local' (Envi stores only a sealed file-encryption key; secret values stay
-- in git-committed .env.enc files the CLI encrypts/decrypts locally).
--
-- DEPLOY ORDER: apply BEFORE deploying server code that reads kind /
-- file_key_sealed. Existing projects default to 'cloud'.

ALTER TABLE projects ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'cloud' CHECK (kind IN ('cloud', 'local'));
ALTER TABLE projects ADD COLUMN IF NOT EXISTS file_key_sealed bytea;
