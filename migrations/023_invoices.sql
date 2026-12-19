-- Monthly Team invoices at Bachs: one per organization per period.
--
-- DEPLOY ORDER: apply this migration BEFORE deploying server code that
-- writes the invoices table (services/invoices.ts). The old code does not
-- read it, so existing organizations are unaffected.

-- One row per organization per monthly Team period. The invoice is created at
-- Bachs, where the customer pays by whatever method Bachs offers; paying it
-- (invoice.paid) is what activates or renews Team for the next period.
-- Amounts are integer minor units; a decimal string exists only at the
-- Bachs boundary.
CREATE TABLE invoices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number           text NOT NULL UNIQUE,
  currency         text NOT NULL CHECK (currency IN ('USD', 'NGN')),
  amount_minor     integer NOT NULL CHECK (amount_minor >= 0),
  --   open   — created at Bachs, awaiting payment
  --   paid   — invoice.paid applied; the period it bought is active
  --   failed — a collection attempt failed (invoice.payment_failed); Bachs
  --            may still collect it, and a later invoice.paid settles it
  --   void   — cancelled before payment
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'failed', 'void')),
  bachs_invoice_id text UNIQUE,
  hosted_url       text,
  period_start     timestamptz NOT NULL,
  period_end       timestamptz NOT NULL CHECK (period_end > period_start),
  due_at           timestamptz,
  paid_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, period_start)
);
