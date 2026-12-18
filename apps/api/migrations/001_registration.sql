-- Run as the non-login schema owner through the migration role.
CREATE SCHEMA auction_app;
REVOKE ALL ON SCHEMA auction_app FROM PUBLIC;
CREATE TABLE auction_app.account (id uuid PRIMARY KEY, is_active boolean NOT NULL);
CREATE TABLE auction_app.account_identity (
  provider text COLLATE "C" NOT NULL CHECK (provider = 'cognito'),
  pool text COLLATE "C" NOT NULL CHECK (pool ~ '[^[:space:]]'),
  subject text COLLATE "C" NOT NULL CHECK (subject ~ '[^[:space:]]'),
  account_id uuid NOT NULL REFERENCES auction_app.account(id),
  PRIMARY KEY (provider, pool, subject)
);
CREATE INDEX account_identity_account_id_idx ON auction_app.account_identity (account_id);
CREATE TABLE auction_app.auction (id uuid PRIMARY KEY);
CREATE TABLE auction_app.registration (
  id uuid PRIMARY KEY,
  bidder_account_id uuid NOT NULL REFERENCES auction_app.account(id),
  auction_id uuid NOT NULL REFERENCES auction_app.auction(id),
  review_status text NOT NULL CHECK (review_status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  missing_requirements text[],
  next_action text,
  UNIQUE (bidder_account_id, auction_id),
  CHECK (CASE WHEN review_status = 'rejected'
    THEN rejection_reason IS NOT NULL AND rejection_reason ~ '[^[:space:]]'
    ELSE rejection_reason IS NULL END)
);
CREATE INDEX registration_auction_id_idx ON auction_app.registration (auction_id);
ALTER TABLE auction_app.account_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account_identity FORCE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account FORCE ROW LEVEL SECURITY;
ALTER TABLE auction_app.registration ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.registration FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA auction_app TO bidder_read;
GRANT SELECT (provider, pool, subject, account_id) ON auction_app.account_identity TO bidder_read;
GRANT SELECT (id, is_active) ON auction_app.account TO bidder_read;
GRANT SELECT (id, bidder_account_id, review_status, rejection_reason, missing_requirements, next_action)
  ON auction_app.registration TO bidder_read;
CREATE POLICY identity_for_context ON auction_app.account_identity FOR SELECT TO bidder_read USING (
  provider = NULLIF(pg_catalog.current_setting('auctionpro.provider', true), '')
  AND pool = NULLIF(pg_catalog.current_setting('auctionpro.pool', true), '')
  AND subject = NULLIF(pg_catalog.current_setting('auctionpro.subject', true), '')
);
CREATE POLICY active_account_for_context ON auction_app.account FOR SELECT TO bidder_read USING (
  is_active AND EXISTS (SELECT 1 FROM auction_app.account_identity AS identity
    WHERE identity.account_id = account.id)
);
CREATE POLICY registration_for_owner ON auction_app.registration FOR SELECT TO bidder_read USING (
  EXISTS (SELECT 1 FROM auction_app.account AS active_account
    WHERE active_account.id = registration.bidder_account_id)
);
