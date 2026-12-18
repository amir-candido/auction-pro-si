ALTER TABLE auction_app.auction
  ADD COLUMN default_opening_bid_cents bigint CHECK (default_opening_bid_cents >= 0),
  ADD COLUMN default_bid_increment_cents bigint CHECK (default_bid_increment_cents > 0),
  ADD CONSTRAINT auction_bid_defaults_pair CHECK ((default_opening_bid_cents IS NULL) = (default_bid_increment_cents IS NULL));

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
  IF previous.default_opening_bid_cents IS NOT NULL AND
    (NULLIF(data->>'defaultOpeningBidCents', '') IS NULL OR NULLIF(data->>'defaultBidIncrementCents', '') IS NULL) THEN
    RAISE EXCEPTION 'auction bid defaults required' USING ERRCODE = '22023';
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
    default_opening_bid_cents = NULLIF(data->>'defaultOpeningBidCents', '')::bigint,
    default_bid_increment_cents = NULLIF(data->>'defaultBidIncrementCents', '')::bigint,
    terms_version = CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM NULLIF(data->>'terms', '')
      THEN previous.terms_version + 1 ELSE previous.terms_version END,
    version = version + 1 WHERE id = draft RETURNING * INTO updated;
  IF updated.status = 'published' THEN PERFORM auction_app.validate_publication_details(updated); END IF;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_terms, previous_terms_version)
    VALUES (draft, actor, 'edited',
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms END,
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms_version END);
  RETURN updated.version;
END $$;

CREATE OR REPLACE FUNCTION auction_app.create_draft_lot(draft uuid, lot_title text, lot_description text,
  opening_bid bigint, increment bigint) RETURNS TABLE(id uuid, number integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); lot_id uuid; lot_number integer;
  default_opening bigint; default_increment bigint;
BEGIN
  SELECT a.default_opening_bid_cents, a.default_bid_increment_cents INTO default_opening, default_increment
    FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  IF default_opening IS NULL OR default_increment IS NULL THEN
    RAISE EXCEPTION 'auction bid defaults required' USING ERRCODE = '22023';
  END IF;
  IF opening_bid IS DISTINCT FROM default_opening OR increment IS DISTINCT FROM default_increment THEN
    RAISE EXCEPTION 'auction bid defaults changed' USING ERRCODE = '40001';
  END IF;
  SELECT COALESCE(MAX(l.number), 0) + 1 INTO lot_number FROM auction_app.lot l WHERE l.auction_id = draft;
  INSERT INTO auction_app.lot (auction_id, number, title, description, opening_bid_cents, increment_cents)
    VALUES (draft, lot_number, lot_title, lot_description, default_opening, default_increment) RETURNING lot.id INTO lot_id;
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action) VALUES (lot_id, actor, 'created');
  RETURN QUERY SELECT lot_id, lot_number;
END $$;
