-- Marker for the disposable Docker instance. It is not an authentication mechanism.
CREATE SCHEMA auctionpro_synthetic_guard;
REVOKE ALL ON SCHEMA auctionpro_synthetic_guard FROM PUBLIC;
CREATE TABLE auctionpro_synthetic_guard.marker (name text PRIMARY KEY);
INSERT INTO auctionpro_synthetic_guard.marker VALUES ('auctionpro-disposable-postgres-v1');
