-- Sign in with Envi Auth: which Auth person each account belongs to. Empty until their first sign-in there.
-- Safe to run while the API is live, and more than once.
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_id uuid UNIQUE;
