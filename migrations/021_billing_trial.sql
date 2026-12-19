-- Trial billing: saving a card starts one free month of Team, then charges the card.
ALTER TABLE billing_accounts
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;
