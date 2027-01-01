ALTER TABLE auction_app.auction ADD COLUMN closing_type text,
  ADD COLUMN closing_scope text,
  ADD CONSTRAINT auction_closing_type_check CHECK (coalesce((
    (closing_type IS NULL AND closing_scope IS NULL)
    OR (closing_type = 'hard' AND closing_scope IS NULL AND soft_close_window_seconds IS NULL AND soft_close_duration_seconds IS NULL AND soft_close_cap IS NULL)
    OR (closing_type = 'soft' AND closing_scope IN ('auction', 'lot'))
  ), false));

ALTER FUNCTION auction_app.save_draft(uuid, integer, jsonb) RENAME TO save_auction_with_soft_close;
REVOKE ALL ON FUNCTION auction_app.save_auction_with_soft_close(uuid, integer, jsonb) FROM staff_runtime, PUBLIC;
CREATE FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
  next_type text; next_scope text; new_version integer;
BEGIN
  SELECT * INTO previous FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  next_type := CASE WHEN data ? 'closingType' THEN data->>'closingType' ELSE previous.closing_type END;
  next_scope := CASE WHEN data ? 'closingScope' THEN data->>'closingScope' ELSE previous.closing_scope END;
  IF previous.status = 'published' AND previous.starts_at <= clock_timestamp() AND
    (next_type, next_scope) IS DISTINCT FROM (previous.closing_type, previous.closing_scope) THEN
    RAISE EXCEPTION 'closing rules cannot be changed after opening' USING ERRCODE = '40001';
  END IF;
  IF previous.closing_type = 'hard' AND next_type = 'soft' THEN
    UPDATE auction_app.auction SET closing_type = next_type, closing_scope = next_scope WHERE id = draft;
  END IF;
  new_version := auction_app.save_auction_with_soft_close(draft, expected_version, data);
  IF previous.status = 'published' AND previous.starts_at <= clock_timestamp() AND
    (next_type, next_scope) IS DISTINCT FROM (previous.closing_type, previous.closing_scope) THEN
    RAISE EXCEPTION 'closing rules cannot be changed after opening' USING ERRCODE = '40001';
  END IF;
  IF (next_type, next_scope) IS DISTINCT FROM (previous.closing_type, previous.closing_scope) THEN
    UPDATE auction_app.auction SET closing_type = next_type, closing_scope = next_scope WHERE id = draft;
    INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_soft_close, soft_close)
      VALUES (draft, actor, 'closing_mode_changed',
        jsonb_build_object('type', previous.closing_type, 'scope', previous.closing_scope),
        jsonb_build_object('type', next_type, 'scope', next_scope));
  END IF;
  RETURN new_version;
END $$;
REVOKE ALL ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) TO staff_runtime;
