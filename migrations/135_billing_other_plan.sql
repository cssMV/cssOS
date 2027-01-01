-- The plan a member already had from elsewhere (web, admin) while a higher Apple plan is on.
-- It comes back when the Apple plan ends. See src/iap-apple.ts.
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS other_tier TEXT;
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS other_source TEXT;
