import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createFixture } from './support.ts';
import { withIdentity } from '../src/db/identity-transaction.ts';
import { migrate } from '../src/db/migrate.ts';
import { checkAuctionDatabases } from '../src/db/runtime-checks.ts';

test('staff can add a photo to a draft lot and its change is audited', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const staff = new pg.Pool({ connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@') });
  const actor = randomUUID(), auction = randomUUID(), lot = randomUUID(), photo = randomUUID();
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', ['cognito', fixture.config.issuer, 'photo-staff', actor]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    await admin.query("INSERT INTO auction_app.auction (id, title, version) VALUES ($1, 'Synthetic auction', 1)", [auction]);
    await admin.query("INSERT INTO auction_app.lot (id, auction_id, number, title, opening_bid_cents, increment_cents) VALUES ($1, $2, 1, 'Synthetic lot', 100, 10)", [lot, auction]);
    const identity = { provider: 'cognito' as const, pool: fixture.config.issuer, subject: 'photo-staff' };
    const result = await withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.add_draft_lot_photo($1, $2, $3, $4, $5)', [auction, lot, 1, photo, 'image/png'],
    ));
    assert.equal(result.rows[0].new_version, 2);
    const list = await withIdentity(staff, identity, 'write', (client) => client.query('SELECT * FROM auction_app.list_draft_lot_photos($1, $2)', [auction, lot]));
    assert.deepEqual(list.rows.map((row) => row.id), [photo]);
    const second = randomUUID();
    await withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.add_draft_lot_photo($1, $2, $3, $4, $5)', [auction, lot, 2, second, 'image/jpeg'],
    ));
    await withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.move_draft_lot_photo($1, $2, $3, $4, $5)', [auction, lot, 3, second, -1],
    ));
    const moved = await withIdentity(staff, identity, 'write', (client) => client.query('SELECT * FROM auction_app.list_draft_lot_photos($1, $2)', [auction, lot]));
    assert.deepEqual(moved.rows.map((row) => row.id), [second, photo]);
    await withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.remove_draft_lot_photo($1, $2, $3, $4)', [auction, lot, 4, second],
    ));
    const remaining = await withIdentity(staff, identity, 'write', (client) => client.query('SELECT * FROM auction_app.list_draft_lot_photos($1, $2)', [auction, lot]));
    assert.deepEqual(remaining.rows.map((row) => row.id), [photo]);
    await assert.rejects(withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.remove_draft_lot_photo($1, $2, $3, $4)', [auction, lot, 4, photo],
    )), (error: { code?: string }) => error.code === '40001');
    await assert.rejects(withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.list_draft_lot_photos($1, $2)', [auction, randomUUID()],
    )), (error: { code?: string }) => error.code === '40001');
    await assert.rejects(staff.query('SELECT * FROM auction_app.lot_photo'), (error: { code?: string }) => error.code === '42501');
    const concurrent = await Promise.allSettled([randomUUID(), randomUUID()].map((key) =>
      withIdentity(staff, identity, 'write', (client) => client.query(
        'SELECT * FROM auction_app.add_draft_lot_photo($1, $2, $3, $4, $5)', [auction, lot, 5, key, 'image/png'],
      )),
    ));
    assert.equal(concurrent.filter((item) => item.status === 'fulfilled').length, 1);
    const rejected = concurrent.find((item) => item.status === 'rejected') as PromiseRejectedResult;
    assert.equal(rejected.reason.code, '40001');
    const audit = await admin.query("SELECT actor_id FROM auction_app.lot_audit WHERE lot_id = $1 AND action = 'photo_added'", [lot]);
    assert.equal(audit.rows[0].actor_id, actor);
    await admin.query(`CREATE FUNCTION auction_app.reject_photo_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$;
      CREATE TRIGGER reject_photo_audit BEFORE INSERT ON auction_app.lot_audit FOR EACH ROW EXECUTE FUNCTION auction_app.reject_photo_audit()`);
    await assert.rejects(withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.remove_draft_lot_photo($1, $2, $3, $4)', [auction, lot, 6, photo],
    )));
    const unchanged = await admin.query('SELECT version FROM auction_app.lot WHERE id = $1', [lot]);
    assert.equal(unchanged.rows[0].version, 6);
    const afterFailure = await withIdentity(staff, identity, 'write', (client) => client.query('SELECT * FROM auction_app.list_draft_lot_photos($1, $2)', [auction, lot]));
    assert.equal(afterFailure.rows.some((row) => row.id === photo), true);
    await admin.query('DROP TRIGGER reject_photo_audit ON auction_app.lot_audit; DROP FUNCTION auction_app.reject_photo_audit()');
    await admin.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [actor]);
    await assert.rejects(withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.list_draft_lot_photos($1, $2)', [auction, lot],
    )), (error: { code?: string }) => error.code === '42501');
  } finally {
    await Promise.all([staff.end(), admin.end()]);
    await fixture.close();
  }
});

test('lot photo migration preserves existing lots and runtime checks enforce its protection', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection(), owner = await fixture.ownerConnection(), migrator = await fixture.migratorConnection();
  const staff = new pg.Pool({ connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@') });
  const publicPool = new pg.Pool({ connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@') });
  const auction = randomUUID(), lot = randomUUID();
  try {
    await owner.query(`DROP FUNCTION auction_app.add_draft_lot_photo(uuid, uuid, integer, uuid, text);
      DROP FUNCTION auction_app.list_draft_lot_photos(uuid, uuid);
      DROP FUNCTION auction_app.move_draft_lot_photo(uuid, uuid, integer, uuid, integer);
      DROP FUNCTION auction_app.remove_draft_lot_photo(uuid, uuid, integer, uuid);
      DROP TABLE auction_app.lot_photo;
      ALTER TABLE auction_app.lot_audit DROP COLUMN photo_id, DROP COLUMN previous_photo_ordinal, DROP COLUMN photo_ordinal;
      DELETE FROM auction_migrations.history WHERE name = '022_draft_lot_photos.sql'`);
    await admin.query("INSERT INTO auction_app.auction (id, version) VALUES ($1, 1)", [auction]);
    await admin.query("INSERT INTO auction_app.lot (id, auction_id, number, title, opening_bid_cents, increment_cents) VALUES ($1, $2, 1, 'Existing lot', 100, 10)", [lot, auction]);
    await migrate(migrator); await migrate(migrator);
    const result = await admin.query('SELECT title, version FROM auction_app.lot WHERE id = $1', [lot]);
    assert.deepEqual(result.rows, [{ title: 'Existing lot', version: 1 }]);
    await checkAuctionDatabases(staff, publicPool);
    await owner.query('ALTER TABLE auction_app.lot_photo NO FORCE ROW LEVEL SECURITY');
    await assert.rejects(checkAuctionDatabases(staff, publicPool), /unsafe publication/);
  } finally {
    await Promise.all([staff.end(), publicPool.end(), admin.end(), owner.end(), migrator.end()]);
    await fixture.close();
  }
});
