ALTER TABLE auction_app.auction ADD COLUMN seller_id uuid REFERENCES auction_app.seller(id);
ALTER TABLE auction_app.publication_audit ADD COLUMN previous_seller_id uuid REFERENCES auction_app.seller(id),
  ADD COLUMN seller_id uuid REFERENCES auction_app.seller(id);

ALTER FUNCTION auction_app.save_draft(uuid, integer, jsonb) RENAME TO save_auction_details;
REVOKE ALL ON FUNCTION auction_app.save_auction_details(uuid, integer, jsonb) FROM staff_runtime, PUBLIC;
CREATE FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
  selected uuid; new_version integer;
BEGIN
  SELECT * INTO previous FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  selected := CASE WHEN data ? 'sellerId' THEN NULLIF(data->>'sellerId', '')::uuid ELSE previous.seller_id END;
  IF previous.status = 'published' AND selected IS DISTINCT FROM previous.seller_id THEN
    RAISE EXCEPTION 'seller change unavailable' USING ERRCODE = '40001';
  END IF;
  IF selected IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auction_app.seller WHERE id = selected) THEN
    RAISE EXCEPTION 'seller unavailable' USING ERRCODE = '22023';
  END IF;
  new_version := auction_app.save_auction_details(draft, expected_version, data);
  IF selected IS DISTINCT FROM previous.seller_id THEN
    UPDATE auction_app.auction SET seller_id = selected WHERE id = draft;
    INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_seller_id, seller_id)
      VALUES (draft, actor, 'seller_changed', previous.seller_id, selected);
  END IF;
  RETURN new_version;
END $$;
REVOKE ALL ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) TO staff_runtime;

CREATE OR REPLACE FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); item auction_app.auction%ROWTYPE;
BEGIN
  SELECT * INTO item FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR item.status <> 'draft' OR item.version <> expected_version THEN
    RAISE EXCEPTION 'draft changed or unavailable' USING ERRCODE = '40001';
  END IF;
  PERFORM auction_app.validate_publication_details(item);
  IF item.starts_at <= clock_timestamp() OR item.seller_id IS NULL THEN
    RAISE EXCEPTION 'publication details incomplete or invalid' USING ERRCODE = '22023';
  END IF;
  UPDATE auction_app.auction SET status = 'published', terms_version = 1,
    published_at = clock_timestamp(), version = version + 1 WHERE id = draft;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'published');
  RETURN item.version + 1;
END $$;
