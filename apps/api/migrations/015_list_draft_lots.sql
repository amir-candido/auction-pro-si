CREATE FUNCTION auction_app.list_draft_lots(draft uuid)
RETURNS TABLE(id uuid, number integer, version integer, title text, description text, opening_bid_cents bigint, increment_cents bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
BEGIN
  PERFORM auction_app.lock_staff_actor();
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  RETURN QUERY SELECT l.id, l.number, l.version, l.title, l.description, l.opening_bid_cents, l.increment_cents
    FROM auction_app.lot l WHERE l.auction_id = draft ORDER BY l.number;
END $$;
REVOKE ALL ON FUNCTION auction_app.list_draft_lots(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.list_draft_lots(uuid) TO staff_runtime;
