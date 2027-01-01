import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';

// Append reviewed migrations here; previously applied migration text is immutable.
const migrations = [
  '001_registration.sql',
  '002_staff_access.sql',
  '003_publication.sql',
  '004_edit_published_auction.sql',
  '005_auction_details.sql',
  '006_auctioneer_settings.sql',
  '007_auction_defaults.sql',
  '008_settings_currency.sql',
  '009_auction_currency.sql',
  '010_registration_instructions.sql',
  '011_bidder_website_settings.sql',
  '012_delete_draft.sql',
  '013_shared_publication_validation.sql',
  '014_draft_lots.sql',
  '015_list_draft_lots.sql',
  '016_edit_draft_lot.sql',
  '017_auction_bid_defaults.sql',
  '018_lot_creation_bid_overrides.sql',
  '019_sellers.sql',
  '020_auction_seller.sql',
  '021_auction_featured_image.sql',
  '022_draft_lot_photos.sql',
  '023_delete_draft_contents.sql',
  '024_auction_soft_close_settings.sql',
  '025_closing_type_default.sql',
  '026_auction_closing_type.sql',
  '027_auction_initial_currency.sql',
];

export async function migrate(client: Client) {
  const role = await client.query(`SELECT session_user = 'auction_migrator'
    AND NOT login.rolsuper AND NOT login.rolbypassrls
    AND NOT login.rolcreatedb AND NOT login.rolcreaterole AND NOT login.rolreplication
    AND NOT owner.rolcanlogin AND NOT owner.rolsuper AND NOT owner.rolbypassrls
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members AS membership
      WHERE membership.member = login.oid AND membership.roleid <> owner.oid)
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members AS membership WHERE membership.member = owner.oid)
    AND pg_catalog.pg_has_role(session_user, owner.oid, 'MEMBER') AS safe
    FROM pg_catalog.pg_roles AS login CROSS JOIN pg_catalog.pg_roles AS owner
    WHERE login.rolname = session_user AND owner.rolname = 'auction_owner'`);
  if (role.rows[0]?.safe !== true) throw new Error('unsafe migration role');
  await client.query('SET ROLE auction_owner');
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('auctionpro:migrations'))",
    );
    await client.query(`CREATE SCHEMA IF NOT EXISTS auction_migrations;
      REVOKE ALL ON SCHEMA auction_migrations FROM PUBLIC;
      CREATE TABLE IF NOT EXISTS auction_migrations.history (
        name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    for (const name of migrations) {
      const sql = await readFile(new URL(`../../migrations/${name}`, import.meta.url), 'utf8');
      const digest = createHash('sha256').update(sql).digest('hex');
      const applied = await client.query(
        'SELECT sha256 FROM auction_migrations.history WHERE name = $1',
        [name],
      );
      if (applied.rowCount) {
        if (applied.rows[0].sha256 !== digest)
          throw new Error(`Applied migration has changed: ${name}`);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO auction_migrations.history (name, sha256) VALUES ($1, $2)', [
        name,
        digest,
      ]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.query('RESET ROLE');
  }
}
