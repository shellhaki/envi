-- Onboarding: whether a user has finished the welcome screen.
--
-- New sign-ups land on /welcome (install the CLI, optionally add a payment
-- method for the free month) until they skip or finish it. The column stays
-- NULL for accounts created after this migration; every earlier row belongs
-- to someone who signed up before the welcome screen existed, so they count
-- as already onboarded and are never gated.
-- Safe to run while the API is serving: a nullable column takes no meaningful
-- lock, and the old code keeps working (it never selects the column).

ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarded_at timestamptz;
UPDATE users SET onboarded_at = now() WHERE onboarded_at IS NULL;
