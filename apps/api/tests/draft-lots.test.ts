import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createFixture } from './support.ts';
import { migrate } from '../src/db/migrate.ts';
import { checkAuctionDatabases } from '../src/db/runtime-checks.ts';

test('closing type migration preserves existing unspecified soft-close settings', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const migrator = await fixture.migratorConnection();
  const draft = randomUUID();
  try {
    await admin.query(`DROP FUNCTION auction_app.save_draft(uuid, integer, jsonb);
      ALTER FUNCTION auction_app.save_auction_with_soft_close(uuid, integer, jsonb) RENAME TO save_draft;
      GRANT EXECUTE ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) TO staff_runtime;
      ALTER TABLE auction_app.auction DROP CONSTRAINT auction_closing_type_check, DROP COLUMN closing_type, DROP COLUMN closing_scope;
      DELETE FROM auction_migrations.history WHERE name = '026_auction_closing_type.sql'`);
    await admin.query("INSERT INTO auction_app.auction (id, title, version, soft_close_window_seconds, soft_close_duration_seconds) VALUES ($1, 'Existing draft', 1, '120', '180')", [draft]);
    await migrate(migrator);
    assert.deepEqual((await admin.query('SELECT closing_type, closing_scope, soft_close_window_seconds, soft_close_duration_seconds FROM auction_app.auction WHERE id = $1', [draft])).rows,
      [{ closing_type: null, closing_scope: null, soft_close_window_seconds: '120', soft_close_duration_seconds: '180' }]);
    assert.equal((await admin.query("SELECT has_function_privilege('staff_runtime', 'auction_app.save_auction_with_soft_close(uuid,integer,jsonb)', 'EXECUTE') AS allowed")).rows[0].allowed, false);
  } finally {
    await migrator.end(); await admin.end(); await fixture.close();
  }
});

test('soft-close settings migration preserves an existing auction on upgrade', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const migrator = await fixture.migratorConnection();
  const draft = randomUUID();
  try {
    await admin.query(`DROP FUNCTION auction_app.save_draft(uuid, integer, jsonb);
      ALTER FUNCTION auction_app.save_auction_with_seller(uuid, integer, jsonb) RENAME TO save_draft;
      GRANT EXECUTE ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) TO staff_runtime;
      ALTER TABLE auction_app.publication_audit DROP COLUMN previous_soft_close, DROP COLUMN soft_close;
      ALTER TABLE auction_app.auction DROP CONSTRAINT auction_soft_close_settings_check,
        DROP COLUMN soft_close_window_seconds, DROP COLUMN soft_close_duration_seconds, DROP COLUMN soft_close_cap;
      DELETE FROM auction_migrations.history WHERE name = '024_auction_soft_close_settings.sql'`);
    await admin.query("INSERT INTO auction_app.auction (id, title, version) VALUES ($1, 'Existing draft', 1)", [draft]);
    await migrate(migrator);
    assert.deepEqual((await admin.query('SELECT title, soft_close_window_seconds FROM auction_app.auction WHERE id = $1', [draft])).rows,
      [{ title: 'Existing draft', soft_close_window_seconds: null }]);
    assert.equal((await admin.query("SELECT has_function_privilege('staff_runtime', 'auction_app.save_auction_with_seller(uuid,integer,jsonb)', 'EXECUTE') AS allowed")).rows[0].allowed, false);
  } finally {
    await migrator.end();
    await admin.end();
    await fixture.close();
  }
});

test('active staff can create, list and edit a numbered draft lot', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const actor = randomUUID();
  const issuer = fixture.config.issuer;
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      issuer,
      'lot-staff',
      actor,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true),
      set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'lot-staff', true)`,
      [issuer],
    );
    const draft = (await client.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
    await client.query('SAVEPOINT unsaved_list');
    await assert.rejects(
      client.query('SELECT * FROM auction_app.list_draft_lots($1)', [draft]),
      (error: { code?: string }) => error.code === '40001',
    );
    await client.query('ROLLBACK TO SAVEPOINT unsaved_list');
    await client.query('SAVEPOINT unsaved_edit');
    await assert.rejects(
      client.query('SELECT auction_app.edit_draft_lot($1, $2, 1, $3, null, 1000, 100)', [
        draft,
        randomUUID(),
        'Too early',
      ]),
      (error: { code?: string }) => error.code === '40001',
    );
    await client.query('ROLLBACK TO SAVEPOINT unsaved_edit');
    await client.query('SAVEPOINT unsaved_draft');
    await assert.rejects(
      client.query('SELECT * FROM auction_app.create_draft_lot($1, $2, $3, $4, $5)', [
        draft,
        'Too early',
        null,
        '1000',
        '100',
      ]),
      (error: { code?: string }) => error.code === '40001',
    );
    await client.query('ROLLBACK TO SAVEPOINT unsaved_draft');
    await client.query('SELECT auction_app.save_draft($1, 0, $2::jsonb)', [
      draft,
      JSON.stringify({ title: 'Synthetic auction', defaultOpeningBidCents: '1000', defaultBidIncrementCents: '100' }),
    ]);
    await client.query('SAVEPOINT blank_title');
    await assert.rejects(
      client.query('SELECT * FROM auction_app.create_draft_lot($1, $2, null, 1000, 100)', [
        draft,
        '\t\n',
      ]),
      (error: { code?: string }) => error.code === '23514',
    );
    await client.query('ROLLBACK TO SAVEPOINT blank_title');
    const lot = await client.query(
      'SELECT * FROM auction_app.create_draft_lot($1, $2, $3, $4, $5)',
      [draft, 'Synthetic item', null, '1000', '100'],
    );
    assert.equal(lot.rows[0].number, 1);
    const listed = await client.query('SELECT number, title FROM auction_app.list_draft_lots($1)', [
      draft,
    ]);
    assert.deepEqual(listed.rows, [{ number: 1, title: 'Synthetic item' }]);
    await client.query('SELECT auction_app.edit_draft_lot($1, $2, $3, $4, $5, $6, $7)', [
      draft,
      lot.rows[0].id,
      1,
      'Updated item',
      'Synthetic description',
      '2500',
      '250',
    ]);
    const edited = await client.query(
      'SELECT number, version, title, description, opening_bid_cents, increment_cents FROM auction_app.list_draft_lots($1)',
      [draft],
    );
    assert.deepEqual(edited.rows, [
      {
        number: 1,
        version: 2,
        title: 'Updated item',
        description: 'Synthetic description',
        opening_bid_cents: '2500',
        increment_cents: '250',
      },
    ]);
    await client.query('SAVEPOINT stale_edit');
    await assert.rejects(
      client.query('SELECT auction_app.edit_draft_lot($1, $2, $3, $4, $5, $6, $7)', [
        draft,
        lot.rows[0].id,
        1,
        'Stale item',
        null,
        '1000',
        '100',
      ]),
      (error: { code?: string }) => error.code === '40001',
    );
    await client.query('ROLLBACK TO SAVEPOINT stale_edit');
    const afterStale = await client.query(
      'SELECT title, version FROM auction_app.list_draft_lots($1)',
      [draft],
    );
    assert.deepEqual(afterStale.rows, [{ title: 'Updated item', version: 2 }]);
    await client.query('SAVEPOINT invalid_lot');
    await assert.rejects(
      client.query('SELECT auction_app.edit_draft_lot($1, $2, 2, $3, null, 1000, 100)', [
        draft,
        lot.rows[0].id,
        ' ',
      ]),
      (error: { code?: string }) => error.code === '23514',
    );
    await client.query('ROLLBACK TO SAVEPOINT invalid_lot');
    assert.equal(
      (
        await client.query('SELECT count(*)::int AS count FROM auction_app.list_draft_lots($1)', [
          draft,
        ])
      ).rows[0].count,
      1,
    );
    await client.query('COMMIT');
    const audit = await admin.query(
      'SELECT actor_id, action FROM auction_app.lot_audit WHERE lot_id = $1 ORDER BY occurred_at',
      [lot.rows[0].id],
    );
    assert.deepEqual(audit.rows, [
      { actor_id: actor, action: 'created' },
      { actor_id: actor, action: 'edited' },
    ]);
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS count FROM auction_app.publication_audit WHERE auction_id = $1',
          [draft],
        )
      ).rows[0].count,
      2,
    );
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('staff runtime without an identity cannot list draft lots', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await assert.rejects(
      client.query('SELECT * FROM auction_app.list_draft_lots($1)', [randomUUID()]),
      (error: { code?: string }) => error.code === '42501',
    );
  } finally {
    await client.end();
    await fixture.close();
  }
});

test('a failed audit insert rolls back lot creation', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const actor = randomUUID();
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      fixture.config.issuer,
      'lot-staff',
      actor,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    await admin.query('DROP POLICY lot_audit_owner_insert ON auction_app.lot_audit');
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true), set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'lot-staff', true)`,
      [fixture.config.issuer],
    );
    const draft = (await client.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
    await client.query('SELECT auction_app.save_draft($1, 0, $2::jsonb)', [
      draft,
      JSON.stringify({ title: 'Synthetic auction', defaultOpeningBidCents: '1000', defaultBidIncrementCents: '100' }),
    ]);
    await client.query('SAVEPOINT before_lot');
    await assert.rejects(
      client.query('SELECT * FROM auction_app.create_draft_lot($1, $2, null, 1000, 100)', [
        draft,
        'No audit',
      ]),
      (error: { code?: string }) => error.code === '42501',
    );
    await client.query('ROLLBACK TO SAVEPOINT before_lot');
    assert.deepEqual(
      (await client.query('SELECT * FROM auction_app.list_draft_lots($1)', [draft])).rows,
      [],
    );
    await client.query('COMMIT');
    assert.equal(
      (await admin.query('SELECT count(*)::int AS count FROM auction_app.lot_audit')).rows[0].count,
      0,
    );
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('concurrent staff additions allocate consecutive lot numbers', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const first = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const second = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const actor = randomUUID();
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      fixture.config.issuer,
      'lot-staff',
      actor,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    for (const client of [first, second]) {
      await client.connect();
      await client.query('SET ROLE staff_runtime');
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('auctionpro.provider', 'cognito', true), set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'lot-staff', true)`,
        [fixture.config.issuer],
      );
    }
    const draft = (await first.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
    await first.query('SELECT auction_app.save_draft($1, 0, $2::jsonb)', [
      draft,
      JSON.stringify({ title: 'Synthetic auction', defaultOpeningBidCents: '1000', defaultBidIncrementCents: '100' }),
    ]);
    await first.query('COMMIT');
    await first.query('BEGIN');
    await first.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true), set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'lot-staff', true)`,
      [fixture.config.issuer],
    );
    const created = await first.query(
      'SELECT number FROM auction_app.create_draft_lot($1, $2, null, 1000, 100)',
      [draft, 'First'],
    );
    const pid = (await second.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const competing = second.query(
      'SELECT number FROM auction_app.create_draft_lot($1, $2, null, 1000, 100)',
      [draft, 'Second'],
    );
    let blocked = false;
    for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
      blocked =
        (
          await admin.query(
            "SELECT wait_event_type = 'Lock' AS blocked FROM pg_stat_activity WHERE pid = $1",
            [pid],
          )
        ).rows[0]?.blocked === true;
      if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!blocked) {
      await first.query('ROLLBACK');
      await competing;
      assert.fail('second creation did not wait for the first transaction');
    }
    await first.query('COMMIT');
    const next = await competing;
    await second.query('COMMIT');
    assert.deepEqual([created.rows[0].number, next.rows[0].number], [1, 2]);
    for (const client of [first, second]) {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('auctionpro.provider', 'cognito', true), set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'lot-staff', true)`,
        [fixture.config.issuer],
      );
    }
    const lotId = (
      await first.query('SELECT id FROM auction_app.list_draft_lots($1) WHERE number = 1', [draft])
    ).rows[0].id;
    await first.query('SELECT auction_app.edit_draft_lot($1, $2, 1, $3, null, 1000, 100)', [
      draft,
      lotId,
      'First edit',
    ]);
    const competingEdit = second
      .query('SELECT auction_app.edit_draft_lot($1, $2, 1, $3, null, 1000, 100)', [
        draft,
        lotId,
        'Stale edit',
      ])
      .then(
        () => 'accepted',
        (error: { code?: string }) => error.code,
      );
    blocked = false;
    for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
      blocked =
        (
          await admin.query(
            "SELECT wait_event_type = 'Lock' AS blocked FROM pg_stat_activity WHERE pid = $1",
            [pid],
          )
        ).rows[0]?.blocked === true;
      if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!blocked) {
      await first.query('ROLLBACK');
      await competingEdit;
      assert.fail('second edit did not wait for the first transaction');
    }
    await first.query('COMMIT');
    assert.equal(await competingEdit, '40001');
    await second.query('ROLLBACK');
  } finally {
    await first.end();
    await second.end();
    await admin.end();
    await fixture.close();
  }
});

test('lot tables and functions expose only the intended runtime privileges', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  try {
    const result = await admin.query(`SELECT
      has_table_privilege('staff_runtime', 'auction_app.lot', 'SELECT,INSERT,UPDATE,DELETE') AS staff_lot,
      has_table_privilege('staff_runtime', 'auction_app.lot_audit', 'SELECT,INSERT,UPDATE,DELETE') AS staff_audit,
      has_table_privilege('public_read', 'auction_app.lot', 'SELECT') AS public_lot,
      has_table_privilege('bidder_read', 'auction_app.lot', 'SELECT') AS bidder_lot,
      has_function_privilege('public_read', 'auction_app.list_draft_lots(uuid)', 'EXECUTE') AS public_list,
      has_function_privilege('bidder_read', 'auction_app.list_draft_lots(uuid)', 'EXECUTE') AS bidder_list,
      has_function_privilege('bidder_read', 'auction_app.create_draft_lot(uuid,text,text,bigint,bigint)', 'EXECUTE') AS bidder_create,
      has_function_privilege('bidder_read', 'auction_app.edit_draft_lot(uuid,uuid,integer,text,text,bigint,bigint)', 'EXECUTE') AS bidder_edit,
      has_function_privilege('staff_runtime', 'auction_app.list_draft_lots(uuid)', 'EXECUTE') AS staff_list,
      has_function_privilege('staff_runtime', 'auction_app.create_draft_lot(uuid,text,text,bigint,bigint)', 'EXECUTE') AS staff_create,
      has_function_privilege('staff_runtime', 'auction_app.edit_draft_lot(uuid,uuid,integer,text,text,bigint,bigint)', 'EXECUTE') AS staff_edit`);
    assert.deepEqual(result.rows[0], {
      staff_lot: false,
      staff_audit: false,
      public_lot: false,
      bidder_lot: false,
      public_list: false,
      bidder_list: false,
      bidder_create: false,
      bidder_edit: false,
      staff_list: true,
      staff_create: true,
      staff_edit: true,
    });
    const security = await admin.query(`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
      r.rolname AS owner FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_roles r ON r.oid = c.relowner WHERE n.nspname = 'auction_app' AND c.relname IN ('lot', 'lot_audit') ORDER BY c.relname`);
    assert.deepEqual(security.rows, [
      { relname: 'lot', relrowsecurity: true, relforcerowsecurity: true, owner: 'auction_owner' },
      {
        relname: 'lot_audit',
        relrowsecurity: true,
        relforcerowsecurity: true,
        owner: 'auction_owner',
      },
    ]);
  } finally {
    await admin.end();
    await fixture.close();
  }
});

test('upgrade from the previous schema preserves draft auctions and installs lot operations', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const migrator = await fixture.migratorConnection();
  const draft = randomUUID();
  try {
    await admin.query('INSERT INTO auction_app.auction (id, title) VALUES ($1, $2)', [
      draft,
      'Existing synthetic draft',
    ]);
    // This fixture is a newly created disposable synthetic database.
    await admin.query(`DROP FUNCTION auction_app.add_draft_lot_photo(uuid, uuid, integer, uuid, text);
      DROP FUNCTION auction_app.list_draft_lot_photos(uuid, uuid);
      DROP FUNCTION auction_app.move_draft_lot_photo(uuid, uuid, integer, uuid, integer);
      DROP FUNCTION auction_app.remove_draft_lot_photo(uuid, uuid, integer, uuid);
      DROP TABLE auction_app.lot_photo;
      DROP FUNCTION auction_app.edit_draft_lot(uuid, uuid, integer, text, text, bigint, bigint);
      DROP FUNCTION auction_app.list_draft_lots(uuid);
      DROP FUNCTION auction_app.create_draft_lot(uuid, text, text, bigint, bigint);
      DROP TABLE auction_app.lot_audit, auction_app.lot;
      ALTER TABLE auction_app.auction DROP COLUMN default_opening_bid_cents, DROP COLUMN default_bid_increment_cents;
      DELETE FROM auction_migrations.history WHERE name IN ('014_draft_lots.sql', '015_list_draft_lots.sql', '016_edit_draft_lot.sql', '017_auction_bid_defaults.sql', '018_lot_creation_bid_overrides.sql', '022_draft_lot_photos.sql')`);
    await migrate(migrator);
    assert.deepEqual(
      (await admin.query('SELECT title FROM auction_app.auction WHERE id = $1', [draft])).rows,
      [{ title: 'Existing synthetic draft' }],
    );
    assert.equal(
      (
        await admin.query(
          "SELECT has_function_privilege('staff_runtime', 'auction_app.create_draft_lot(uuid,text,text,bigint,bigint)', 'EXECUTE') AS allowed",
        )
      ).rows[0].allowed,
      true,
    );
    assert.equal(
      (
        await admin.query(
          "SELECT relforcerowsecurity FROM pg_class WHERE oid = 'auction_app.lot'::regclass",
        )
      ).rows[0].relforcerowsecurity,
      true,
    );
  } finally {
    await migrator.end();
    await admin.end();
    await fixture.close();
  }
});

test('draft deletion migration preserves existing draft lots on upgrade', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const migrator = await fixture.migratorConnection();
  const draft = randomUUID();
  try {
    await admin.query("INSERT INTO auction_app.auction (id, title, version) VALUES ($1, 'Existing draft', 1)", [draft]);
    await admin.query("INSERT INTO auction_app.lot (auction_id, number, title, opening_bid_cents, increment_cents) VALUES ($1, 1, 'Existing lot', 750, 50)", [draft]);
    await admin.query(`DROP FUNCTION auction_app.delete_draft_with_images(uuid, integer);
      DROP POLICY lot_audit_owner_draft_select ON auction_app.lot_audit;
      DROP POLICY lot_audit_owner_draft_delete ON auction_app.lot_audit;
      DROP POLICY registration_owner_draft_select ON auction_app.registration;
      DROP POLICY registration_owner_draft_delete ON auction_app.registration;
      DELETE FROM auction_migrations.history WHERE name = '023_delete_draft_contents.sql'`);
    await migrate(migrator);
    assert.deepEqual((await admin.query('SELECT title FROM auction_app.lot WHERE auction_id = $1', [draft])).rows, [{ title: 'Existing lot' }]);
    assert.equal((await admin.query("SELECT has_function_privilege('staff_runtime', 'auction_app.delete_draft_with_images(uuid,integer)', 'EXECUTE') AS allowed")).rows[0].allowed, true);
  } finally {
    await migrator.end();
    await admin.end();
    await fixture.close();
  }
});

test('bid-default migration preserves existing auction and lot amounts', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const migrator = await fixture.migratorConnection();
  const draft = randomUUID();
  try {
    await admin.query("INSERT INTO auction_app.auction (id, title, version) VALUES ($1, 'Existing draft', 1)", [draft]);
    await admin.query("INSERT INTO auction_app.lot (auction_id, number, title, opening_bid_cents, increment_cents) VALUES ($1, 1, 'Existing lot', 750, 50)", [draft]);
    await admin.query(`ALTER TABLE auction_app.auction DROP COLUMN default_opening_bid_cents, DROP COLUMN default_bid_increment_cents;
      DELETE FROM auction_migrations.history WHERE name IN ('017_auction_bid_defaults.sql', '018_lot_creation_bid_overrides.sql')`);
    await migrate(migrator);
    assert.deepEqual((await admin.query('SELECT title, default_opening_bid_cents, default_bid_increment_cents FROM auction_app.auction WHERE id = $1', [draft])).rows,
      [{ title: 'Existing draft', default_opening_bid_cents: null, default_bid_increment_cents: null }]);
    assert.deepEqual((await admin.query('SELECT title, opening_bid_cents, increment_cents FROM auction_app.lot WHERE auction_id = $1', [draft])).rows,
      [{ title: 'Existing lot', opening_bid_cents: '750', increment_cents: '50' }]);
  } finally {
    await migrator.end();
    await admin.end();
    await fixture.close();
  }
});

test('startup rejects lot tables that do not force row security', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const staff = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
  });
  const publicPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
  });
  try {
    await checkAuctionDatabases(staff, publicPool);
    await admin.query('ALTER TABLE auction_app.lot NO FORCE ROW LEVEL SECURITY');
    await assert.rejects(checkAuctionDatabases(staff, publicPool), /unsafe/);
  } finally {
    await staff.end();
    await publicPool.end();
    await admin.end();
    await fixture.close();
  }
});
