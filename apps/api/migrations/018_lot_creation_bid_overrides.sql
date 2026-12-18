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
  SELECT COALESCE(MAX(l.number), 0) + 1 INTO lot_number FROM auction_app.lot l WHERE l.auction_id = draft;
  INSERT INTO auction_app.lot (auction_id, number, title, description, opening_bid_cents, increment_cents)
    VALUES (draft, lot_number, lot_title, lot_description, opening_bid, increment) RETURNING lot.id INTO lot_id;
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action) VALUES (lot_id, actor, 'created');
  RETURN QUERY SELECT lot_id, lot_number;
END $$;
