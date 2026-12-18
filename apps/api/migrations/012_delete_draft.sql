-- The owner approved permanent deletion of never-published drafts and their publication audit.
-- The forced-RLS policies are limited to active staff and draft auction audit rows.
CREATE POLICY audit_owner_draft_select ON auction_app.publication_audit FOR SELECT TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.auction a
    WHERE a.id = publication_audit.auction_id AND a.status = 'draft' AND a.published_at IS NULL));
CREATE POLICY audit_owner_draft_delete ON auction_app.publication_audit FOR DELETE TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.auction a
    WHERE a.id = publication_audit.auction_id AND a.status = 'draft' AND a.published_at IS NULL));

CREATE FUNCTION auction_app.delete_draft(draft uuid, expected_version integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE
  actor uuid := auction_app.lock_staff_actor();
  item auction_app.auction%ROWTYPE;
BEGIN
  SELECT * INTO item FROM auction_app.auction WHERE id = draft FOR UPDATE;
  IF NOT FOUND OR item.status <> 'draft' OR item.published_at IS NOT NULL OR item.version IS DISTINCT FROM expected_version THEN
    RAISE EXCEPTION 'draft changed or unavailable' USING ERRCODE = '40001';
  END IF;
  DELETE FROM auction_app.publication_audit WHERE auction_id = draft;
  DELETE FROM auction_app.auction WHERE id = draft;
EXCEPTION WHEN foreign_key_violation THEN
  RAISE EXCEPTION 'draft has related records' USING ERRCODE = '40001';
END $$;
REVOKE ALL ON FUNCTION auction_app.delete_draft(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.delete_draft(uuid, integer) TO staff_runtime;
