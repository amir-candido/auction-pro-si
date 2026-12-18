CREATE FUNCTION auction_app.edit_draft_lot(draft uuid, target_lot uuid, expected_version integer, lot_title text,
  lot_description text, opening_bid bigint, increment bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor();
BEGIN
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  UPDATE auction_app.lot SET title = lot_title, description = lot_description,
    opening_bid_cents = opening_bid, increment_cents = increment, version = version + 1
    WHERE id = target_lot AND auction_id = draft AND version = expected_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot unavailable' USING ERRCODE = '40001'; END IF;
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action) VALUES (target_lot, actor, 'edited');
END $$;
REVOKE ALL ON FUNCTION auction_app.edit_draft_lot(uuid, uuid, integer, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.edit_draft_lot(uuid, uuid, integer, text, text, bigint, bigint) TO staff_runtime;
