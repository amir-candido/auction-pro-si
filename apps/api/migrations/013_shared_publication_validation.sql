-- Shared rules apply both when publishing and when editing a published auction.
CREATE FUNCTION auction_app.validate_publication_details(item auction_app.auction) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, auction_app AS $$
BEGIN
  IF item.title IS NULL OR btrim(item.title) = '' OR item.terms IS NULL OR btrim(item.terms) = ''
    OR item.starts_at IS NULL OR item.time_zone IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = item.time_zone)
    OR item.buyer_premium_percent IS NULL OR item.buyer_premium_percent < 0 OR item.buyer_premium_percent > 100
    OR item.deposit_required IS NULL OR (item.deposit_required AND (item.deposit_amount_cents IS NULL OR item.deposit_amount_cents <= 0))
    OR (NOT item.deposit_required AND item.deposit_amount_cents IS NOT NULL) THEN
    RAISE EXCEPTION 'auction details incomplete or invalid' USING ERRCODE = '22023';
  END IF;
END $$;
REVOKE ALL ON FUNCTION auction_app.validate_publication_details(auction_app.auction) FROM PUBLIC;

CREATE OR REPLACE FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
  updated auction_app.auction%ROWTYPE;
BEGIN
  IF (NULLIF(data->>'closesAt', '') IS NOT NULL AND data->>'closesAt' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$')
    OR (NULLIF(data->>'startsAt', '') IS NOT NULL AND data->>'startsAt' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$')
    OR (NULLIF(data->>'buyerPremiumPercent', '') IS NOT NULL AND data->>'buyerPremiumPercent' !~ '^[0-9]+(\.[0-9]{1,4})?$') THEN
    RAISE EXCEPTION 'invalid auction details' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO previous FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  UPDATE auction_app.auction SET description = NULLIF(data->>'description', ''),
    closes_at = NULLIF(data->>'closesAt', '')::timestamptz,
    collection_location = NULLIF(data->>'collectionLocation', ''),
    collection_instructions = NULLIF(data->>'collectionInstructions', ''), title = NULLIF(data->>'title', ''),
    starts_at = NULLIF(data->>'startsAt', '')::timestamptz,
    time_zone = NULLIF(data->>'timeZone', ''), terms = NULLIF(data->>'terms', ''),
    buyer_premium_percent = NULLIF(data->>'buyerPremiumPercent', '')::numeric,
    deposit_required = NULLIF(data->>'depositRequired', '')::boolean,
    deposit_amount_cents = NULLIF(data->>'depositAmountCents', '')::bigint,
    terms_version = CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM NULLIF(data->>'terms', '')
      THEN previous.terms_version + 1 ELSE previous.terms_version END,
    version = version + 1 WHERE id = draft RETURNING * INTO updated;
  IF updated.status = 'published' THEN
    PERFORM auction_app.validate_publication_details(updated);
  END IF;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_terms, previous_terms_version)
    VALUES (draft, actor, 'edited',
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms END,
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms_version END);
  RETURN updated.version;
END $$;

CREATE OR REPLACE FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); item auction_app.auction%ROWTYPE;
BEGIN
  SELECT * INTO item FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR item.status <> 'draft' OR item.version <> expected_version THEN
    RAISE EXCEPTION 'draft changed or unavailable' USING ERRCODE = '40001';
  END IF;
  PERFORM auction_app.validate_publication_details(item);
  IF item.starts_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'publication details incomplete or invalid' USING ERRCODE = '22023';
  END IF;
  UPDATE auction_app.auction SET status = 'published', terms_version = 1,
    published_at = clock_timestamp(), version = version + 1 WHERE id = draft;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'published');
  RETURN item.version + 1;
END $$;
