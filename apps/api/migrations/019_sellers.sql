CREATE TABLE auction_app.seller (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  name text NOT NULL CHECK (pg_catalog.btrim(name) <> ''),
  contact_person text, email text, phone text, mailing_address text, notes text
);
ALTER TABLE auction_app.seller ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.seller FORCE ROW LEVEL SECURITY;
CREATE POLICY seller_owner ON auction_app.seller TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.staff_account))
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account));
CREATE POLICY seller_staff_read ON auction_app.seller FOR SELECT TO staff_runtime
  USING (EXISTS (SELECT 1 FROM auction_app.staff_account));
GRANT SELECT ON auction_app.seller TO staff_runtime;

CREATE TABLE auction_app.seller_audit (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES auction_app.seller(id),
  actor_id uuid NOT NULL REFERENCES auction_app.account(id),
  action text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp()
);
ALTER TABLE auction_app.seller_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.seller_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY seller_audit_owner_insert ON auction_app.seller_audit FOR INSERT TO auction_owner
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account WHERE account_id = actor_id));

CREATE FUNCTION auction_app.create_seller(data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); seller uuid;
BEGIN
  INSERT INTO auction_app.seller (name, contact_person, email, phone, mailing_address, notes)
    VALUES (data->>'name', data->>'contactPerson', data->>'email', data->>'phone', data->>'mailingAddress', data->>'notes') RETURNING id INTO seller;
  INSERT INTO auction_app.seller_audit (seller_id, actor_id, action) VALUES (seller, actor, 'created');
  RETURN seller;
END $$;
REVOKE ALL ON FUNCTION auction_app.create_seller(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.create_seller(jsonb) TO staff_runtime;

CREATE FUNCTION auction_app.edit_seller(seller_key uuid, data jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor();
BEGIN
  UPDATE auction_app.seller SET name = data->>'name', contact_person = data->>'contactPerson',
    email = data->>'email', phone = data->>'phone', mailing_address = data->>'mailingAddress', notes = data->>'notes'
    WHERE id = seller_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'seller unavailable' USING ERRCODE = '40001'; END IF;
  INSERT INTO auction_app.seller_audit (seller_id, actor_id, action) VALUES (seller_key, actor, 'edited');
END $$;
REVOKE ALL ON FUNCTION auction_app.edit_seller(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.edit_seller(uuid, jsonb) TO staff_runtime;
