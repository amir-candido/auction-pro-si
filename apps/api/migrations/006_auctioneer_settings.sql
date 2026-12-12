CREATE TABLE auction_app.auctioneer_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  business_name text NOT NULL,
  tagline text NOT NULL,
  legal_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  website text NOT NULL,
  address text NOT NULL,
  pickup text NOT NULL,
  timezone text NOT NULL
);
CREATE TABLE auction_app.auctioneer_settings_audit (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES auction_app.account(id),
  occurred_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  previous_settings jsonb
);
INSERT INTO auction_app.auctioneer_settings VALUES (true, '', '', '', '', '', '', '', '', 'America/Edmonton');
ALTER TABLE auction_app.auctioneer_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.auctioneer_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE auction_app.auctioneer_settings_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.auctioneer_settings_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY settings_owner ON auction_app.auctioneer_settings TO auction_owner
  USING (EXISTS (SELECT 1 FROM auction_app.staff_account))
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account));
CREATE POLICY settings_audit_insert ON auction_app.auctioneer_settings_audit FOR INSERT TO auction_owner
  WITH CHECK (EXISTS (SELECT 1 FROM auction_app.staff_account WHERE account_id = actor_id));

CREATE FUNCTION auction_app.read_auctioneer_settings() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); result jsonb;
BEGIN
  SELECT jsonb_build_object('businessName', business_name, 'tagline', tagline, 'legalName', legal_name,
    'email', email, 'phone', phone, 'website', website, 'address', address, 'pickup', pickup, 'timezone', timezone)
    INTO result FROM auction_app.auctioneer_settings WHERE singleton;
  RETURN coalesce(result, '{"businessName":"","tagline":"","legalName":"","email":"","phone":"","website":"","address":"","pickup":"","timezone":"America/Edmonton"}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION auction_app.read_auctioneer_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.read_auctioneer_settings() TO staff_runtime;

CREATE FUNCTION auction_app.save_auctioneer_settings(data jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous jsonb;
BEGIN
  IF btrim(data->>'businessName') = '' OR NOT EXISTS
    (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = data->>'timezone') THEN
    RAISE EXCEPTION 'invalid settings' USING ERRCODE = '22023';
  END IF;
  SELECT to_jsonb(s) - 'singleton' INTO previous FROM auction_app.auctioneer_settings s WHERE singleton FOR UPDATE;
  INSERT INTO auction_app.auctioneer_settings (singleton, business_name, tagline, legal_name, email, phone, website, address, pickup, timezone)
    VALUES (true, data->>'businessName', data->>'tagline', data->>'legalName', data->>'email', data->>'phone', data->>'website', data->>'address', data->>'pickup', data->>'timezone')
  ON CONFLICT (singleton) DO UPDATE SET business_name = excluded.business_name, tagline = excluded.tagline,
    legal_name = excluded.legal_name, email = excluded.email, phone = excluded.phone, website = excluded.website,
    address = excluded.address, pickup = excluded.pickup, timezone = excluded.timezone;
  BEGIN
    INSERT INTO auction_app.auctioneer_settings_audit (actor_id, previous_settings) VALUES (actor, previous);
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'settings audit unavailable' USING ERRCODE = 'P0001';
  END;
END $$;
REVOKE ALL ON FUNCTION auction_app.save_auctioneer_settings(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auction_app.save_auctioneer_settings(jsonb) TO staff_runtime;
