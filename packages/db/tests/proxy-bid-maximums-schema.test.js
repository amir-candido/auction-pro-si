const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['proxy-bid-tenant-a', 'proxy-bid-tenant-b'];
const testEmails = [
  'proxy-bid-bidder-a@example.test',
  'proxy-bid-bidder-b@example.test',
  'proxy-bid-staff-a@example.test',
  'proxy-bid-staff-b@example.test',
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
        requestId: `proxy-bid-cleanup-${tenant.slug}`,
      },
      async () => {
        await client.query('delete from proxy_bid_maximums where tenant_id = $1', [tenant.id]);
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
    [tenantId, auctionId, lotNumber, `Proxy bid lot ${lotNumber}`],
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
    values ($1, $2, 'Proxy', 'Bidder', $3)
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

  const tenantAId = await createTenant(client, 'proxy-bid-tenant-a', 'Proxy Bid Tenant A');
  const tenantBId = await createTenant(client, 'proxy-bid-tenant-b', 'Proxy Bid Tenant B');
  const bidderAUserId = await createUser(client, 'proxy-bid-bidder-a@example.test');
  const bidderBUserId = await createUser(client, 'proxy-bid-bidder-b@example.test');
  const staffAUserId = await createUser(client, 'proxy-bid-staff-a@example.test');
  const staffBUserId = await createUser(client, 'proxy-bid-staff-b@example.test');

  const tenantAFixture = await withTransaction(
    client,
    {
      tenantId: tenantAId,
      actorType: 'system',
      requestId: 'proxy-bid-fixture-a',
    },
    async () => {
      await createStaffMembership(client, tenantAId, staffAUserId);
      const auctionId = await createAuction(client, tenantAId, 'Proxy Bid Auction A');
      const lotId = await createLot(client, tenantAId, auctionId, '1');
      const bidderProfileId = await createBidderProfile(
        client,
        tenantAId,
        bidderAUserId,
        'proxy-bid-bidder-a@example.test',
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
      requestId: 'proxy-bid-fixture-b',
    },
    async () => {
      await createStaffMembership(client, tenantBId, staffBUserId);
      const auctionId = await createAuction(client, tenantBId, 'Proxy Bid Auction B');
      const lotId = await createLot(client, tenantBId, auctionId, '1');
      const bidderProfileId = await createBidderProfile(
        client,
        tenantBId,
        bidderBUserId,
        'proxy-bid-bidder-b@example.test',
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

async function insertProxyBidMaximum(client, fixture, maximumAmount = '250.00') {
  const result = await client.query(
    `
    insert into proxy_bid_maximums (
      tenant_id,
      auction_id,
      lot_id,
      bidder_profile_id,
      auction_registration_id,
      bidder_user_id,
      maximum_amount,
      currency
    )
    values ($1, $2, $3, $4, $5, $6, $7, 'CAD')
    returning id
    `,
    [
      fixture.tenantId,
      fixture.auctionId,
      fixture.lotId,
      fixture.bidderProfileId,
      fixture.registrationId,
      fixture.bidderUserId,
      maximumAmount,
    ],
  );

  return result.rows[0].id;
}

async function visibleProxyBidMaximums(client, context) {
  return withTransaction(client, context, async () => {
    const result = await client.query(
      `
      select tenant_id::text, auction_registration_id::text, maximum_amount::text
      from proxy_bid_maximums
      order by maximum_amount
      `,
    );

    return result.rows;
  });
}

test('proxy bid maximums table has RLS, narrow app grants, and expected indexes', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const tables = await client.query(
      `
      select c.relname, c.relrowsecurity, c.relforcerowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'proxy_bid_maximums'
      `,
    );

    assert.deepEqual(tables.rows, [
      { relforcerowsecurity: true, relname: 'proxy_bid_maximums', relrowsecurity: true },
    ]);

    const grants = await client.query(
      `
      select
        has_table_privilege('auctionpro_app', 'proxy_bid_maximums', 'select') as app_can_select,
        has_table_privilege('auctionpro_app', 'proxy_bid_maximums', 'insert') as app_can_insert,
        has_table_privilege('auctionpro_app', 'proxy_bid_maximums', 'update') as app_can_update,
        has_table_privilege('auctionpro_app', 'proxy_bid_maximums', 'delete') as app_can_delete
      `,
    );

    assert.deepEqual(grants.rows[0], {
      app_can_delete: false,
      app_can_insert: false,
      app_can_select: true,
      app_can_update: false,
    });

    const indexes = await client.query(
      `
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and indexname in (
          'proxy_bid_maximums_lot_priority_idx',
          'proxy_bid_maximums_lot_registration_unique_idx'
        )
      order by indexname
      `,
    );

    assert.deepEqual(
      indexes.rows.map((row) => row.indexname),
      ['proxy_bid_maximums_lot_priority_idx', 'proxy_bid_maximums_lot_registration_unique_idx'],
    );
  });
});

test('proxy bid maximums RLS limits bidder and staff reads to authorized tenant context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withTransaction(
      migrator,
      {
        tenantId: fixture.tenantA.tenantId,
        actorType: 'system',
        requestId: 'proxy-bid-seed-a',
      },
      async () => {
        await insertProxyBidMaximum(migrator, fixture.tenantA, '250.00');
      },
    );

    await withTransaction(
      migrator,
      {
        tenantId: fixture.tenantB.tenantId,
        actorType: 'system',
        requestId: 'proxy-bid-seed-b',
      },
      async () => {
        await insertProxyBidMaximum(migrator, fixture.tenantB, '300.00');
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const bidderRows = await visibleProxyBidMaximums(app, {
        actorType: 'bidder',
        actorUserId: fixture.tenantA.bidderUserId,
        requestId: 'proxy-bid-bidder-visible',
        tenantId: fixture.tenantA.tenantId,
      });

      assert.deepEqual(bidderRows, [
        {
          auction_registration_id: fixture.tenantA.registrationId,
          maximum_amount: '250.00',
          tenant_id: fixture.tenantA.tenantId,
        },
      ]);

      const otherBidderRows = await visibleProxyBidMaximums(app, {
        actorType: 'bidder',
        actorUserId: fixture.tenantB.bidderUserId,
        requestId: 'proxy-bid-other-bidder-hidden',
        tenantId: fixture.tenantA.tenantId,
      });

      assert.deepEqual(otherBidderRows, []);

      const staffRows = await visibleProxyBidMaximums(app, {
        actorType: 'staff_user',
        actorUserId: fixture.tenantA.staffUserId,
        requestId: 'proxy-bid-staff-visible',
        tenantId: fixture.tenantA.tenantId,
      });

      assert.deepEqual(staffRows, [
        {
          auction_registration_id: fixture.tenantA.registrationId,
          maximum_amount: '250.00',
          tenant_id: fixture.tenantA.tenantId,
        },
      ]);

      const crossTenantStaffRows = await visibleProxyBidMaximums(app, {
        actorType: 'staff_user',
        actorUserId: fixture.tenantA.staffUserId,
        requestId: 'proxy-bid-staff-cross-tenant-hidden',
        tenantId: fixture.tenantB.tenantId,
      });

      assert.deepEqual(crossTenantStaffRows, []);
    });
  });
});

test('proxy bid maximums deny direct app writes', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await app.query('begin');

      try {
        await setLocalTenantContext(app, {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'proxy-bid-app-write-denied',
          tenantId: fixture.tenantA.tenantId,
        });

        await assertRejectsWithSavepoint(
          app,
          () => insertProxyBidMaximum(app, fixture.tenantA, '260.00'),
          /permission denied|violates row-level security policy/,
        );

        await app.query('rollback');
      } catch (error) {
        await app.query('rollback').catch(() => {});
        throw error;
      }
    });
  });
});

test('proxy bid maximums require tenant context and SET LOCAL context resets after commit', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withTransaction(
      migrator,
      {
        tenantId: fixture.tenantA.tenantId,
        actorType: 'system',
        requestId: 'proxy-bid-context-seed',
      },
      async () => {
        await insertProxyBidMaximum(migrator, fixture.tenantA, '250.00');
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const noContextRows = await app.query('select id from proxy_bid_maximums');
      assert.equal(noContextRows.rowCount, 0);

      await app.query('begin');
      await setLocalTenantContext(app, {
        actorType: 'bidder',
        actorUserId: fixture.tenantA.bidderUserId,
        requestId: 'proxy-bid-context-in-transaction',
        tenantId: fixture.tenantA.tenantId,
      });

      const visibleInTransaction = await app.query('select id from proxy_bid_maximums');
      assert.equal(visibleInTransaction.rowCount, 1);
      await app.query('commit');

      const visibleAfterCommit = await app.query('select id from proxy_bid_maximums');
      assert.equal(visibleAfterCommit.rowCount, 0);

      await app.query('begin');
      await assertRejectsWithSavepoint(
        app,
        () => insertProxyBidMaximum(app, fixture.tenantA, '255.00'),
        /permission denied|violates row-level security policy/,
      );
      await app.query('rollback');
    });
  });
});
