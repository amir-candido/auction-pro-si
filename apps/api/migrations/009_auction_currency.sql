ALTER TABLE auction_app.auction DROP CONSTRAINT auction_currency_check;
ALTER TABLE auction_app.auction ADD CONSTRAINT auction_currency_check CHECK (currency ~ '^[A-Z]{3}$');

CREATE OR REPLACE FUNCTION auction_app.create_draft() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auction_app AS $$
DECLARE actor uuid := auction_app.lock_staff_actor(); draft uuid := pg_catalog.gen_random_uuid();
  default_currency text;
BEGIN
  SELECT currency INTO default_currency FROM auction_app.auctioneer_settings WHERE singleton;
  INSERT INTO auction_app.auction (id, currency) VALUES (draft, coalesce(default_currency, 'CAD'));
  INSERT INTO auction_app.publication_audit (auction_id, actor_id, action) VALUES (draft, actor, 'created');
  RETURN draft;
END $$;
