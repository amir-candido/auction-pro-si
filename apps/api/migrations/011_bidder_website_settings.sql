ALTER TABLE auction_app.auctioneer_settings
  ADD COLUMN site_header_color text NOT NULL DEFAULT '#34473a',
  ADD COLUMN site_accent_color text NOT NULL DEFAULT '#a65d40',
  ADD COLUMN site_background_color text NOT NULL DEFAULT '#fafaf6',
  ADD COLUMN site_announcement text NOT NULL DEFAULT '',
  ADD COLUMN catalogue_sort text NOT NULL DEFAULT 'lot_number',
  ADD COLUMN home_heading text NOT NULL DEFAULT '',
  ADD COLUMN home_intro text NOT NULL DEFAULT '',
  ADD COLUMN hero_image text NOT NULL DEFAULT '',
  ADD COLUMN hero_alt text NOT NULL DEFAULT '',
  ADD COLUMN about text NOT NULL DEFAULT '',
  ADD COLUMN footer_message text NOT NULL DEFAULT '',
  ADD COLUMN help_url text NOT NULL DEFAULT '',
  ADD COLUMN terms_url text NOT NULL DEFAULT '',
  ADD COLUMN privacy_url text NOT NULL DEFAULT '',
  ADD COLUMN instagram_url text NOT NULL DEFAULT '',
  ADD COLUMN facebook_url text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION auction_app.read_auctioneer_settings() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); result jsonb;
BEGIN
  SELECT jsonb_build_object('businessName', business_name, 'tagline', tagline, 'legalName', legal_name,
    'email', email, 'phone', phone, 'website', website, 'address', address, 'pickup', pickup, 'timezone', timezone, 'currency', currency, 'defaultBuyerPremiumPercent', default_buyer_premium_percent, 'defaultTerms', default_terms, 'defaultDepositRequired', default_deposit_required, 'defaultDepositAmountCents', default_deposit_amount_cents, 'defaultBidIncrementCents', default_bid_increment_cents, 'defaultSoftCloseWindowSeconds', default_soft_close_window_seconds, 'defaultSoftCloseDurationSeconds', default_soft_close_duration_seconds, 'defaultSoftCloseCap', default_soft_close_cap, 'defaultCollectionLocation', default_collection_location, 'registrationInstructions', registration_instructions, 'siteHeaderColor', site_header_color, 'siteAccentColor', site_accent_color, 'siteBackgroundColor', site_background_color, 'siteAnnouncement', site_announcement, 'catalogueSort', catalogue_sort, 'homeHeading', home_heading, 'homeIntro', home_intro, 'heroImage', hero_image, 'heroAlt', hero_alt, 'about', about, 'footerMessage', footer_message, 'helpUrl', help_url, 'termsUrl', terms_url, 'privacyUrl', privacy_url, 'instagramUrl', instagram_url, 'facebookUrl', facebook_url)
    INTO result FROM auction_app.auctioneer_settings WHERE singleton;
  RETURN coalesce(result, '{"businessName":"","tagline":"","legalName":"","email":"","phone":"","website":"","address":"","pickup":"","timezone":"America/Edmonton","currency":"CAD","defaultBuyerPremiumPercent":"","defaultTerms":"","defaultDepositRequired":"","defaultDepositAmountCents":"","defaultBidIncrementCents":"","defaultSoftCloseWindowSeconds":"","defaultSoftCloseDurationSeconds":"","defaultSoftCloseCap":"","defaultCollectionLocation":"","registrationInstructions":"","siteHeaderColor":"#34473a","siteAccentColor":"#a65d40","siteBackgroundColor":"#fafaf6","siteAnnouncement":"","catalogueSort":"lot_number","homeHeading":"","homeIntro":"","heroImage":"","heroAlt":"","about":"","footerMessage":"","helpUrl":"","termsUrl":"","privacyUrl":"","instagramUrl":"","facebookUrl":""}'::jsonb);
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
  INSERT INTO auction_app.auctioneer_settings (currency, singleton, business_name, tagline, legal_name, email, phone, website, address, pickup, timezone, default_buyer_premium_percent, default_terms, default_deposit_required, default_deposit_amount_cents, default_bid_increment_cents, default_soft_close_window_seconds, default_soft_close_duration_seconds, default_soft_close_cap, default_collection_location, registration_instructions, site_header_color, site_accent_color, site_background_color, site_announcement, catalogue_sort, home_heading, home_intro, hero_image, hero_alt, about, footer_message, help_url, terms_url, privacy_url, instagram_url, facebook_url)
    VALUES (data->>'currency', true, data->>'businessName', data->>'tagline', data->>'legalName', data->>'email', data->>'phone', data->>'website', data->>'address', data->>'pickup', data->>'timezone', data->>'defaultBuyerPremiumPercent', data->>'defaultTerms', data->>'defaultDepositRequired', data->>'defaultDepositAmountCents', data->>'defaultBidIncrementCents', data->>'defaultSoftCloseWindowSeconds', data->>'defaultSoftCloseDurationSeconds', data->>'defaultSoftCloseCap', data->>'defaultCollectionLocation', data->>'registrationInstructions', data->>'siteHeaderColor', data->>'siteAccentColor', data->>'siteBackgroundColor', data->>'siteAnnouncement', data->>'catalogueSort', data->>'homeHeading', data->>'homeIntro', data->>'heroImage', data->>'heroAlt', data->>'about', data->>'footerMessage', data->>'helpUrl', data->>'termsUrl', data->>'privacyUrl', data->>'instagramUrl', data->>'facebookUrl')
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
    registration_instructions = excluded.registration_instructions,
    site_header_color = excluded.site_header_color,
    site_accent_color = excluded.site_accent_color,
    site_background_color = excluded.site_background_color,
    site_announcement = excluded.site_announcement,
    catalogue_sort = excluded.catalogue_sort,
    home_heading = excluded.home_heading,
    home_intro = excluded.home_intro,
    hero_image = excluded.hero_image,
    hero_alt = excluded.hero_alt,
    about = excluded.about,
    footer_message = excluded.footer_message,
    help_url = excluded.help_url,
    terms_url = excluded.terms_url,
    privacy_url = excluded.privacy_url,
    instagram_url = excluded.instagram_url,
    facebook_url = excluded.facebook_url;
  BEGIN
    INSERT INTO auction_app.auctioneer_settings_audit (actor_id, previous_settings) VALUES (actor, previous);
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'settings audit unavailable' USING ERRCODE = 'P0001';
  END;
END $$;
