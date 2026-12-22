ALTER TABLE auction_app.auction ADD COLUMN featured_image_key uuid,
  ADD COLUMN featured_image_type text,
  ADD CONSTRAINT auction_featured_image_pair CHECK (
    (featured_image_key IS NULL AND featured_image_type IS NULL) OR
    (featured_image_key IS NOT NULL AND featured_image_type IS NOT NULL AND featured_image_type IN ('image/png', 'image/jpeg', 'image/webp'))
  );
GRANT SELECT (featured_image_key, featured_image_type) ON auction_app.auction TO public_read;

ALTER TABLE auction_app.publication_audit ADD COLUMN previous_image_key uuid,
  ADD COLUMN image_key uuid;

CREATE FUNCTION auction_app.set_auction_featured_image(
  target uuid, expected_version integer, new_key uuid, new_type text
) RETURNS TABLE(new_version integer, previous_key uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
BEGIN
  IF (new_key IS NULL) <> (new_type IS NULL) OR
    (new_type IS NOT NULL AND new_type NOT IN ('image/png', 'image/jpeg', 'image/webp')) THEN
    RAISE EXCEPTION 'invalid image' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO previous FROM auction_app.auction WHERE id = target FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  UPDATE auction_app.auction SET featured_image_key = new_key, featured_image_type = new_type,
    version = version + 1 WHERE id = target;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_image_key, image_key)
    VALUES (target, actor, 'featured_image_changed', previous.featured_image_key, new_key);
  RETURN QUERY SELECT previous.version + 1, previous.featured_image_key;
END $$;
REVOKE ALL ON FUNCTION auction_app.set_auction_featured_image(uuid, integer, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.set_auction_featured_image(uuid, integer, uuid, text) TO staff_runtime;
