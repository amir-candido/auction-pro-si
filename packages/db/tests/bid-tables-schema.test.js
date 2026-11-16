const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['bid-table-tenant-a', 'bid-table-tenant-b'];
const testEmails = [
  'bid-table-bidder-a@example.test',
  'bid-table-bidder-b@example.test',
  'bid-table-staff-a@example.test',
  'bid-table-staff-b@example.test',
];

function connectionStringFor(name) {
  const connectionString = process.env[name];

  if (!connectionString) {
    throw new Error(`Set ${name} before running database tests.`);
  }

  return connectionString;
}

async function withClient(connectionString, callback) {
  const client = new Client({ connectionString });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function withTransaction(client, context, callback) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, context);
    const result = await callback();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function assertRejectsWithSavepoint(client, queryPromiseFactory, expectedError) {
  await client.query('savepoint expected_error');

  try {
    await assert.rejects(queryPromiseFactory(), expectedError);
  } finally {
    await client.query('rollback to savepoint expected_error');
    await client.query('release savepoint expected_error');
  }
}

async function cleanupRows(client) {
  const tenantResult = await client.query(
    `
    select id, slug
    from tenants
    where slug = any($1::text[])
    `,
    [testTenantSlugs],
  );

  for (const tenant of tenantResult.rows) {
    await withTransaction(
      client,
      {
        tenantId: tenant.id,
        actorType: 'system',
        requestId: `bid-table-cleanup-${tenant.slug}`,
      },
      async () => {
        await client.query('delete from bid_idempotency_keys where tenant_id = $1', [tenant.id]);
        await client.query('delete from bid_attempts where tenant_id = $1', [tenant.id]);
        await client.query('delete from bids where tenant_id = $1', [tenant.id]);
        await client.query('delete from broadcast_outbox where tenant_id = $1', [tenant.id]);
        await client.query('delete from email_outbox where tenant_id = $1', [tenant.id]);
        await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
        await client.query('delete from lots where tenant_id = $1', [tenant.id]);
        await client.query('delete from auction_registrations where tenant_id = $1', [tenant.id]);
        await client.query('delete from bidder_profiles where tenant_id = $1', [tenant.id]);
        await client.query('delete from staff_memberships where tenant_id = $1', [tenant.id]);
        await client.query('delete from auctions where tenant_id = $1', [tenant.id]);
      },
    );
  }

  await client.query(
    `
    delete from auth_identities
    where user_id in (
      select id
      from users
      where email = any($1::citext[])
    )
    `,
    [testEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [testEmails]);
  await client.query('delete from tenants where slug = any($1::text[])', [testTenantSlugs]);
}

async function createTenant(client, slug, companyName) {
  const result = await client.query(
    `
    insert into tenants (slug, company_name)
    values ($1, $2)
    returning id
    `,
    [slug, companyName],
  );

  return result.rows[0].id;
}

async function createUser(client, email) {
  const result = await client.query(
    `
    insert into users (email)
    values ($1)
    returning id
    `,
    [email],
  );

  return result.rows[0].id;
}

async function createStaffMembership(client, tenantId, userId) {
  await client.query(
    `
    insert into staff_memberships (tenant_id, user_id, role, status)
    values ($1, $2, 'auction_manager', 'active')
    `,
    [tenantId, userId],
  );
}

async function createAuction(client, tenantId, title) {
  const result = await client.query(
    `
    insert into auctions (
      tenant_id,
      title,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      status
    )
    values ($1, $2, 'America/Edmonton', 'CAD', '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z', 'open')
    returning id
    `,
    [tenantId, title],
  );

  return result.rows[0].id;
}

async function createLot(client, tenantId, auctionId, lotNumber) {
  const result = await client.query(
    `
    insert into lots (
      tenant_id,
      auction_id,
      lot_number,
      title,
      opening_bid_amount,
      minimum_bid_increment,
      scheduled_close_at,
      effective_close_at,
      status
    )
    values ($1, $2, $3, $4, 100, 10, '2026-08-02T16:00:00Z', '2026-08-02T16:00:00Z', 'open')
    returning id
    `,
    [tenantId, auctionId, lotNumber, `Bid table lot ${lotNumber}`],
  );

  return result.rows[0].id;
}

async function createBidderProfile(client, tenantId, userId, email) {
  const result = await client.query(
    `
    insert into bidder_profiles (
      tenant_id,
      user_id,
      first_name,
      last_name,
      email
    )
    values ($1, $2, 'Bid', 'Table', $3)
    returning id
    `,
    [tenantId, userId, email],
  );

  return result.rows[0].id;
}

async function createAuctionRegistration(client, tenantId, auctionId, bidderProfileId, userId) {
  const result = await client.query(
    `
    insert into auction_registrations (
      tenant_id,
      auction_id,
      bidder_profile_id,
      user_id,
      registration_status,
      accepted_terms_at,
      max_winning_lot_limit,
      readiness_status
    )
    values ($1, $2, $3, $4, 'approved', now(), 3, 'ready')
    returning id
    `,
    [tenantId, auctionId, bidderProfileId, userId],
  );

  return result.rows[0].id;
}

async function createFixture(client) {
  await cleanupRows(client);

  const tenantAId = await createTenant(client, 'bid-table-tenant-a', 'Bid Table Tenant A');
  const tenantBId = await createTenant(client, 'bid-table-tenant-b', 'Bid Table Tenant B');
  const bidderAUserId = await createUser(client, 'bid-table-bidder-a@example.test');
  const bidderBUserId = await createUser(client, 'bid-table-bidder-b@example.test');
  const staffAUserId = await createUser(client, 'bid-table-staff-a@example.test');
  const staffBUserId = await createUser(client, 'bid-table-staff-b@example.test');

  const tenantAFixture = await withTransaction(
    client,
    {
      tenantId: tenantAId,
      actorType: 'system',
      requestId: 'bid-table-fixture-a',
    },
    async () => {
      await createStaffMembership(client, tenantAId, staffAUserId);
      const auctionId = await createAuction(client, tenantAId, 'Bid Table Auction A');
      const lotId = await createLot(client, tenantAId, auctionId, '1');
      const bidderProfileId = await createBidderProfile(
        client,
        tenantAId,
        bidderAUserId,
        'bid-table-bidder-a@example.test',
      );
      const registrationId = await createAuctionRegistration(
        client,
        tenantAId,
        auctionId,
        bidderProfileId,
        bidderAUserId,
      );

      return {
        auctionId,
        bidderProfileId,
        bidderUserId: bidderAUserId,
        lotId,
        registrationId,
        staffUserId: staffAUserId,
        tenantId: tenantAId,
      };
    },
  );

  const tenantBFixture = await withTransaction(
    client,
    {
      tenantId: tenantBId,
      actorType: 'system',
      requestId: 'bid-table-fixture-b',
    },
    async () => {
      await createStaffMembership(client, tenantBId, staffBUserId);
      const auctionId = await createAuction(client, tenantBId, 'Bid Table Auction B');
      const lotId = await createLot(client, tenantBId, auctionId, '1');
      const bidderProfileId = await createBidderProfile(
        client,
        tenantBId,
        bidderBUserId,
        'bid-table-bidder-b@example.test',
      );
      const registrationId = await createAuctionRegistration(
        client,
        tenantBId,
        auctionId,
        bidderProfileId,
        bidderBUserId,
      );

      return {
        auctionId,
        bidderProfileId,
        bidderUserId: bidderBUserId,
        lotId,
        registrationId,
        staffUserId: staffBUserId,
        tenantId: tenantBId,
      };
    },
  );

  return {
    tenantA: tenantAFixture,
    tenantB: tenantBFixture,
  };
}

async function insertBid(client, fixture, idempotencyKey, amount = '100.00') {
  const result = await client.query(
    `
    insert into bids (
      tenant_id,
      auction_id,
      lot_id,
      bidder_profile_id,
      auction_registration_id,
      bidder_user_id,
      amount,
      currency,
      resulting_bid_amount,
      resulting_leading_auction_registration_id,
      idempotency_key,
      request_id
    )
    values ($1, $2, $3, $4, $5, $6, $7, 'CAD', $7, $5, $8, $9)
    returning id
    `,
    [
      fixture.tenantId,
      fixture.auctionId,
      fixture.lotId,
      fixture.bidderProfileId,
      fixture.registrationId,
      fixture.bidderUserId,
      amount,
      idempotencyKey,
      `request-${idempotencyKey}`,
    ],
  );

  return result.rows[0].id;
}

async function visibleBids(client, context) {
  return withTransaction(client, context, async () => {
    const result = await client.query(
      `
      select tenant_id::text, auction_registration_id::text, amount::text, idempotency_key
      from bids
      order by idempotency_key
      `,
    );

    return result.rows;
  });
}

test('bid tables have RLS, constraints, indexes, and narrow app grants', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const tables = await client.query(
      `
      select c.relname, c.relrowsecurity, c.relforcerowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('bids', 'bid_attempts', 'bid_idempotency_keys')
      order by c.relname
      `,
    );

    assert.deepEqual(tables.rows, [
      { relforcerowsecurity: true, relname: 'bid_attempts', relrowsecurity: true },
      { relforcerowsecurity: true, relname: 'bid_idempotency_keys', relrowsecurity: true },
      { relforcerowsecurity: true, relname: 'bids', relrowsecurity: true },
    ]);

    const grants = await client.query(
      `
      select
        has_table_privilege('auctionpro_app', 'bids', 'select') as app_can_select_bids,
        has_any_column_privilege('auctionpro_app', 'bids', 'insert') as app_can_insert_bid_columns,
        has_table_privilege('auctionpro_app', 'bids', 'update') as app_can_update_bids,
        has_table_privilege('auctionpro_app', 'bids', 'delete') as app_can_delete_bids,
        has_table_privilege('auctionpro_app', 'bid_attempts', 'select') as app_can_select_attempts,
        has_table_privilege('auctionpro_app', 'bid_attempts', 'insert') as app_can_insert_attempts,
        has_table_privilege('auctionpro_app', 'bid_idempotency_keys', 'select') as app_can_select_idempotency,
        has_table_privilege('auctionpro_app', 'bid_idempotency_keys', 'insert') as app_can_insert_idempotency
      `,
    );

    assert.deepEqual(grants.rows[0], {
      app_can_delete_bids: false,
      app_can_insert_attempts: false,
      app_can_insert_bid_columns: true,
      app_can_insert_idempotency: false,
      app_can_select_attempts: true,
      app_can_select_bids: true,
      app_can_select_idempotency: true,
      app_can_update_bids: false,
    });

    const indexes = await client.query(
      `
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and indexname in (
          'bids_idempotency_idx',
          'bids_lot_time_idx',
          'bid_attempts_lot_time_idx',
          'bid_idempotency_keys_unique_idx'
        )
      order by indexname
      `,
    );

    assert.deepEqual(
      indexes.rows.map((row) => row.indexname),
      [
        'bid_attempts_lot_time_idx',
        'bid_idempotency_keys_unique_idx',
        'bids_idempotency_idx',
        'bids_lot_time_idx',
      ],
    );
  });
});

test('bids RLS limits bidder and staff reads to authorized tenant and owner context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withTransaction(
      migrator,
      {
        tenantId: fixture.tenantA.tenantId,
        actorType: 'system',
        requestId: 'bid-table-seed-bid-a',
      },
      async () => {
        await insertBid(migrator, fixture.tenantA, 'bid-table-a');
      },
    );

    await withTransaction(
      migrator,
      {
        tenantId: fixture.tenantB.tenantId,
        actorType: 'system',
        requestId: 'bid-table-seed-bid-b',
      },
      async () => {
        await insertBid(migrator, fixture.tenantB, 'bid-table-b');
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const bidderRows = await visibleBids(app, {
        actorType: 'bidder',
        actorUserId: fixture.tenantA.bidderUserId,
        requestId: 'bid-table-bidder-visible',
        tenantId: fixture.tenantA.tenantId,
      });

      assert.deepEqual(
        bidderRows.map((row) => row.idempotency_key),
        ['bid-table-a'],
      );

      const otherBidderRows = await visibleBids(app, {
        actorType: 'bidder',
        actorUserId: fixture.tenantB.bidderUserId,
        requestId: 'bid-table-other-bidder-hidden',
        tenantId: fixture.tenantA.tenantId,
      });

      assert.deepEqual(otherBidderRows, []);

      const staffRows = await visibleBids(app, {
        actorType: 'staff_user',
        actorUserId: fixture.tenantA.staffUserId,
        requestId: 'bid-table-staff-visible',
        tenantId: fixture.tenantA.tenantId,
      });

      assert.deepEqual(
        staffRows.map((row) => row.idempotency_key),
        ['bid-table-a'],
      );

      const crossTenantStaffRows = await visibleBids(app, {
        actorType: 'staff_user',
        actorUserId: fixture.tenantA.staffUserId,
        requestId: 'bid-table-staff-cross-tenant-hidden',
        tenantId: fixture.tenantB.tenantId,
      });

      assert.deepEqual(crossTenantStaffRows, []);
    });
  });
});

test('bids RLS denies cross-tenant and cross-bidder writes through app role', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await app.query('begin');

      try {
        await setLocalTenantContext(app, {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'bid-table-insert-denied',
          tenantId: fixture.tenantA.tenantId,
        });

        await insertBid(app, fixture.tenantA, 'bid-table-app-ok');

        await assertRejectsWithSavepoint(
          app,
          () => insertBid(app, fixture.tenantB, 'bid-table-cross-tenant'),
          /violates row-level security policy|permission denied/,
        );

        await setLocalTenantContext(app, {
          actorType: 'bidder',
          actorUserId: fixture.tenantB.bidderUserId,
          requestId: 'bid-table-cross-bidder-denied',
          tenantId: fixture.tenantA.tenantId,
        });

        await assertRejectsWithSavepoint(
          app,
          () => insertBid(app, fixture.tenantA, 'bid-table-cross-bidder', '110.00'),
          /violates row-level security policy|permission denied/,
        );

        await app.query('rollback');
      } catch (error) {
        await app.query('rollback').catch(() => {});
        throw error;
      }
    });
  });
});

test('missing tenant context fails safely and SET LOCAL context resets after transaction', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withTransaction(
      migrator,
      {
        tenantId: fixture.tenantA.tenantId,
        actorType: 'system',
        requestId: 'bid-table-context-reset-seed',
      },
      async () => {
        await insertBid(migrator, fixture.tenantA, 'bid-table-context-reset');
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const noContextRows = await app.query('select id from bids');
      assert.equal(noContextRows.rowCount, 0);

      await app.query('begin');
      await setLocalTenantContext(app, {
        actorType: 'bidder',
        actorUserId: fixture.tenantA.bidderUserId,
        requestId: 'bid-table-context-in-transaction',
        tenantId: fixture.tenantA.tenantId,
      });

      const visibleInTransaction = await app.query('select id from bids');
      assert.equal(visibleInTransaction.rowCount, 1);
      await app.query('commit');

      const visibleAfterCommit = await app.query('select id from bids');
      assert.equal(visibleAfterCommit.rowCount, 0);

      await app.query('begin');
      await assertRejectsWithSavepoint(
        app,
        () => insertBid(app, fixture.tenantA, 'bid-table-no-context-insert'),
        /violates row-level security policy|permission denied/,
      );
      await app.query('rollback');
    });
  });
});
