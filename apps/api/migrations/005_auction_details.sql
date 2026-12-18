ALTER TABLE auction_app.auction ADD COLUMN description text, ADD COLUMN closes_at timestamptz,
  ADD COLUMN collection_location text, ADD COLUMN collection_instructions text;
ALTER TABLE auction_app.auction ADD CONSTRAINT auction_close_after_start
  CHECK (closes_at IS NULL OR starts_at IS NULL OR closes_at > starts_at);
GRANT SELECT (description, closes_at, collection_location, collection_instructions)
  ON auction_app.auction TO public_read;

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
  IF updated.status = 'published' AND (
    updated.title IS NULL OR btrim(updated.title) = '' OR updated.terms IS NULL OR btrim(updated.terms) = ''
    OR updated.starts_at IS NULL OR updated.time_zone IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = updated.time_zone)
    OR updated.buyer_premium_percent IS NULL OR updated.buyer_premium_percent < 0 OR updated.buyer_premium_percent > 100
    OR updated.deposit_required IS NULL OR (updated.deposit_required AND (updated.deposit_amount_cents IS NULL OR updated.deposit_amount_cents <= 0))
    OR (NOT updated.deposit_required AND updated.deposit_amount_cents IS NOT NULL)
  ) THEN RAISE EXCEPTION 'auction details incomplete or invalid' USING ERRCODE = '22023'; END IF;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_terms, previous_terms_version)
    VALUES (draft, actor, 'edited',
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms END,
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms_version END);
  RETURN updated.version;
END $$;
