-- Set when Apple says a subscription period is over, so it stops counting at once
-- instead of after the 16 days allowed for late renewals. See src/iap-apple.ts.
ALTER TABLE iap_receipts ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;
