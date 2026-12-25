-- Coupons give a workspace free months of Team. Envi's admins make them, and each works once.
CREATE TABLE IF NOT EXISTS coupons (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  months       integer NOT NULL CHECK (months BETWEEN 1 AND 5),
  sent_to      text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  redeemed_at  timestamptz,
  redeemed_org uuid REFERENCES organizations(id) ON DELETE SET NULL
);
