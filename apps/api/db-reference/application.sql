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
-- Name: create_draft(); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.create_draft() RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); draft uuid := pg_catalog.gen_random_uuid();
BEGIN
  INSERT INTO auction_app.auction (id) VALUES (draft);
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'created');
  RETURN draft;
END $$;


ALTER FUNCTION auction_app.create_draft() OWNER TO auction_owner;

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
  IF item.title IS NULL OR btrim(item.title) = '' OR item.terms IS NULL OR btrim(item.terms) = ''
    OR item.starts_at IS NULL OR item.starts_at <= clock_timestamp()
    OR item.time_zone IS NULL OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = item.time_zone)
    OR item.buyer_premium_percent IS NULL OR item.buyer_premium_percent < 0 OR item.buyer_premium_percent > 100
    OR item.deposit_required IS NULL OR (item.deposit_required AND (item.deposit_amount_cents IS NULL OR item.deposit_amount_cents <= 0))
    OR (NOT item.deposit_required AND item.deposit_amount_cents IS NOT NULL) THEN
    RAISE EXCEPTION 'publication details incomplete or invalid' USING ERRCODE = '22023';
  END IF;
  UPDATE auction_app.auction SET status = 'published', terms_version = 1,
    published_at = clock_timestamp(), version = version + 1 WHERE id = draft;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'published');
  RETURN item.version + 1;
END $$;


ALTER FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) OWNER TO auction_owner;

--
-- Name: save_draft(uuid, integer, jsonb); Type: FUNCTION; Schema: auction_app; Owner: auction_owner
--

CREATE FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'auction_app'
    AS $_$
DECLARE actor uuid := auction_app.lock_staff_actor(); previous auction_app.auction%ROWTYPE;
  updated auction_app.auction%ROWTYPE;
BEGIN
  IF (NULLIF(data->>'startsAt', '') IS NOT NULL AND data->>'startsAt' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$')
    OR (NULLIF(data->>'buyerPremiumPercent', '') IS NOT NULL AND data->>'buyerPremiumPercent' !~ '^[0-9]+(\.[0-9]{1,4})?$') THEN
    RAISE EXCEPTION 'invalid auction details' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO previous FROM auction_app.auction WHERE id = draft FOR NO KEY UPDATE;
  IF NOT FOUND OR previous.version <> expected_version THEN
    RAISE EXCEPTION 'auction changed or unavailable' USING ERRCODE = '40001';
  END IF;
  UPDATE auction_app.auction SET title = NULLIF(data->>'title', ''),
    starts_at = NULLIF(data->>'startsAt', '')::timestamptz,
    time_zone = NULLIF(data->>'timeZone', ''), terms = NULLIF(data->>'terms', ''),
    buyer_premium_percent = NULLIF(data->>'buyerPremiumPercent', '')::numeric,
    deposit_required = NULLIF(data->>'depositRequired', '')::boolean,
    deposit_amount_cents = NULLIF(data->>'depositAmountCents', '')::bigint,
    terms_version = CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM NULLIF(data->>'terms', '')
      THEN previous.terms_version + 1 ELSE previous.terms_version END,
    version = version + 1 WHERE id = draft RETURNING * INTO updated;
  IF updated.status = 'published' AND (
    updated.title IS NULL OR btrim(updated.title) = '' OR updated.terms IS NULL OR btrim(updated.terms) = ''
    OR updated.starts_at IS NULL OR updated.time_zone IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = updated.time_zone)
    OR updated.buyer_premium_percent IS NULL OR updated.buyer_premium_percent < 0 OR updated.buyer_premium_percent > 100
    OR updated.deposit_required IS NULL OR (updated.deposit_required AND (updated.deposit_amount_cents IS NULL OR updated.deposit_amount_cents <= 0))
    OR (NOT updated.deposit_required AND updated.deposit_amount_cents IS NOT NULL)
  ) THEN RAISE EXCEPTION 'auction details incomplete or invalid' USING ERRCODE = '22023'; END IF;
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action, previous_terms, previous_terms_version)
    VALUES (draft, actor, 'edited',
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms END,
      CASE WHEN previous.status = 'published' AND previous.terms IS DISTINCT FROM updated.terms THEN previous.terms_version END);
  RETURN updated.version;
END $_$;


ALTER FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) OWNER TO auction_owner;

SET default_tablespace = '';

SET default_table_access_method = heap;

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
    CONSTRAINT auction_currency_check CHECK ((currency = 'CAD'::text)),
    CONSTRAINT auction_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);

ALTER TABLE ONLY auction_app.auction FORCE ROW LEVEL SECURITY;


ALTER TABLE auction_app.auction OWNER TO auction_owner;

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
    previous_terms_version integer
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
-- Name: FUNCTION create_draft(); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.create_draft() FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.create_draft() TO staff_runtime;


--
-- Name: FUNCTION lock_staff_actor(); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.lock_staff_actor() FROM PUBLIC;


--
-- Name: FUNCTION publish_draft(draft uuid, expected_version integer); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.publish_draft(draft uuid, expected_version integer) TO staff_runtime;


--
-- Name: FUNCTION save_draft(draft uuid, expected_version integer, data jsonb); Type: ACL; Schema: auction_app; Owner: auction_owner
--

REVOKE ALL ON FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION auction_app.save_draft(draft uuid, expected_version integer, data jsonb) TO staff_runtime;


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
-- Name: COLUMN staff_account.account_id; Type: ACL; Schema: auction_app; Owner: auction_owner
--

GRANT SELECT(account_id) ON TABLE auction_app.staff_account TO staff_runtime;


--
-- PostgreSQL database dump complete
--


