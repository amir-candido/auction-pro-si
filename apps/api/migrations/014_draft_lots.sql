CREATE TABLE auction_app.lot (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES auction_app.auction(id),
  number integer NOT NULL CHECK (number > 0),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  title text NOT NULL CHECK (title ~ '[^[:space:]]'),
  description text,
  opening_bid_cents bigint NOT NULL CHECK (opening_bid_cents >= 0),
  increment_cents bigint NOT NULL CHECK (increment_cents > 0),
  UNIQUE (auction_id, number)
);
ALTER TABLE auction_app.lot ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.lot FORCE ROW LEVEL SECURITY;
CREATE POLICY lot_owner_access ON auction_app.lot TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.staff_account))
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account));

CREATE TABLE auction_app.lot_audit (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  lot_id uuid NOT NULL REFERENCES auction_app.lot(id),
  actor_id uuid NOT NULL REFERENCES auction_app.account(id),
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp()
);
ALTER TABLE auction_app.lot_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.lot_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY lot_audit_owner_insert ON auction_app.lot_audit FOR INSERT TO auction_owner
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account s WHERE s.account_id = lot_audit.actor_id));

CREATE FUNCTION auction_app.create_draft_lot(draft uuid, lot_title text, lot_description text,
  opening_bid bigint, increment bigint) RETURNS TABLE(id uuid, number integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); lot_id uuid; lot_number integer;
BEGIN
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  SELECT COALESCE(MAX(l.number), 0) + 1 INTO lot_number FROM auction_app.lot l WHERE l.auction_id = draft;
  INSERT INTO auction_app.lot (auction_id, number, title, description, opening_bid_cents, increment_cents)
    VALUES (draft, lot_number, lot_title, lot_description, opening_bid, increment) RETURNING lot.id INTO lot_id;
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action) VALUES (lot_id, actor, 'created');
  RETURN QUERY SELECT lot_id, lot_number;
END $$;
REVOKE ALL ON FUNCTION auction_app.create_draft_lot(uuid, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.create_draft_lot(uuid, text, text, bigint, bigint) TO staff_runtime;
