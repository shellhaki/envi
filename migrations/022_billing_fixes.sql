-- Billing fixes: one trial per organization, bounded Team conversion retries,
-- and a claimable inserted state for pay-as-you-go charges.
--
-- DEPLOY ORDER: apply this migration BEFORE deploying the server code that
-- uses trial_used / conversion_attempts / the 'pending' charge status. The
-- new code errors against the old schema (unknown columns, check violation).

ALTER TABLE billing_accounts
  ADD COLUMN IF NOT EXISTS trial_used boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS conversion_attempts integer NOT NULL DEFAULT 0;

-- Organizations mid-trial when this runs have already used theirs.
UPDATE billing_accounts SET trial_used = true
 WHERE trial_ends_at IS NOT NULL OR subscription_status = 'trialing';

ALTER TABLE payg_charges DROP CONSTRAINT IF EXISTS payg_charges_status_check;
ALTER TABLE payg_charges ADD CONSTRAINT payg_charges_status_check
  CHECK (status IN ('carried', 'pending', 'processing', 'succeeded', 'failed', 'settled'));
