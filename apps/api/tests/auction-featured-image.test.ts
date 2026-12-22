import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createFixture } from './support.ts';
import { withIdentity } from '../src/db/identity-transaction.ts';
import { migrate } from '../src/db/migrate.ts';

test('staff can attach a featured image to a draft without exposing it publicly', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const staff = new pg.Pool({ connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@') });
  const publicPool = new pg.Pool({ connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@') });
  const actor = randomUUID();
  const auction = randomUUID();
  const image = randomUUID();
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', ['cognito', fixture.config.issuer, 'image-staff', actor]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    await admin.query("INSERT INTO auction_app.auction (id, title, version) VALUES ($1, 'Synthetic auction', 1)", [auction]);
    const identity = { provider: 'cognito' as const, pool: fixture.config.issuer, subject: 'image-staff' };
    const result = await withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.set_auction_featured_image($1, $2, $3, $4)',
      [auction, 1, image, 'image/png'],
    ));
    assert.equal(result.rows[0].new_version, 2);
    const visible = await publicPool.query('SELECT featured_image_key FROM auction_app.auction WHERE id = $1', [auction]);
    assert.equal(visible.rowCount, 0);
    await assert.rejects(withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT auction_app.set_auction_featured_image($1, $2, $3, $4)',
      [auction, 1, randomUUID(), 'image/png'],
    )), (error: { code?: string }) => error.code === '40001');
    const audit = await admin.query("SELECT actor_id, image_key FROM auction_app.publication_audit WHERE auction_id = $1 AND action = 'featured_image_changed'", [auction]);
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0].actor_id, actor);
    assert.equal(audit.rows[0].image_key, image);
    await admin.query(`CREATE FUNCTION auction_app.reject_image_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$;
      CREATE TRIGGER reject_image_audit BEFORE INSERT ON auction_app.publication_audit
      FOR EACH ROW EXECUTE FUNCTION auction_app.reject_image_audit()`);
    await assert.rejects(withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT * FROM auction_app.set_auction_featured_image($1, $2, $3, $4)',
      [auction, 2, null, null],
    )));
    const unchanged = await admin.query('SELECT version, featured_image_key FROM auction_app.auction WHERE id = $1', [auction]);
    assert.deepEqual(unchanged.rows, [{ version: 2, featured_image_key: image }]);
    await admin.query('DROP TRIGGER reject_image_audit ON auction_app.publication_audit; DROP FUNCTION auction_app.reject_image_audit()');
    await admin.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [actor]);
    await assert.rejects(withIdentity(staff, identity, 'write', (client) => client.query(
      'SELECT auction_app.set_auction_featured_image($1, $2, $3, $4)',
      [auction, 2, null, null],
    )), (error: { code?: string }) => error.code === '42501');
  } finally {
    await Promise.all([staff.end(), publicPool.end(), admin.end()]);
    await fixture.close();
  }
});

test('featured image migration preserves an existing published auction on upgrade', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const owner = await fixture.ownerConnection();
  const migrator = await fixture.migratorConnection();
  const id = randomUUID();
  try {
    await owner.query(`DROP FUNCTION auction_app.set_auction_featured_image(uuid, integer, uuid, text);
      ALTER TABLE auction_app.publication_audit DROP COLUMN previous_image_key, DROP COLUMN image_key;
      ALTER TABLE auction_app.auction DROP COLUMN featured_image_key, DROP COLUMN featured_image_type;
      DELETE FROM auction_migrations.history WHERE name = '021_auction_featured_image.sql'`);
    await admin.query("INSERT INTO auction_app.auction (id, status, version, title, published_at) VALUES ($1, 'published', 2, 'Existing auction', now())", [id]);
    await migrate(migrator);
    await migrate(migrator);
    const result = await admin.query('SELECT title, version, featured_image_key, featured_image_type FROM auction_app.auction WHERE id = $1', [id]);
    assert.deepEqual(result.rows, [{ title: 'Existing auction', version: 2, featured_image_key: null, featured_image_type: null }]);
  } finally {
    await Promise.all([owner.end(), migrator.end(), admin.end()]);
    await fixture.close();
  }
});
