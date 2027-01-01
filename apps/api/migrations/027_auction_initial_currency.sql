CREATE FUNCTION auction_app.create_draft_with_currency(chosen_currency text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); draft uuid := pg_catalog.gen_random_uuid();
BEGIN
  IF chosen_currency IS NULL OR chosen_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'invalid currency' USING ERRCODE = '22023';
  END IF;
  INSERT INTO auction_app.auction (id, currency) VALUES (draft, chosen_currency);
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'created');
  RETURN draft;
END $$;
REVOKE ALL ON FUNCTION auction_app.create_draft_with_currency(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.create_draft_with_currency(text) TO staff_runtime;
