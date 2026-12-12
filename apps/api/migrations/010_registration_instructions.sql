ALTER TABLE auction_app.auctioneer_settings ADD COLUMN registration_instructions text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION auction_app.read_auctioneer_settings() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); result jsonb;
BEGIN
  SELECT jsonb_build_object('businessName', business_name, 'tagline', tagline, 'legalName', legal_name,
    'email', email, 'phone', phone, 'website', website, 'address', address, 'pickup', pickup, 'timezone', timezone, 'currency', currency, 'defaultBuyerPremiumPercent', default_buyer_premium_percent, 'defaultTerms', default_terms, 'defaultDepositRequired', default_deposit_required, 'defaultDepositAmountCents', default_deposit_amount_cents, 'defaultBidIncrementCents', default_bid_increment_cents, 'defaultSoftCloseWindowSeconds', default_soft_close_window_seconds, 'defaultSoftCloseDurationSeconds', default_soft_close_duration_seconds, 'defaultSoftCloseCap', default_soft_close_cap, 'defaultCollectionLocation', default_collection_location, 'registrationInstructions', registration_instructions)
    INTO result FROM auction_app.auctioneer_settings WHERE singleton;
  RETURN coalesce(result, '{"businessName":"","tagline":"","legalName":"","email":"","phone":"","website":"","address":"","pickup":"","timezone":"America/Edmonton","currency":"CAD","defaultBuyerPremiumPercent":"","defaultTerms":"","defaultDepositRequired":"","defaultDepositAmountCents":"","defaultBidIncrementCents":"","defaultSoftCloseWindowSeconds":"","defaultSoftCloseDurationSeconds":"","defaultSoftCloseCap":"","defaultCollectionLocation":"","registrationInstructions":""}'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION auction_app.save_auctioneer_settings(data jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous jsonb;
BEGIN
  IF data->>'currency' !~ '^[A-Z]{3}$' OR btrim(data->>'businessName') = '' OR NOT EXISTS
    (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = data->>'timezone') THEN
    RAISE EXCEPTION 'invalid settings' USING ERRCODE = '22023';
  END IF;
  SELECT to_jsonb(s) - 'singleton' INTO previous FROM auction_app.auctioneer_settings s WHERE singleton FOR UPDATE;
  IF previous IS NOT NULL AND previous->>'currency' <> data->>'currency' THEN
    data := data || jsonb_build_object('defaultDepositRequired', CASE WHEN data->>'defaultDepositRequired' = 'yes' THEN '' ELSE data->>'defaultDepositRequired' END, 'defaultDepositAmountCents', '', 'defaultBidIncrementCents', '');
  END IF;
  INSERT INTO auction_app.auctioneer_settings (currency, singleton, business_name, tagline, legal_name, email, phone, website, address, pickup, timezone, default_buyer_premium_percent, default_terms, default_deposit_required, default_deposit_amount_cents, default_bid_increment_cents, default_soft_close_window_seconds, default_soft_close_duration_seconds, default_soft_close_cap, default_collection_location, registration_instructions)
    VALUES (data->>'currency', true, data->>'businessName', data->>'tagline', data->>'legalName', data->>'email', data->>'phone', data->>'website', data->>'address', data->>'pickup', data->>'timezone', data->>'defaultBuyerPremiumPercent', data->>'defaultTerms', data->>'defaultDepositRequired', data->>'defaultDepositAmountCents', data->>'defaultBidIncrementCents', data->>'defaultSoftCloseWindowSeconds', data->>'defaultSoftCloseDurationSeconds', data->>'defaultSoftCloseCap', data->>'defaultCollectionLocation', data->>'registrationInstructions')
  ON CONFLICT (singleton) DO UPDATE SET currency = excluded.currency, business_name = excluded.business_name, tagline = excluded.tagline,
    legal_name = excluded.legal_name, email = excluded.email, phone = excluded.phone, website = excluded.website,
    address = excluded.address, pickup = excluded.pickup, timezone = excluded.timezone,
    default_buyer_premium_percent = excluded.default_buyer_premium_percent,
    default_terms = excluded.default_terms,
    default_deposit_required = excluded.default_deposit_required,
    default_deposit_amount_cents = excluded.default_deposit_amount_cents,
    default_bid_increment_cents = excluded.default_bid_increment_cents,
    default_soft_close_window_seconds = excluded.default_soft_close_window_seconds,
    default_soft_close_duration_seconds = excluded.default_soft_close_duration_seconds,
    default_soft_close_cap = excluded.default_soft_close_cap,
    default_collection_location = excluded.default_collection_location,
    registration_instructions = excluded.registration_instructions;
  BEGIN
    INSERT INTO auction_app.auctioneer_settings_audit (actor_id, previous_settings) VALUES (actor, previous);
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'settings audit unavailable' USING ERRCODE = 'P0001';
  END;
END $$;
