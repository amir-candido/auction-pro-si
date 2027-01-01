-- GENERATED REFERENCE. DO NOT EDIT OR DEPLOY.
-- Generated from the synthetic PostgreSQL 16 database and ordered migrations.
-- Add a migration, then regenerate this reference.

--
-- PostgreSQL database dump
--


-- Dumped from database version 16.14
-- Dumped by pg_dump version 16.14

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: auction_app; Type: SCHEMA; Schema: -; Owner: auction_owner
--

CREATE SCHEMA auction_app;


ALTER SCHEMA auction_app OWNER TO auction_owner;

--
-- Name: add_draft_lot_photo(uuid, uuid, integer, uuid, text); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.add_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, content_type text) RETURNS TABLE(new_version integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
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


ALTER FUNCTION auction_app.add_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, content_type text) OWNER TO auction_owner;

--
-- Name: create_draft(); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.create_draft() RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); draft uuid := pg_catalog.gen_random_uuid();
  default_currency text;
BEGIN
  SELECT currency INTO default_currency FROM auction_app.auctioneer_settings WHERE singleton;
  INSERT INTO auction_app.auction (id, currency) VALUES (draft, coalesce(default_currency, 'CAD'));
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'created');
  RETURN draft;
END $$;


ALTER FUNCTION auction_app.create_draft() OWNER TO auction_owner;

--
-- Name: create_draft_lot(uuid, text, text, bigint, bigint); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.create_draft_lot(draft uuid, lot_title text, lot_description text, opening_bid bigint, increment bigint) RETURNS TABLE(id uuid, number integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); lot_id uuid; lot_number integer;
  default_opening bigint; default_increment bigint;
BEGIN
  SELECT a.default_opening_bid_cents, a.default_bid_increment_cents INTO default_opening, default_increment
    FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  IF default_opening IS NULL OR default_increment IS NULL THEN
    RAISE EXCEPTION 'auction bid defaults required' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(MAX(l.number), 0) + 1 INTO lot_number FROM auction_app.lot l WHERE l.auction_id = draft;
  INSERT INTO auction_app.lot (auction_id, number, title, description, opening_bid_cents, increment_cents)
    VALUES (draft, lot_number, lot_title, lot_description, opening_bid, increment) RETURNING lot.id INTO lot_id;
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action) VALUES (lot_id, actor, 'created');
  RETURN QUERY SELECT lot_id, lot_number;
END $$;


ALTER FUNCTION auction_app.create_draft_lot(draft uuid, lot_title text, lot_description text, opening_bid bigint, increment bigint) OWNER TO auction_owner;

--
-- Name: create_draft_with_currency(text); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.create_draft_with_currency(chosen_currency text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $_$
DECLARE actor uuid := auction_app.lock_staff_actor(); draft uuid := pg_catalog.gen_random_uuid();
BEGIN
  IF chosen_currency IS NULL OR chosen_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'invalid currency' USING ERRCODE = '22023';
  END IF;
  INSERT INTO auction_app.auction (id, currency) VALUES (draft, chosen_currency);
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'created');
  RETURN draft;
END $_$;


ALTER FUNCTION auction_app.create_draft_with_currency(chosen_currency text) OWNER TO auction_owner;

--
-- Name: create_seller(jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.create_seller(data jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); seller uuid;
BEGIN
  INSERT INTO auction_app.seller (name, contact_person, email, phone, mailing_address, notes)
    VALUES (data->>'name', data->>'contactPerson', data->>'email', data->>'phone', data->>'mailingAddress', data->>'notes') RETURNING id INTO seller;
  INSERT INTO auction_app.seller_audit (seller_id, actor_id, action) VALUES (seller, actor, 'created');
  RETURN seller;
END $$;


ALTER FUNCTION auction_app.create_seller(data jsonb) OWNER TO auction_owner;

--
-- Name: delete_draft(uuid, integer); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.delete_draft(draft uuid, expected_version integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
BEGIN
  PERFORM auction_app.delete_draft_with_images(draft, expected_version);
END $$;


ALTER FUNCTION auction_app.delete_draft(draft uuid, expected_version integer) OWNER TO auction_owner;

--
-- Name: delete_draft_with_images(uuid, integer); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.delete_draft_with_images(draft uuid, expected_version integer) RETURNS text[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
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


ALTER FUNCTION auction_app.delete_draft_with_images(draft uuid, expected_version integer) OWNER TO auction_owner;

--
-- Name: edit_draft_lot(uuid, uuid, integer, text, text, bigint, bigint); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.edit_draft_lot(draft uuid, target_lot uuid, expected_version integer, lot_title text, lot_description text, opening_bid bigint, increment bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor();
BEGIN
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  UPDATE auction_app.lot SET title = lot_title, description = lot_description,
    opening_bid_cents = opening_bid, increment_cents = increment, version = version + 1
    WHERE id = target_lot AND auction_id = draft AND version = expected_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot unavailable' USING ERRCODE = '40001'; END IF;
  INSERT INTO auction_app.lot_audit (lot_id, actor_id, action) VALUES (target_lot, actor, 'edited');
END $$;


ALTER FUNCTION auction_app.edit_draft_lot(draft uuid, target_lot uuid, expected_version integer, lot_title text, lot_description text, opening_bid bigint, increment bigint) OWNER TO auction_owner;

--
-- Name: edit_seller(uuid, jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.edit_seller(seller_key uuid, data jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor();
BEGIN
  UPDATE auction_app.seller SET name = data->>'name', contact_person = data->>'contactPerson',
    email = data->>'email', phone = data->>'phone', mailing_address = data->>'mailingAddress', notes = data->>'notes'
    WHERE id = seller_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'seller unavailable' USING ERRCODE = '40001'; END IF;
  INSERT INTO auction_app.seller_audit (seller_id, actor_id, action) VALUES (seller_key, actor, 'edited');
END $$;


ALTER FUNCTION auction_app.edit_seller(seller_key uuid, data jsonb) OWNER TO auction_owner;

--
-- Name: list_draft_lot_photos(uuid, uuid); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.list_draft_lot_photos(draft uuid, target uuid) RETURNS TABLE(id uuid, image_type text, ordinal integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
BEGIN
  PERFORM auction_app.lock_staff_actor();
  PERFORM 1 FROM auction_app.auction a JOIN auction_app.lot l ON l.auction_id = a.id
    WHERE a.id = draft AND a.status = 'draft' AND a.version > 0 AND l.id = target;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft lot unavailable' USING ERRCODE = '40001'; END IF;
  RETURN QUERY SELECT p.id, p.image_type, p.ordinal FROM auction_app.lot_photo p WHERE p.lot_id = target ORDER BY p.ordinal;
END $$;


ALTER FUNCTION auction_app.list_draft_lot_photos(draft uuid, target uuid) OWNER TO auction_owner;

--
-- Name: list_draft_lots(uuid); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.list_draft_lots(draft uuid) RETURNS TABLE(id uuid, number integer, version integer, title text, description text, opening_bid_cents bigint, increment_cents bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
BEGIN
  PERFORM auction_app.lock_staff_actor();
  PERFORM 1 FROM auction_app.auction a WHERE a.id = draft AND a.status = 'draft' AND a.version > 0;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft unavailable' USING ERRCODE = '40001'; END IF;
  RETURN QUERY SELECT l.id, l.number, l.version, l.title, l.description, l.opening_bid_cents, l.increment_cents
    FROM auction_app.lot l WHERE l.auction_id = draft ORDER BY l.number;
END $$;


ALTER FUNCTION auction_app.list_draft_lots(draft uuid) OWNER TO auction_owner;

--
-- Name: lock_staff_actor(); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.lock_staff_actor() RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid;
BEGIN
  SELECT a.id INTO actor FROM auction_app.account AS a
  JOIN auction_app.staff_account AS s ON s.account_id = a.id
  JOIN auction_app.account_identity AS i ON i.account_id = a.id
  WHERE a.is_active AND i.provider = NULLIF(pg_catalog.current_setting('auctionpro.provider', true), '')
    AND i.pool = NULLIF(pg_catalog.current_setting('auctionpro.pool', true), '')
    AND i.subject = NULLIF(pg_catalog.current_setting('auctionpro.subject', true), '')
  FOR SHARE OF a;
  IF actor IS NULL THEN RAISE EXCEPTION 'staff access denied' USING ERRCODE = '42501'; END IF;
  RETURN actor;
END $$;


ALTER FUNCTION auction_app.lock_staff_actor() OWNER TO auction_owner;

--
-- Name: move_draft_lot_photo(uuid, uuid, integer, uuid, integer); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.move_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, direction integer) RETURNS TABLE(new_version integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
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


ALTER FUNCTION auction_app.move_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, direction integer) OWNER TO auction_owner;

--
-- Name: publish_draft(uuid, integer); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); item auction_app.auction%ROWTYPE;
BEGIN
  SELECT * INTO item FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR item.status <> 'draft' OR item.version <> expected_version THEN
    RAISE EXCEPTION 'draft changed or unavailable' USING ERRCODE = '40001';
  END IF;
  PERFORM auction_app.validate_publication_details(item);
  IF item.starts_at <= clock_timestamp() OR item.seller_id IS NULL THEN
    RAISE EXCEPTION 'publication details incomplete or invalid' USING ERRCODE = '22023';
  END IF;
  UPDATE auction_app.auction SET status = 'published', terms_version = 1,
    published_at = clock_timestamp(), version = version + 1 WHERE id = draft;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'published');
  RETURN item.version + 1;
END $$;


ALTER FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) OWNER TO auction_owner;

--
-- Name: read_auctioneer_settings(); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.read_auctioneer_settings() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); result jsonb;
BEGIN
  SELECT jsonb_build_object('businessName', business_name, 'tagline', tagline, 'legalName', legal_name,
    'email', email, 'phone', phone, 'website', website, 'address', address, 'pickup', pickup, 'timezone', timezone, 'currency', currency, 'defaultBuyerPremiumPercent', default_buyer_premium_percent, 'defaultTerms', default_terms, 'defaultDepositRequired', default_deposit_required, 'defaultDepositAmountCents', default_deposit_amount_cents, 'defaultBidIncrementCents', default_bid_increment_cents, 'defaultSoftCloseWindowSeconds', default_soft_close_window_seconds, 'defaultSoftCloseDurationSeconds', default_soft_close_duration_seconds, 'defaultClosingType', default_closing_type, 'defaultSoftCloseCap', default_soft_close_cap, 'defaultCollectionLocation', default_collection_location, 'registrationInstructions', registration_instructions, 'siteHeaderColor', site_header_color, 'siteAccentColor', site_accent_color, 'siteBackgroundColor', site_background_color, 'siteAnnouncement', site_announcement, 'catalogueSort', catalogue_sort, 'homeHeading', home_heading, 'homeIntro', home_intro, 'heroImage', hero_image, 'heroAlt', hero_alt, 'about', about, 'footerMessage', footer_message, 'helpUrl', help_url, 'termsUrl', terms_url, 'privacyUrl', privacy_url, 'instagramUrl', instagram_url, 'facebookUrl', facebook_url)
    INTO result FROM auction_app.auctioneer_settings WHERE singleton;
  RETURN coalesce(result, '{"businessName":"","tagline":"","legalName":"","email":"","phone":"","website":"","address":"","pickup":"","timezone":"America/Edmonton","currency":"CAD","defaultBuyerPremiumPercent":"","defaultTerms":"","defaultDepositRequired":"","defaultDepositAmountCents":"","defaultBidIncrementCents":"","defaultSoftCloseWindowSeconds":"","defaultSoftCloseDurationSeconds":"","defaultClosingType":"soft","defaultSoftCloseCap":"","defaultCollectionLocation":"","registrationInstructions":"","siteHeaderColor":"#34473a","siteAccentColor":"#a65d40","siteBackgroundColor":"#fafaf6","siteAnnouncement":"","catalogueSort":"lot_number","homeHeading":"","homeIntro":"","heroImage":"","heroAlt":"","about":"","footerMessage":"","helpUrl":"","termsUrl":"","privacyUrl":"","instagramUrl":"","facebookUrl":""}'::jsonb);
END $$;


ALTER FUNCTION auction_app.read_auctioneer_settings() OWNER TO auction_owner;

--
-- Name: remove_draft_lot_photo(uuid, uuid, integer, uuid); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.remove_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid) RETURNS TABLE(new_version integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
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


ALTER FUNCTION auction_app.remove_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid) OWNER TO auction_owner;

--
-- Name: save_auction_details(uuid, integer, jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.save_auction_details(draft uuid, expected_version integer, data jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $_$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
  updated auction_app.auction%ROWTYPE;
BEGIN
  IF (NULLIF(data->>'closesAt', '') IS NOT NULL AND data->>'closesAt' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$')
    OR (NULLIF(data->>'startsAt', '') IS NOT NULL AND data->>'startsAt' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$')
    OR (NULLIF(data->>'buyerPremiumPercent', '') IS NOT NULL AND data->>'buyerPremiumPercent' !~ '^[0-9]+(\.[0-9]{1,4})?$') THEN
    RAISE EXCEPTION 'invalid auction details' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO previous FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  IF previous.default_opening_bid_cents IS NOT NULL AND
    (NULLIF(data->>'defaultOpeningBidCents', '') IS NULL OR NULLIF(data->>'defaultBidIncrementCents', '') IS NULL) THEN
    RAISE EXCEPTION 'auction bid defaults required' USING ERRCODE = '22023';
  END IF;
  UPDATE auction_app.auction SET description = NULLIF(data->>'description', ''),
    closes_at = NULLIF(data->>'closesAt', '')::timestamptz,
    collection_location = NULLIF(data->>'collectionLocation', ''),
    collection_instructions = NULLIF(data->>'collectionInstructions', ''), title = NULLIF(data->>'title', ''),
    starts_at = NULLIF(data->>'startsAt', '')::timestamptz,
    time_zone = NULLIF(data->>'timeZone', ''), terms = NULLIF(data->>'terms', ''),
    buyer_premium_percent = NULLIF(data->>'buyerPremiumPercent', '')::numeric,
    deposit_required = NULLIF(data->>'depositRequired', '')::boolean,
    deposit_amount_cents = NULLIF(data->>'depositAmountCents', '')::bigint,
    default_opening_bid_cents = NULLIF(data->>'defaultOpeningBidCents', '')::bigint,
    default_bid_increment_cents = NULLIF(data->>'defaultBidIncrementCents', '')::bigint,
    terms_version = CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM NULLIF(data->>'terms', '')
      THEN previous.terms_version + 1 ELSE previous.terms_version END,
    version = version + 1 WHERE id = draft RETURNING * INTO updated;
  IF updated.status = 'published' THEN PERFORM auction_app.validate_publication_details(updated); END IF;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_terms, previous_terms_version)
    VALUES (draft, actor, 'edited',
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms END,
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms_version END);
  RETURN updated.version;
END $_$;


ALTER FUNCTION auction_app.save_auction_details(draft uuid, expected_version integer, data jsonb) OWNER TO auction_owner;

--
-- Name: save_auction_with_seller(uuid, integer, jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.save_auction_with_seller(draft uuid, expected_version integer, data jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
  selected uuid; new_version integer;
BEGIN
  SELECT * INTO previous FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  selected := CASE WHEN data ? 'sellerId' THEN NULLIF(data->>'sellerId', '')::uuid ELSE previous.seller_id END;
  IF previous.status = 'published' AND selected IS DISTINCT FROM previous.seller_id THEN
    RAISE EXCEPTION 'seller change unavailable' USING ERRCODE = '40001';
  END IF;
  IF selected IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auction_app.seller WHERE id = selected) THEN
    RAISE EXCEPTION 'seller unavailable' USING ERRCODE = '22023';
  END IF;
  new_version := auction_app.save_auction_details(draft, expected_version, data);
  IF selected IS DISTINCT FROM previous.seller_id THEN
    UPDATE auction_app.auction SET seller_id = selected WHERE id = draft;
    INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_seller_id, seller_id)
      VALUES (draft, actor, 'seller_changed', previous.seller_id, selected);
  END IF;
  RETURN new_version;
END $$;


ALTER FUNCTION auction_app.save_auction_with_seller(draft uuid, expected_version integer, data jsonb) OWNER TO auction_owner;

--
-- Name: save_auction_with_soft_close(uuid, integer, jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.save_auction_with_soft_close(draft uuid, expected_version integer, data jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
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


ALTER FUNCTION auction_app.save_auction_with_soft_close(draft uuid, expected_version integer, data jsonb) OWNER TO auction_owner;

--
-- Name: save_auctioneer_settings(jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.save_auctioneer_settings(data jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $_$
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
  INSERT INTO auction_app.auctioneer_settings (currency, singleton, business_name, tagline, legal_name, email, phone, website, address, pickup, timezone, default_buyer_premium_percent, default_terms, default_deposit_required, default_deposit_amount_cents, default_bid_increment_cents, default_soft_close_window_seconds, default_soft_close_duration_seconds, default_soft_close_cap, default_closing_type, default_collection_location, registration_instructions, site_header_color, site_accent_color, site_background_color, site_announcement, catalogue_sort, home_heading, home_intro, hero_image, hero_alt, about, footer_message, help_url, terms_url, privacy_url, instagram_url, facebook_url)
    VALUES (data->>'currency', true, data->>'businessName', data->>'tagline', data->>'legalName', data->>'email', data->>'phone', data->>'website', data->>'address', data->>'pickup', data->>'timezone', data->>'defaultBuyerPremiumPercent', data->>'defaultTerms', data->>'defaultDepositRequired', data->>'defaultDepositAmountCents', data->>'defaultBidIncrementCents', data->>'defaultSoftCloseWindowSeconds', data->>'defaultSoftCloseDurationSeconds', data->>'defaultSoftCloseCap', coalesce(data->>'defaultClosingType', 'soft'), data->>'defaultCollectionLocation', data->>'registrationInstructions', data->>'siteHeaderColor', data->>'siteAccentColor', data->>'siteBackgroundColor', data->>'siteAnnouncement', data->>'catalogueSort', data->>'homeHeading', data->>'homeIntro', data->>'heroImage', data->>'heroAlt', data->>'about', data->>'footerMessage', data->>'helpUrl', data->>'termsUrl', data->>'privacyUrl', data->>'instagramUrl', data->>'facebookUrl')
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
    default_closing_type = excluded.default_closing_type,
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
END $_$;


ALTER FUNCTION auction_app.save_auctioneer_settings(data jsonb) OWNER TO auction_owner;

--
-- Name: save_draft(uuid, integer, jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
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


ALTER FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) OWNER TO auction_owner;

--
-- Name: set_auction_featured_image(uuid, integer, uuid, text); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.set_auction_featured_image(target uuid, expected_version integer, new_key uuid, new_type text) RETURNS TABLE(new_version integer, previous_key uuid)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
BEGIN
  IF (new_key IS NULL) <> (new_type IS NULL) OR
    (new_type IS NOT NULL AND new_type NOT IN ('image/png', 'image/jpeg', 'image/webp')) THEN
    RAISE EXCEPTION 'invalid image' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO previous FROM auction_app.auction WHERE id = target FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  UPDATE auction_app.auction SET featured_image_key = new_key, featured_image_type = new_type,
    version = version + 1 WHERE id = target;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_image_key, image_key)
    VALUES (target, actor, 'featured_image_changed', previous.featured_image_key, new_key);
  RETURN QUERY SELECT previous.version + 1, previous.featured_image_key;
END $$;


ALTER FUNCTION auction_app.set_auction_featured_image(target uuid, expected_version integer, new_key uuid, new_type text) OWNER TO auction_owner;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: auction; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.auction (
    id uuid NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    title text,
    starts_at timestamp with time zone,
    time_zone text,
    terms text,
    terms_version integer,
    currency text DEFAULT 'CAD'::text NOT NULL,
    buyer_premium_percent numeric(7,4),
    deposit_required boolean,
    deposit_amount_cents bigint,
    version integer DEFAULT 0 NOT NULL,
    published_at timestamp with time zone,
    description text,
    closes_at timestamp with time zone,
    collection_location text,
    collection_instructions text,
    default_opening_bid_cents bigint,
    default_bid_increment_cents bigint,
    seller_id uuid,
    featured_image_key uuid,
    featured_image_type text,
    soft_close_window_seconds text,
    soft_close_duration_seconds text,
    soft_close_cap text,
    closing_type text,
    closing_scope text,
    CONSTRAINT auction_bid_defaults_pair CHECK (((default_opening_bid_cents IS NULL) = (default_bid_increment_cents IS NULL))),
    CONSTRAINT auction_close_after_start CHECK (((closes_at IS NULL) OR (starts_at IS NULL) OR (closes_at > starts_at))),
    CONSTRAINT auction_closing_type_check CHECK (COALESCE((((closing_type IS NULL) AND (closing_scope IS NULL)) OR ((closing_type = 'hard'::text) AND (closing_scope IS NULL) AND (soft_close_window_seconds IS NULL) AND (soft_close_duration_seconds IS NULL) AND (soft_close_cap IS NULL)) OR ((closing_type = 'soft'::text) AND (closing_scope = ANY (ARRAY['auction'::text, 'lot'::text])))), false)),
    CONSTRAINT auction_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT auction_default_bid_increment_cents_check CHECK ((default_bid_increment_cents > 0)),
    CONSTRAINT auction_default_opening_bid_cents_check CHECK ((default_opening_bid_cents >= 0)),
    CONSTRAINT auction_featured_image_pair CHECK ((((featured_image_key IS NULL) AND (featured_image_type IS NULL)) OR ((featured_image_key IS NOT NULL) AND (featured_image_type IS NOT NULL) AND (featured_image_type = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/webp'::text]))))),
    CONSTRAINT auction_soft_close_settings_check CHECK ((((soft_close_window_seconds IS NULL) AND (soft_close_duration_seconds IS NULL) AND (soft_close_cap IS NULL)) OR ((soft_close_window_seconds IS NOT NULL) AND (soft_close_duration_seconds IS NOT NULL) AND (soft_close_window_seconds ~ '^[1-9][0-9]*$'::text) AND (soft_close_duration_seconds ~ '^[1-9][0-9]*$'::text) AND ((soft_close_duration_seconds)::numeric >= (soft_close_window_seconds)::numeric) AND ((soft_close_cap IS NULL) OR (soft_close_cap ~ '^[1-9][0-9]*$'::text))))),
    CONSTRAINT auction_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);

ALTER TABLE ONLY auction_app.auction FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.auction OWNER TO auction_owner;

--
-- Name: validate_publication_details(auction_app.auction); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.validate_publication_details(item auction_app.auction) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
BEGIN
  IF item.title IS NULL OR btrim(item.title) = '' OR item.terms IS NULL OR btrim(item.terms) = ''
    OR item.starts_at IS NULL OR item.time_zone IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = item.time_zone)
    OR item.buyer_premium_percent IS NULL OR item.buyer_premium_percent < 0 OR item.buyer_premium_percent > 100
    OR item.deposit_required IS NULL OR (item.deposit_required AND (item.deposit_amount_cents IS NULL OR item.deposit_amount_cents <= 0))
    OR (NOT item.deposit_required AND item.deposit_amount_cents IS NOT NULL) THEN
    RAISE EXCEPTION 'auction details incomplete or invalid' USING ERRCODE = '22023';
  END IF;
END $$;


ALTER FUNCTION auction_app.validate_publication_details(item auction_app.auction) OWNER TO auction_owner;

--
-- Name: account; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.account (
    id uuid NOT NULL,
    is_active boolean NOT NULL
);

ALTER TABLE ONLY auction_app.account FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.account OWNER TO auction_owner;

--
-- Name: account_identity; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.account_identity (
    provider text NOT NULL COLLATE pg_catalog."C",
    pool text NOT NULL COLLATE pg_catalog."C",
    subject text NOT NULL COLLATE pg_catalog."C",
    account_id uuid NOT NULL,
    CONSTRAINT account_identity_pool_check CHECK ((pool ~ '[^[:space:]]'::text)),
    CONSTRAINT account_identity_provider_check CHECK ((provider = 'cognito'::text)),
    CONSTRAINT account_identity_subject_check CHECK ((subject ~ '[^[:space:]]'::text))
);

ALTER TABLE ONLY auction_app.account_identity FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.account_identity OWNER TO auction_owner;

--
-- Name: auctioneer_settings; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.auctioneer_settings (
    singleton boolean DEFAULT true NOT NULL,
    business_name text NOT NULL,
    tagline text NOT NULL,
    legal_name text NOT NULL,
    email text NOT NULL,
    phone text NOT NULL,
    website text NOT NULL,
    address text NOT NULL,
    pickup text NOT NULL,
    timezone text NOT NULL,
    default_buyer_premium_percent text DEFAULT ''::text NOT NULL,
    default_terms text DEFAULT ''::text NOT NULL,
    default_deposit_required text DEFAULT ''::text NOT NULL,
    default_deposit_amount_cents text DEFAULT ''::text NOT NULL,
    default_bid_increment_cents text DEFAULT ''::text NOT NULL,
    default_soft_close_window_seconds text DEFAULT ''::text NOT NULL,
    default_soft_close_duration_seconds text DEFAULT ''::text NOT NULL,
    default_soft_close_cap text DEFAULT ''::text NOT NULL,
    default_collection_location text DEFAULT ''::text NOT NULL,
    currency text DEFAULT 'CAD'::text NOT NULL,
    registration_instructions text DEFAULT ''::text NOT NULL,
    site_header_color text DEFAULT '#34473a'::text NOT NULL,
    site_accent_color text DEFAULT '#a65d40'::text NOT NULL,
    site_background_color text DEFAULT '#fafaf6'::text NOT NULL,
    site_announcement text DEFAULT ''::text NOT NULL,
    catalogue_sort text DEFAULT 'lot_number'::text NOT NULL,
    home_heading text DEFAULT ''::text NOT NULL,
    home_intro text DEFAULT ''::text NOT NULL,
    hero_image text DEFAULT ''::text NOT NULL,
    hero_alt text DEFAULT ''::text NOT NULL,
    about text DEFAULT ''::text NOT NULL,
    footer_message text DEFAULT ''::text NOT NULL,
    help_url text DEFAULT ''::text NOT NULL,
    terms_url text DEFAULT ''::text NOT NULL,
    privacy_url text DEFAULT ''::text NOT NULL,
    instagram_url text DEFAULT ''::text NOT NULL,
    facebook_url text DEFAULT ''::text NOT NULL,
    default_closing_type text DEFAULT 'soft'::text NOT NULL,
    CONSTRAINT auctioneer_settings_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT auctioneer_settings_default_closing_type_check CHECK ((default_closing_type = ANY (ARRAY['hard'::text, 'soft'::text]))),
    CONSTRAINT auctioneer_settings_singleton_check CHECK (singleton),
    CONSTRAINT settings_default_deposit_check CHECK (((default_deposit_required = ANY (ARRAY[''::text, 'yes'::text, 'no'::text])) AND
CASE
    WHEN (default_deposit_required = 'yes'::text) THEN (default_deposit_amount_cents ~ '^[1-9][0-9]*$'::text)
    ELSE (default_deposit_amount_cents = ''::text)
END)),
    CONSTRAINT settings_default_increment_check CHECK (((default_bid_increment_cents = ''::text) OR (default_bid_increment_cents ~ '^[1-9][0-9]*$'::text))),
    CONSTRAINT settings_default_premium_check CHECK (
CASE
    WHEN (default_buyer_premium_percent = ''::text) THEN true
    WHEN (default_buyer_premium_percent ~ '^[0-9]+(\.[0-9]{1,4})?$'::text) THEN ((default_buyer_premium_percent)::numeric <= (100)::numeric)
    ELSE false
END),
    CONSTRAINT settings_default_soft_close_check CHECK (
CASE
    WHEN ((default_soft_close_window_seconds = ''::text) AND (default_soft_close_duration_seconds = ''::text)) THEN (default_soft_close_cap = ''::text)
    WHEN ((default_soft_close_window_seconds ~ '^[1-9][0-9]*$'::text) AND (default_soft_close_duration_seconds ~ '^[1-9][0-9]*$'::text)) THEN (((default_soft_close_duration_seconds)::numeric >= (default_soft_close_window_seconds)::numeric) AND ((default_soft_close_cap = ''::text) OR (default_soft_close_cap ~ '^[1-9][0-9]*$'::text)))
    ELSE false
END)
);

ALTER TABLE ONLY auction_app.auctioneer_settings FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.auctioneer_settings OWNER TO auction_owner;

--
-- Name: auctioneer_settings_audit; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.auctioneer_settings_audit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_id uuid NOT NULL,
    occurred_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    previous_settings jsonb
);

ALTER TABLE ONLY auction_app.auctioneer_settings_audit FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.auctioneer_settings_audit OWNER TO auction_owner;

--
-- Name: lot; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.lot (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    auction_id uuid NOT NULL,
    number integer NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    title text NOT NULL,
    description text,
    opening_bid_cents bigint NOT NULL,
    increment_cents bigint NOT NULL,
    CONSTRAINT lot_increment_cents_check CHECK ((increment_cents > 0)),
    CONSTRAINT lot_number_check CHECK ((number > 0)),
    CONSTRAINT lot_opening_bid_cents_check CHECK ((opening_bid_cents >= 0)),
    CONSTRAINT lot_title_check CHECK ((title ~ '[^[:space:]]'::text)),
    CONSTRAINT lot_version_check CHECK ((version > 0))
);

ALTER TABLE ONLY auction_app.lot FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.lot OWNER TO auction_owner;

--
-- Name: lot_audit; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.lot_audit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    lot_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    action text NOT NULL,
    occurred_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    photo_id uuid,
    previous_photo_ordinal integer,
    photo_ordinal integer
);

ALTER TABLE ONLY auction_app.lot_audit FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.lot_audit OWNER TO auction_owner;

--
-- Name: lot_photo; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.lot_photo (
    id uuid NOT NULL,
    lot_id uuid NOT NULL,
    image_type text NOT NULL,
    ordinal integer NOT NULL,
    CONSTRAINT lot_photo_image_type_check CHECK ((image_type = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/webp'::text]))),
    CONSTRAINT lot_photo_ordinal_check CHECK ((ordinal > 0))
);

ALTER TABLE ONLY auction_app.lot_photo FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.lot_photo OWNER TO auction_owner;

--
-- Name: publication_audit; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.publication_audit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    auction_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    action text NOT NULL,
    occurred_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    previous_terms text,
    previous_terms_version integer,
    previous_seller_id uuid,
    seller_id uuid,
    previous_image_key uuid,
    image_key uuid,
    previous_soft_close jsonb,
    soft_close jsonb
);

ALTER TABLE ONLY auction_app.publication_audit FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.publication_audit OWNER TO auction_owner;

--
-- Name: registration; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.registration (
    id uuid NOT NULL,
    bidder_account_id uuid NOT NULL,
    auction_id uuid NOT NULL,
    review_status text NOT NULL,
    rejection_reason text,
    missing_requirements text[],
    next_action text,
    CONSTRAINT registration_check CHECK (
CASE
    WHEN (review_status = 'rejected'::text) THEN ((rejection_reason IS NOT NULL) AND (rejection_reason ~ '[^[:space:]]'::text))
    ELSE (rejection_reason IS NULL)
END),
    CONSTRAINT registration_review_status_check CHECK ((review_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);

ALTER TABLE ONLY auction_app.registration FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.registration OWNER TO auction_owner;

--
-- Name: seller; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.seller (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    contact_person text,
    email text,
    phone text,
    mailing_address text,
    notes text,
    CONSTRAINT seller_name_check CHECK ((btrim(name) <> ''::text))
);

ALTER TABLE ONLY auction_app.seller FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.seller OWNER TO auction_owner;

--
-- Name: seller_audit; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.seller_audit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    action text NOT NULL,
    occurred_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY auction_app.seller_audit FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.seller_audit OWNER TO auction_owner;

--
-- Name: staff_account; Type: TABLE; Schema: auction_app; Owner: auction_owner
--

CREATE TABLE auction_app.staff_account (
    account_id uuid NOT NULL
);

ALTER TABLE ONLY auction_app.staff_account FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.staff_account OWNER TO auction_owner;

--
-- Name: account_identity account_identity_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.account_identity
    ADD CONSTRAINT account_identity_pkey PRIMARY KEY (provider, pool, subject);


--
-- Name: account account_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.account
    ADD CONSTRAINT account_pkey PRIMARY KEY (id);


--
-- Name: auction auction_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.auction
    ADD CONSTRAINT auction_pkey PRIMARY KEY (id);


--
-- Name: auctioneer_settings_audit auctioneer_settings_audit_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.auctioneer_settings_audit
    ADD CONSTRAINT auctioneer_settings_audit_pkey PRIMARY KEY (id);


--
-- Name: auctioneer_settings auctioneer_settings_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.auctioneer_settings
    ADD CONSTRAINT auctioneer_settings_pkey PRIMARY KEY (singleton);


--
-- Name: lot lot_auction_id_number_key; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot
    ADD CONSTRAINT lot_auction_id_number_key UNIQUE (auction_id, number);


--
-- Name: lot_audit lot_audit_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot_audit
    ADD CONSTRAINT lot_audit_pkey PRIMARY KEY (id);


--
-- Name: lot_photo lot_photo_lot_id_ordinal_key; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot_photo
    ADD CONSTRAINT lot_photo_lot_id_ordinal_key UNIQUE (lot_id, ordinal) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: lot_photo lot_photo_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot_photo
    ADD CONSTRAINT lot_photo_pkey PRIMARY KEY (id);


--
-- Name: lot lot_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot
    ADD CONSTRAINT lot_pkey PRIMARY KEY (id);


--
-- Name: publication_audit publication_audit_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.publication_audit
    ADD CONSTRAINT publication_audit_pkey PRIMARY KEY (id);


--
-- Name: registration registration_bidder_account_id_auction_id_key; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.registration
    ADD CONSTRAINT registration_bidder_account_id_auction_id_key UNIQUE (bidder_account_id, auction_id);


--
-- Name: registration registration_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.registration
    ADD CONSTRAINT registration_pkey PRIMARY KEY (id);


--
-- Name: seller_audit seller_audit_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.seller_audit
    ADD CONSTRAINT seller_audit_pkey PRIMARY KEY (id);


--
-- Name: seller seller_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.seller
    ADD CONSTRAINT seller_pkey PRIMARY KEY (id);


--
-- Name: staff_account staff_account_pkey; Type: CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.staff_account
    ADD CONSTRAINT staff_account_pkey PRIMARY KEY (account_id);


--
-- Name: account_identity_account_id_idx; Type: INDEX; Schema: auction_app; Owner: auction_owner
--

CREATE INDEX account_identity_account_id_idx ON auction_app.account_identity USING btree (account_id);


--
-- Name: registration_auction_id_idx; Type: INDEX; Schema: auction_app; Owner: auction_owner
--

CREATE INDEX registration_auction_id_idx ON auction_app.registration USING btree (auction_id);


--
-- Name: account_identity account_identity_account_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.account_identity
    ADD CONSTRAINT account_identity_account_id_fkey FOREIGN KEY (account_id) REFERENCES auction_app.account(id);


--
-- Name: auction auction_seller_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.auction
    ADD CONSTRAINT auction_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES auction_app.seller(id);


--
-- Name: auctioneer_settings_audit auctioneer_settings_audit_actor_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.auctioneer_settings_audit
    ADD CONSTRAINT auctioneer_settings_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auction_app.account(id);


--
-- Name: lot lot_auction_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot
    ADD CONSTRAINT lot_auction_id_fkey FOREIGN KEY (auction_id) REFERENCES auction_app.auction(id);


--
-- Name: lot_audit lot_audit_actor_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot_audit
    ADD CONSTRAINT lot_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auction_app.account(id);


--
-- Name: lot_audit lot_audit_lot_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot_audit
    ADD CONSTRAINT lot_audit_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES auction_app.lot(id);


--
-- Name: lot_photo lot_photo_lot_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.lot_photo
    ADD CONSTRAINT lot_photo_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES auction_app.lot(id);


--
-- Name: publication_audit publication_audit_actor_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.publication_audit
    ADD CONSTRAINT publication_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auction_app.account(id);


--
-- Name: publication_audit publication_audit_auction_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.publication_audit
    ADD CONSTRAINT publication_audit_auction_id_fkey FOREIGN KEY (auction_id) REFERENCES auction_app.auction(id);


--
-- Name: publication_audit publication_audit_previous_seller_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.publication_audit
    ADD CONSTRAINT publication_audit_previous_seller_id_fkey FOREIGN KEY (previous_seller_id) REFERENCES auction_app.seller(id);


--
-- Name: publication_audit publication_audit_seller_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.publication_audit
    ADD CONSTRAINT publication_audit_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES auction_app.seller(id);


--
-- Name: registration registration_auction_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.registration
    ADD CONSTRAINT registration_auction_id_fkey FOREIGN KEY (auction_id) REFERENCES auction_app.auction(id);


--
-- Name: registration registration_bidder_account_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.registration
    ADD CONSTRAINT registration_bidder_account_id_fkey FOREIGN KEY (bidder_account_id) REFERENCES auction_app.account(id);


--
-- Name: seller_audit seller_audit_actor_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.seller_audit
    ADD CONSTRAINT seller_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auction_app.account(id);


--
-- Name: seller_audit seller_audit_seller_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.seller_audit
    ADD CONSTRAINT seller_audit_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES auction_app.seller(id);


--
-- Name: staff_account staff_account_account_id_fkey; Type: FK CONSTRAINT; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE ONLY auction_app.staff_account
    ADD CONSTRAINT staff_account_account_id_fkey FOREIGN KEY (account_id) REFERENCES auction_app.account(id);


--
-- Name: account; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.account ENABLE ROW LEVEL SECURITY;

--
-- Name: account_identity; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.account_identity ENABLE ROW LEVEL SECURITY;

--
-- Name: account active_account_for_context; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY active_account_for_context ON auction_app.account FOR SELECT TO bidder_read USING ((is_active AND (EXISTS ( SELECT 1
   FROM auction_app.account_identity identity
  WHERE (identity.account_id = account.id)))));


--
-- Name: auction; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.auction ENABLE ROW LEVEL SECURITY;

--
-- Name: auction auction_owner_access; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY auction_owner_access ON auction_app.auction TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.staff_account))) WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account)));


--
-- Name: auction auction_public_read; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY auction_public_read ON auction_app.auction FOR SELECT TO public_read USING ((status = 'published'::text));


--
-- Name: auction auction_staff_read; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY auction_staff_read ON auction_app.auction FOR SELECT TO staff_runtime USING ((EXISTS ( SELECT 1
   FROM auction_app.staff_account)));


--
-- Name: auctioneer_settings; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.auctioneer_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: auctioneer_settings_audit; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.auctioneer_settings_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: publication_audit audit_owner_draft_delete; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY audit_owner_draft_delete ON auction_app.publication_audit FOR DELETE TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.auction a
  WHERE ((a.id = publication_audit.auction_id) AND (a.status = 'draft'::text) AND (a.published_at IS NULL)))));


--
-- Name: publication_audit audit_owner_draft_select; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY audit_owner_draft_select ON auction_app.publication_audit FOR SELECT TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.auction a
  WHERE ((a.id = publication_audit.auction_id) AND (a.status = 'draft'::text) AND (a.published_at IS NULL)))));


--
-- Name: publication_audit audit_owner_insert; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY audit_owner_insert ON auction_app.publication_audit FOR INSERT TO auction_owner WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account s
  WHERE (s.account_id = publication_audit.actor_id))));


--
-- Name: account_identity identity_for_context; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY identity_for_context ON auction_app.account_identity FOR SELECT TO bidder_read USING (((provider = NULLIF(current_setting('auctionpro.provider'::text, true), ''::text)) AND (pool = NULLIF(current_setting('auctionpro.pool'::text, true), ''::text)) AND (subject = NULLIF(current_setting('auctionpro.subject'::text, true), ''::text))));


--
-- Name: lot; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.lot ENABLE ROW LEVEL SECURITY;

--
-- Name: lot_audit; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.lot_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: lot_audit lot_audit_owner_draft_delete; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY lot_audit_owner_draft_delete ON auction_app.lot_audit FOR DELETE TO auction_owner USING ((EXISTS ( SELECT 1
   FROM (auction_app.lot l
     JOIN auction_app.auction a ON ((a.id = l.auction_id)))
  WHERE ((l.id = lot_audit.lot_id) AND (a.status = 'draft'::text) AND (a.published_at IS NULL)))));


--
-- Name: lot_audit lot_audit_owner_draft_select; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY lot_audit_owner_draft_select ON auction_app.lot_audit FOR SELECT TO auction_owner USING ((EXISTS ( SELECT 1
   FROM (auction_app.lot l
     JOIN auction_app.auction a ON ((a.id = l.auction_id)))
  WHERE ((l.id = lot_audit.lot_id) AND (a.status = 'draft'::text) AND (a.published_at IS NULL)))));


--
-- Name: lot_audit lot_audit_owner_insert; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY lot_audit_owner_insert ON auction_app.lot_audit FOR INSERT TO auction_owner WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account s
  WHERE (s.account_id = lot_audit.actor_id))));


--
-- Name: lot lot_owner_access; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY lot_owner_access ON auction_app.lot TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.staff_account))) WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account)));


--
-- Name: lot_photo; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.lot_photo ENABLE ROW LEVEL SECURITY;

--
-- Name: lot_photo lot_photo_owner; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY lot_photo_owner ON auction_app.lot_photo TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.staff_account))) WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account)));


--
-- Name: account owner_account; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY owner_account ON auction_app.account FOR SELECT TO auction_owner USING ((is_active AND (EXISTS ( SELECT 1
   FROM auction_app.account_identity i
  WHERE (i.account_id = account.id)))));


--
-- Name: account owner_account_lock; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY owner_account_lock ON auction_app.account FOR UPDATE TO auction_owner USING ((is_active AND (EXISTS ( SELECT 1
   FROM auction_app.account_identity i
  WHERE (i.account_id = account.id))))) WITH CHECK ((is_active AND (EXISTS ( SELECT 1
   FROM auction_app.account_identity i
  WHERE (i.account_id = account.id)))));


--
-- Name: account_identity owner_identity; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY owner_identity ON auction_app.account_identity FOR SELECT TO auction_owner USING (((provider = NULLIF(current_setting('auctionpro.provider'::text, true), ''::text)) AND (pool = NULLIF(current_setting('auctionpro.pool'::text, true), ''::text)) AND (subject = NULLIF(current_setting('auctionpro.subject'::text, true), ''::text))));


--
-- Name: staff_account owner_staff; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY owner_staff ON auction_app.staff_account FOR SELECT TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.account a
  WHERE (a.id = staff_account.account_id))));


--
-- Name: publication_audit; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.publication_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: registration; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.registration ENABLE ROW LEVEL SECURITY;

--
-- Name: registration registration_for_owner; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY registration_for_owner ON auction_app.registration FOR SELECT TO bidder_read USING ((EXISTS ( SELECT 1
   FROM auction_app.account active_account
  WHERE (active_account.id = registration.bidder_account_id))));


--
-- Name: registration registration_owner_draft_delete; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY registration_owner_draft_delete ON auction_app.registration FOR DELETE TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.auction a
  WHERE ((a.id = registration.auction_id) AND (a.status = 'draft'::text) AND (a.published_at IS NULL)))));


--
-- Name: registration registration_owner_draft_select; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY registration_owner_draft_select ON auction_app.registration FOR SELECT TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.auction a
  WHERE ((a.id = registration.auction_id) AND (a.status = 'draft'::text) AND (a.published_at IS NULL)))));


--
-- Name: seller; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.seller ENABLE ROW LEVEL SECURITY;

--
-- Name: seller_audit; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.seller_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: seller_audit seller_audit_owner_insert; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY seller_audit_owner_insert ON auction_app.seller_audit FOR INSERT TO auction_owner WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account
  WHERE (staff_account.account_id = seller_audit.actor_id))));


--
-- Name: seller seller_owner; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY seller_owner ON auction_app.seller TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.staff_account))) WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account)));


--
-- Name: seller seller_staff_read; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY seller_staff_read ON auction_app.seller FOR SELECT TO staff_runtime USING ((EXISTS ( SELECT 1
   FROM auction_app.staff_account)));


--
-- Name: auctioneer_settings_audit settings_audit_insert; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY settings_audit_insert ON auction_app.auctioneer_settings_audit FOR INSERT TO auction_owner WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account
  WHERE (staff_account.account_id = auctioneer_settings_audit.actor_id))));


--
-- Name: auctioneer_settings settings_owner; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY settings_owner ON auction_app.auctioneer_settings TO auction_owner USING ((EXISTS ( SELECT 1
   FROM auction_app.staff_account))) WITH CHECK ((EXISTS ( SELECT 1
   FROM auction_app.staff_account)));


--
-- Name: staff_account; Type: ROW SECURITY; Schema: auction_app; Owner: auction_owner
--

ALTER TABLE auction_app.staff_account ENABLE ROW LEVEL SECURITY;

--
-- Name: account staff_active_account_for_context; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY staff_active_account_for_context ON auction_app.account FOR SELECT TO staff_runtime USING ((is_active AND (EXISTS ( SELECT 1
   FROM auction_app.account_identity identity
  WHERE (identity.account_id = account.id)))));


--
-- Name: account_identity staff_identity_for_context; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY staff_identity_for_context ON auction_app.account_identity FOR SELECT TO staff_runtime USING (((provider = NULLIF(current_setting('auctionpro.provider'::text, true), ''::text)) AND (pool = NULLIF(current_setting('auctionpro.pool'::text, true), ''::text)) AND (subject = NULLIF(current_setting('auctionpro.subject'::text, true), ''::text))));


--
-- Name: staff_account staff_membership_for_context; Type: POLICY; Schema: auction_app; Owner: auction_owner
--

CREATE POLICY staff_membership_for_context ON auction_app.staff_account FOR SELECT TO staff_runtime USING ((EXISTS ( SELECT 1
   FROM auction_app.account active_account
  WHERE (active_account.id = staff_account.account_id))));


--
-- Name: SCHEMA auction_app; Type: ACL; Schema: -; Owner: auction_owner
--

GRANT USAGE ON SCHEMA auction_app TO bidder_read;
GRANT USAGE ON SCHEMA auction_app TO staff_runtime;
GRANT USAGE ON SCHEMA auction_app TO public_read;


--
-- Name: FUNCTION add_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, content_type text); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.add_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, content_type text) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.add_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, content_type text) TO staff_runtime;


--
-- Name: FUNCTION create_draft(); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.create_draft() FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.create_draft() TO staff_runtime;


--
-- Name: FUNCTION create_draft_lot(draft uuid, lot_title text, lot_description text, opening_bid bigint, increment bigint); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.create_draft_lot(draft uuid, lot_title text, lot_description text, opening_bid bigint, increment bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.create_draft_lot(draft uuid, lot_title text, lot_description text, opening_bid bigint, increment bigint) TO staff_runtime;


--
-- Name: FUNCTION create_draft_with_currency(chosen_currency text); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.create_draft_with_currency(chosen_currency text) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.create_draft_with_currency(chosen_currency text) TO staff_runtime;


--
-- Name: FUNCTION create_seller(data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.create_seller(data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.create_seller(data jsonb) TO staff_runtime;


--
-- Name: FUNCTION delete_draft(draft uuid, expected_version integer); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.delete_draft(draft uuid, expected_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.delete_draft(draft uuid, expected_version integer) TO staff_runtime;


--
-- Name: FUNCTION delete_draft_with_images(draft uuid, expected_version integer); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.delete_draft_with_images(draft uuid, expected_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.delete_draft_with_images(draft uuid, expected_version integer) TO staff_runtime;


--
-- Name: FUNCTION edit_draft_lot(draft uuid, target_lot uuid, expected_version integer, lot_title text, lot_description text, opening_bid bigint, increment bigint); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.edit_draft_lot(draft uuid, target_lot uuid, expected_version integer, lot_title text, lot_description text, opening_bid bigint, increment bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.edit_draft_lot(draft uuid, target_lot uuid, expected_version integer, lot_title text, lot_description text, opening_bid bigint, increment bigint) TO staff_runtime;


--
-- Name: FUNCTION edit_seller(seller_key uuid, data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.edit_seller(seller_key uuid, data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.edit_seller(seller_key uuid, data jsonb) TO staff_runtime;


--
-- Name: FUNCTION list_draft_lot_photos(draft uuid, target uuid); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.list_draft_lot_photos(draft uuid, target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.list_draft_lot_photos(draft uuid, target uuid) TO staff_runtime;


--
-- Name: FUNCTION list_draft_lots(draft uuid); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.list_draft_lots(draft uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.list_draft_lots(draft uuid) TO staff_runtime;


--
-- Name: FUNCTION lock_staff_actor(); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.lock_staff_actor() FROM PUBLIC;


--
-- Name: FUNCTION move_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, direction integer); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.move_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, direction integer) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.move_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid, direction integer) TO staff_runtime;


--
-- Name: FUNCTION publish_draft(draft uuid, expected_version integer); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) TO staff_runtime;


--
-- Name: FUNCTION read_auctioneer_settings(); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.read_auctioneer_settings() FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.read_auctioneer_settings() TO staff_runtime;


--
-- Name: FUNCTION remove_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.remove_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.remove_draft_lot_photo(draft uuid, target uuid, expected integer, photo uuid) TO staff_runtime;


--
-- Name: FUNCTION save_auction_details(draft uuid, expected_version integer, data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.save_auction_details(draft uuid, expected_version integer, data jsonb) FROM PUBLIC;


--
-- Name: FUNCTION save_auction_with_seller(draft uuid, expected_version integer, data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.save_auction_with_seller(draft uuid, expected_version integer, data jsonb) FROM PUBLIC;


--
-- Name: FUNCTION save_auction_with_soft_close(draft uuid, expected_version integer, data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.save_auction_with_soft_close(draft uuid, expected_version integer, data jsonb) FROM PUBLIC;


--
-- Name: FUNCTION save_auctioneer_settings(data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.save_auctioneer_settings(data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.save_auctioneer_settings(data jsonb) TO staff_runtime;


--
-- Name: FUNCTION save_draft(draft uuid, expected_version integer, data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) TO staff_runtime;


--
-- Name: FUNCTION set_auction_featured_image(target uuid, expected_version integer, new_key uuid, new_type text); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.set_auction_featured_image(target uuid, expected_version integer, new_key uuid, new_type text) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.set_auction_featured_image(target uuid, expected_version integer, new_key uuid, new_type text) TO staff_runtime;


--
-- Name: TABLE auction; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT ON TABLE auction_app.auction TO staff_runtime;


--
-- Name: COLUMN auction.id; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(id) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.status; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(status) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.title; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(title) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.starts_at; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(starts_at) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.time_zone; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(time_zone) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.terms; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(terms) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.terms_version; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(terms_version) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.currency; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(currency) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.buyer_premium_percent; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(buyer_premium_percent) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.deposit_required; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(deposit_required) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.deposit_amount_cents; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(deposit_amount_cents) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.published_at; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(published_at) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.description; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(description) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.closes_at; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(closes_at) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.collection_location; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(collection_location) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.collection_instructions; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(collection_instructions) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.featured_image_key; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(featured_image_key) ON TABLE auction_app.auction TO public_read;


--
-- Name: COLUMN auction.featured_image_type; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(featured_image_type) ON TABLE auction_app.auction TO public_read;


--
-- Name: FUNCTION validate_publication_details(item auction_app.auction); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.validate_publication_details(item auction_app.auction) FROM PUBLIC;


--
-- Name: COLUMN account.id; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(id) ON TABLE auction_app.account TO bidder_read;
GRANT SELECT(id) ON TABLE auction_app.account TO staff_runtime;


--
-- Name: COLUMN account.is_active; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(is_active) ON TABLE auction_app.account TO bidder_read;
GRANT SELECT(is_active) ON TABLE auction_app.account TO staff_runtime;


--
-- Name: COLUMN account_identity.provider; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(provider) ON TABLE auction_app.account_identity TO bidder_read;
GRANT SELECT(provider) ON TABLE auction_app.account_identity TO staff_runtime;


--
-- Name: COLUMN account_identity.pool; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(pool) ON TABLE auction_app.account_identity TO bidder_read;
GRANT SELECT(pool) ON TABLE auction_app.account_identity TO staff_runtime;


--
-- Name: COLUMN account_identity.subject; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(subject) ON TABLE auction_app.account_identity TO bidder_read;
GRANT SELECT(subject) ON TABLE auction_app.account_identity TO staff_runtime;


--
-- Name: COLUMN account_identity.account_id; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(account_id) ON TABLE auction_app.account_identity TO bidder_read;
GRANT SELECT(account_id) ON TABLE auction_app.account_identity TO staff_runtime;


--
-- Name: COLUMN registration.id; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(id) ON TABLE auction_app.registration TO bidder_read;


--
-- Name: COLUMN registration.bidder_account_id; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(bidder_account_id) ON TABLE auction_app.registration TO bidder_read;


--
-- Name: COLUMN registration.review_status; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(review_status) ON TABLE auction_app.registration TO bidder_read;


--
-- Name: COLUMN registration.rejection_reason; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(rejection_reason) ON TABLE auction_app.registration TO bidder_read;


--
-- Name: COLUMN registration.missing_requirements; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(missing_requirements) ON TABLE auction_app.registration TO bidder_read;


--
-- Name: COLUMN registration.next_action; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(next_action) ON TABLE auction_app.registration TO bidder_read;


--
-- Name: TABLE seller; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT ON TABLE auction_app.seller TO staff_runtime;


--
-- Name: COLUMN staff_account.account_id; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(account_id) ON TABLE auction_app.staff_account TO staff_runtime;


--
-- PostgreSQL database dump complete
--


