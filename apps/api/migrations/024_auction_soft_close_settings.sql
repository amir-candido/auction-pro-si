ALTER TABLE auction_app.auction
  ADD COLUMN soft_close_window_seconds text,
  ADD COLUMN soft_close_duration_seconds text,
  ADD COLUMN soft_close_cap text,
  ADD CONSTRAINT auction_soft_close_settings_check CHECK (
    (soft_close_window_seconds IS NULL AND soft_close_duration_seconds IS NULL AND soft_close_cap IS NULL)
    OR (soft_close_window_seconds IS NOT NULL AND soft_close_duration_seconds IS NOT NULL
      AND soft_close_window_seconds ~ '^[1-9][0-9]*$' AND soft_close_duration_seconds ~ '^[1-9][0-9]*$'
      AND soft_close_duration_seconds::numeric >= soft_close_window_seconds::numeric
      AND (soft_close_cap IS NULL OR soft_close_cap ~ '^[1-9][0-9]*$'))
  );

ALTER TABLE auction_app.publication_audit ADD COLUMN previous_soft_close jsonb, ADD COLUMN soft_close jsonb;

ALTER FUNCTION auction_app.save_draft(uuid, integer, jsonb) RENAME TO save_auction_with_seller;
REVOKE ALL ON FUNCTION auction_app.save_auction_with_seller(uuid, integer, jsonb) FROM staff_runtime, PUBLIC;
CREATE FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
  next_window text; next_duration text; next_cap text; new_version integer;
BEGIN
  SELECT * INTO previous FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  next_window := CASE WHEN data ? 'softCloseWindowSeconds' THEN NULLIF(data->>'softCloseWindowSeconds', '') ELSE previous.soft_close_window_seconds END;
  next_duration := CASE WHEN data ? 'softCloseDurationSeconds' THEN NULLIF(data->>'softCloseDurationSeconds', '') ELSE previous.soft_close_duration_seconds END;
  next_cap := CASE WHEN data ? 'softCloseCap' THEN NULLIF(data->>'softCloseCap', '') ELSE previous.soft_close_cap END;
  IF previous.status = 'published' AND previous.starts_at <= clock_timestamp()
    AND NULLIF(data->>'startsAt', '')::timestamptz IS DISTINCT FROM previous.starts_at THEN
    RAISE EXCEPTION 'bidding start cannot be changed after opening' USING ERRCODE = '40001';
  END IF;
  IF previous.status = 'published' AND previous.starts_at <= clock_timestamp() AND
    (next_window, next_duration, next_cap) IS DISTINCT FROM (previous.soft_close_window_seconds, previous.soft_close_duration_seconds, previous.soft_close_cap) THEN
    RAISE EXCEPTION 'closing rules cannot be changed after opening' USING ERRCODE = '40001';
  END IF;
  new_version := auction_app.save_auction_with_seller(draft, expected_version, data);
  IF (next_window, next_duration, next_cap) IS DISTINCT FROM (previous.soft_close_window_seconds, previous.soft_close_duration_seconds, previous.soft_close_cap) THEN
    UPDATE auction_app.auction SET soft_close_window_seconds = next_window, soft_close_duration_seconds = next_duration, soft_close_cap = next_cap WHERE id = draft;
    INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_soft_close, soft_close)
      VALUES (draft, actor, 'closing_rules_changed',
        jsonb_build_object('window', previous.soft_close_window_seconds, 'duration', previous.soft_close_duration_seconds, 'cap', previous.soft_close_cap),
        jsonb_build_object('window', next_window, 'duration', next_duration, 'cap', next_cap));
  END IF;
  RETURN new_version;
END $$;
REVOKE ALL ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) TO staff_runtime;
