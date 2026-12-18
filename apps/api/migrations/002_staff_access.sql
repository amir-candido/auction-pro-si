-- Staff membership is separate from a verified identity and account activity.
CREATE TABLE auction_app.staff_account (
  account_id uuid PRIMARY KEY REFERENCES auction_app.account(id)
);
ALTER TABLE auction_app.staff_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.staff_account FORCE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA auction_app TO staff_runtime;
GRANT SELECT (provider, pool, subject, account_id) ON auction_app.account_identity TO staff_runtime;
GRANT SELECT (id, is_active) ON auction_app.account TO staff_runtime;
GRANT SELECT (account_id) ON auction_app.staff_account TO staff_runtime;

CREATE POLICY staff_identity_for_context ON auction_app.account_identity FOR SELECT TO staff_runtime USING (
  provider = NULLIF(pg_catalog.current_setting('auctionpro.provider', true), '')
  AND pool = NULLIF(pg_catalog.current_setting('auctionpro.pool', true), '')
  AND subject = NULLIF(pg_catalog.current_setting('auctionpro.subject', true), '')
);
CREATE POLICY staff_active_account_for_context ON auction_app.account FOR SELECT TO staff_runtime USING (
  is_active AND EXISTS (SELECT 1 FROM auction_app.account_identity AS identity
    WHERE identity.account_id = account.id)
);
CREATE POLICY staff_membership_for_context ON auction_app.staff_account FOR SELECT TO staff_runtime USING (
  EXISTS (SELECT 1 FROM auction_app.account AS active_account
    WHERE active_account.id = staff_account.account_id)
);
