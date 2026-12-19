-- Replace Bachs with Paystack as the payment rail (2026-12-18). Envi keeps
-- its own invoice ledger; Paystack only moves the money (saved-authorization
-- charge + hosted checkout).
--
-- DEPLOY ORDER: apply this migration BEFORE deploying server code that reads
-- paystack_* columns. Bachs customer ids and saved cards do not port:
-- Paystack charges by the exact email an authorization was created with
-- plus the authorization code, both captured from the first successful
-- Paystack charge. Existing Team organizations keep their owner's email
-- so the next invoice still gets a hosted checkout to pay.

-- The email is not unique per organization (one person may own several),
-- so the old unique constraint on the customer id goes first.
ALTER TABLE billing_accounts DROP CONSTRAINT IF EXISTS billing_accounts_bachs_customer_id_key;

UPDATE billing_accounts ba SET bachs_customer_id = u.email
  FROM memberships m JOIN users u ON u.id = m.user_id AND m.role = 'owner'
 WHERE m.org_id = ba.org_id AND ba.bachs_customer_id IS NOT NULL;

ALTER TABLE billing_accounts RENAME COLUMN bachs_customer_id TO paystack_customer_email;
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS paystack_authorization_code text;

-- A Bachs-saved card has no Paystack authorization; clear the flag so
-- collection falls back to a hosted checkout, which re-saves the card.
UPDATE billing_accounts SET card_saved = false WHERE card_saved AND paystack_authorization_code IS NULL;

-- Envi's ledger never carried a provider invoice id under Paystack rails.
ALTER TABLE invoices DROP COLUMN IF EXISTS bachs_invoice_id;

ALTER TABLE payg_charges RENAME COLUMN bachs_charge_id TO paystack_charge_id;

CREATE TABLE paystack_events (
  id          text PRIMARY KEY,
  type        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
DROP TABLE IF EXISTS bachs_events;
