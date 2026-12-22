CREATE TABLE auction_app.lot_photo (
  id uuid PRIMARY KEY,
  lot_id uuid NOT NULL REFERENCES auction_app.lot(id),
  image_type text NOT NULL CHECK (image_type IN ('image/png', 'image/jpeg', 'image/webp')),
  ordinal integer NOT NULL CHECK (ordinal > 0),
  UNIQUE (lot_id, ordinal) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE auction_app.lot_photo ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.lot_photo FORCE ROW LEVEL SECURITY;
CREATE POLICY lot_photo_owner ON auction_app.lot_photo TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.staff_account))
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account));
ALTER TABLE auction_app.lot_audit ADD COLUMN photo_id uuid, ADD COLUMN previous_photo_ordinal integer, ADD COLUMN photo_ordinal integer;

CREATE FUNCTION auction_app.add_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, content_type text)
RETURNS TABLE(new_version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); next_position integer;
BEGIN
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  UPDATE auction_app.lot SET version = version + 1 WHERE id = target AND auction_id = draft AND version = expected;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot changed or unavailable' USING ERRCODE = '40001'; END IF;
  SELECT COALESCE(MAX(ordinal), 0) + 1 INTO next_position FROM auction_app.lot_photo WHERE lot_id = target;
  INSERT INTO auction_app.lot_photo (id, lot_id, image_type, ordinal) VALUES (photo, target, content_type, next_position);
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action, photo_id, photo_ordinal) VALUES (target, actor, 'photo_added', photo, next_position);
  RETURN QUERY SELECT expected + 1;
END $$;
REVOKE ALL ON FUNCTION auction_app.add_draft_lot_photo(uuid, uuid, integer, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.add_draft_lot_photo(uuid, uuid, integer, uuid, text) TO staff_runtime;

CREATE FUNCTION auction_app.list_draft_lot_photos(draft uuid, target uuid)
RETURNS TABLE(id uuid, image_type text, ordinal integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
BEGIN
  PERFORM auction_app.lock_staff_actor();
  PERFORM 1 FROM auction_app.auction a JOIN auction_app.lot l ON l.auction_id = a.id
    WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 AND l.id = target;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft lot unavailable' USING ERRCODE = '40001'; END IF;
  RETURN QUERY SELECT p.id, p.image_type, p.ordinal FROM auction_app.lot_photo p WHERE p.lot_id = target ORDER BY p.ordinal;
END $$;
REVOKE ALL ON FUNCTION auction_app.list_draft_lot_photos(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.list_draft_lot_photos(uuid, uuid) TO staff_runtime;

CREATE FUNCTION auction_app.move_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, direction integer)
RETURNS TABLE(new_version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); current_position integer; neighbor uuid;
BEGIN
  IF direction NOT IN (-1, 1) THEN RAISE EXCEPTION 'invalid direction' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  UPDATE auction_app.lot SET version = version + 1 WHERE id = target AND auction_id = draft AND version = expected;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot changed or unavailable' USING ERRCODE = '40001'; END IF;
  SELECT ordinal INTO current_position FROM auction_app.lot_photo WHERE id = photo AND lot_id = target;
  SELECT id INTO neighbor FROM auction_app.lot_photo WHERE lot_id = target AND ordinal = current_position + direction;
  IF neighbor IS NULL THEN RAISE EXCEPTION 'photo unavailable' USING ERRCODE = '40001'; END IF;
  UPDATE auction_app.lot_photo SET ordinal = CASE WHEN id = photo THEN current_position + direction ELSE current_position END
    WHERE id IN (photo, neighbor);
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action, photo_id, previous_photo_ordinal, photo_ordinal) VALUES (target, actor, 'photo_moved', photo, current_position, current_position + direction);
  RETURN QUERY SELECT expected + 1;
END $$;
REVOKE ALL ON FUNCTION auction_app.move_draft_lot_photo(uuid, uuid, integer, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.move_draft_lot_photo(uuid, uuid, integer, uuid, integer) TO staff_runtime;

CREATE FUNCTION auction_app.remove_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid)
RETURNS TABLE(new_version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); old_position integer;
BEGIN
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  UPDATE auction_app.lot SET version = version + 1 WHERE id = target AND auction_id = draft AND version = expected;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot changed or unavailable' USING ERRCODE = '40001'; END IF;
  DELETE FROM auction_app.lot_photo WHERE id = photo AND lot_id = target RETURNING ordinal INTO old_position;
  IF NOT FOUND THEN RAISE EXCEPTION 'photo unavailable' USING ERRCODE = '40001'; END IF;
  UPDATE auction_app.lot_photo SET ordinal = ordinal - 1 WHERE lot_id = target AND ordinal > old_position;
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action, photo_id, previous_photo_ordinal) VALUES (target, actor, 'photo_removed', photo, old_position);
  RETURN QUERY SELECT expected + 1;
END $$;
REVOKE ALL ON FUNCTION auction_app.remove_draft_lot_photo(uuid, uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.remove_draft_lot_photo(uuid, uuid, integer, uuid) TO staff_runtime;
