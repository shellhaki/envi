-- Set-password links show the default password once, on the page, instead of carrying it in the link.
--
-- password_sealed is the default password wrapped by a key derived from the link's token, which only the
-- email holds. Opening the link clears it. A nullable column, so this is safe while the API is serving.

ALTER TABLE password_setup_tokens ADD COLUMN IF NOT EXISTS password_sealed bytea;
