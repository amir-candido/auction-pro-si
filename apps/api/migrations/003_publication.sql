ALTER TABLE auction_app.auction ADD COLUMN status text NOT NULL DEFAULT 'draft'
  CHECK (status IN ('draft', 'published'));
ALTER TABLE auction_app.auction ADD COLUMN title text, ADD COLUMN starts_at timestamptz,
  ADD COLUMN time_zone text, ADD COLUMN terms text, ADD COLUMN terms_version integer,
  ADD COLUMN currency text NOT NULL DEFAULT 'CAD' CHECK (currency = 'CAD'),
  ADD COLUMN buyer_premium_percent numeric(7,4), ADD COLUMN deposit_required boolean,
  ADD COLUMN deposit_amount_cents bigint, ADD COLUMN version integer NOT NULL DEFAULT 0,
  ADD COLUMN published_at timestamptz;
ALTER TABLE auction_app.auction ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.auction FORCE ROW LEVEL SECURITY;
CREATE POLICY auction_owner_access ON auction_app.auction TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.staff_account))
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account));
CREATE POLICY auction_public_read ON auction_app.auction FOR SELECT TO public_read USING (status = 'published');
GRANT USAGE ON SCHEMA auction_app TO public_read;
GRANT SELECT (id, status, title, starts_at, time_zone, terms, terms_version, currency,
  buyer_premium_percent, deposit_required, deposit_amount_cents, published_at) ON auction_app.auction TO public_read;
GRANT SELECT ON auction_app.auction TO staff_runtime;
CREATE POLICY auction_staff_read ON auction_app.auction FOR SELECT TO staff_runtime USING (
  EXISTS (SELECT 1 FROM auction_app.staff_account)
);

-- The non-login owner is subject to forced RLS. Only the fixed, reviewed functions
-- below can use its policies through a runtime connection.
CREATE POLICY owner_identity ON auction_app.account_identity FOR SELECT TO auction_owner USING (
  provider = NULLIF(pg_catalog.current_setting('auctionpro.provider', true), '')
  AND pool = NULLIF(pg_catalog.current_setting('auctionpro.pool', true), '')
  AND subject = NULLIF(pg_catalog.current_setting('auctionpro.subject', true), '')
);
CREATE POLICY owner_account ON auction_app.account FOR SELECT TO auction_owner USING (
  is_active AND EXISTS (SELECT 1 FROM auction_app.account_identity i WHERE i.account_id = account.id)
);
CREATE POLICY owner_account_lock ON auction_app.account FOR UPDATE TO auction_owner USING (
  is_active AND EXISTS (SELECT 1 FROM auction_app.account_identity i WHERE i.account_id = account.id)
) WITH CHECK (is_active AND EXISTS (SELECT 1 FROM auction_app.account_identity i WHERE i.account_id = account.id));
CREATE POLICY owner_staff ON auction_app.staff_account FOR SELECT TO auction_owner USING (
  EXISTS (SELECT 1 FROM auction_app.account a WHERE a.id = staff_account.account_id)
);

CREATE TABLE auction_app.publication_audit (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES auction_app.auction(id),
  actor_id uuid NOT NULL REFERENCES auction_app.account(id),
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp()
);
ALTER TABLE auction_app.publication_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.publication_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_owner_insert ON auction_app.publication_audit FOR INSERT TO auction_owner WITH CHECK (
  EXISTS (SELECT 1 FROM auction_app.staff_account s WHERE s.account_id = publication_audit.actor_id)
);

CREATE FUNCTION auction_app.lock_staff_actor() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid;
BEGIN
  SELECT a.id INTO actor FROM auction_app.account AS a
  JOIN auction_app.staff_account AS s ON s.account_id = a.id
  JOIN auction_app.account_identity AS i ON i.account_id = a.id
  WHERE a.is_active AND i.provider = NULLIF(pg_catalog.current_setting('auctionpro.provider', true), '')
    AND i.pool = NULLIF(pg_catalog.current_setting('auctionpro.pool', true), '')
    AND i.subject = NULLIF(pg_catalog.current_setting('auctionpro.subject', true), '')
  FOR SHARE OF a;
  IF actor IS NULL THEN RAISE EXCEPTION 'staff access denied' USING ERRCODE = '42501'; END IF;
  RETURN actor;
END $$;
REVOKE ALL ON FUNCTION auction_app.lock_staff_actor() FROM PUBLIC;

CREATE FUNCTION auction_app.create_draft() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); draft uuid := pg_catalog.gen_random_uuid();
BEGIN
  INSERT INTO auction_app.auction (id) VALUES (draft);
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'created');
  RETURN draft;
END $$;
REVOKE ALL ON FUNCTION auction_app.create_draft() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.create_draft() TO staff_runtime;

CREATE FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); new_version integer;
BEGIN
  IF (NULLIF(data->>'startsAt', '') IS NOT NULL AND data->>'startsAt' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$')
    OR (NULLIF(data->>'buyerPremiumPercent', '') IS NOT NULL AND data->>'buyerPremiumPercent' !~ '^[0-9]+(\.[0-9]{1,4})?$') THEN
    RAISE EXCEPTION 'invalid draft details' USING ERRCODE = '22023';
  END IF;
  UPDATE auction_app.auction SET title = NULLIF(data->>'title', ''),
    starts_at = NULLIF(data->>'startsAt', '')::timestamptz,
    time_zone = NULLIF(data->>'timeZone', ''), terms = NULLIF(data->>'terms', ''),
    buyer_premium_percent = NULLIF(data->>'buyerPremiumPercent', '')::numeric,
    deposit_required = NULLIF(data->>'depositRequired', '')::boolean,
    deposit_amount_cents = NULLIF(data->>'depositAmountCents', '')::bigint,
    version = version + 1
  WHERE id = draft AND status = 'draft' AND version = expected_version RETURNING version INTO new_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft changed or unavailable' USING ERRCODE = '40001'; END IF;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'edited');
  RETURN new_version;
END $$;
REVOKE ALL ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) TO staff_runtime;

CREATE FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); item auction_app.auction%ROWTYPE;
BEGIN
  SELECT * INTO item FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR item.status <> 'draft' OR item.version <> expected_version THEN
    RAISE EXCEPTION 'draft changed or unavailable' USING ERRCODE = '40001';
  END IF;
  IF item.title IS NULL OR btrim(item.title) = '' OR item.terms IS NULL OR btrim(item.terms) = ''
    OR item.starts_at IS NULL OR item.starts_at <= clock_timestamp()
    OR item.time_zone IS NULL OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = item.time_zone)
    OR item.buyer_premium_percent IS NULL OR item.buyer_premium_percent < 0 OR item.buyer_premium_percent > 100
    OR item.deposit_required IS NULL OR (item.deposit_required AND (item.deposit_amount_cents IS NULL OR item.deposit_amount_cents <= 0))
    OR (NOT item.deposit_required AND item.deposit_amount_cents IS NOT NULL) THEN
    RAISE EXCEPTION 'publication details incomplete or invalid' USING ERRCODE = '22023';
  END IF;
  UPDATE auction_app.auction SET status = 'published', terms_version = 1,
    published_at = clock_timestamp(), version = version + 1 WHERE id = draft;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'published');
  RETURN item.version + 1;
END $$;
REVOKE ALL ON FUNCTION auction_app.publish_draft(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.publish_draft(uuid, integer) TO staff_runtime;
