-- Only the restricted deletion function may remove audit and registrations for a never-published draft.
CREATE POLICY lot_audit_owner_draft_select ON auction_app.lot_audit FOR SELECT TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.lot l JOIN auction_app.auction a ON a.id = l.auction_id
    WHERE l.id = lot_audit.lot_id AND a.status = 'draft' AND a.published_at IS NULL));
CREATE POLICY lot_audit_owner_draft_delete ON auction_app.lot_audit FOR DELETE TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.lot l JOIN auction_app.auction a ON a.id = l.auction_id
    WHERE l.id = lot_audit.lot_id AND a.status = 'draft' AND a.published_at IS NULL));
CREATE POLICY registration_owner_draft_select ON auction_app.registration FOR SELECT TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.auction a WHERE a.id = registration.auction_id AND a.status = 'draft' AND a.published_at IS NULL));
CREATE POLICY registration_owner_draft_delete ON auction_app.registration FOR DELETE TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.auction a WHERE a.id = registration.auction_id AND a.status = 'draft' AND a.published_at IS NULL));

CREATE FUNCTION auction_app.delete_draft_with_images(draft uuid, expected_version integer) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE
  actor uuid := auction_app.lock_staff_actor();
  item auction_app.auction%ROWTYPE;
  image_keys text[];
BEGIN
  SELECT * INTO item FROM auction_app.auction WHERE id = draft FOR UPDATE;
  IF NOT FOUND OR item.status <> 'draft' OR item.published_at IS NOT NULL OR item.version IS DISTINCT FROM expected_version THEN
    RAISE EXCEPTION 'draft changed or unavailable' USING ERRCODE = '40001';
  END IF;
  SELECT COALESCE(array_agg(p.id::text), ARRAY[]::text[]) INTO image_keys
    FROM auction_app.lot_photo p JOIN auction_app.lot l ON l.id = p.lot_id WHERE l.auction_id = draft;
  IF item.featured_image_key IS NOT NULL THEN image_keys := array_append(image_keys, item.featured_image_key::text); END IF;
  DELETE FROM auction_app.lot_photo WHERE lot_id IN (SELECT id FROM auction_app.lot WHERE auction_id = draft);
  DELETE FROM auction_app.lot_audit WHERE lot_id IN (SELECT id FROM auction_app.lot WHERE auction_id = draft);
  DELETE FROM auction_app.lot WHERE auction_id = draft;
  DELETE FROM auction_app.registration WHERE auction_id = draft;
  DELETE FROM auction_app.publication_audit WHERE auction_id = draft;
  DELETE FROM auction_app.auction WHERE id = draft;
  RETURN image_keys;
EXCEPTION WHEN foreign_key_violation THEN
  RAISE EXCEPTION 'draft has related records' USING ERRCODE = '40001';
END $$;
REVOKE ALL ON FUNCTION auction_app.delete_draft_with_images(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.delete_draft_with_images(uuid, integer) TO staff_runtime;

CREATE OR REPLACE FUNCTION auction_app.delete_draft(draft uuid, expected_version integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
BEGIN
  PERFORM auction_app.delete_draft_with_images(draft, expected_version);
END $$;
