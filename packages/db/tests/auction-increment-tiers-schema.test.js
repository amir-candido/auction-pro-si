const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testRunSuffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
const testTenantSlugs = [
  `increment-tier-tenant-a-${testRunSuffix}`,
  `increment-tier-tenant-b-${testRunSuffix}`,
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

async function createTenant(client, slug) {
  const result = await client.query(
    `
    insert into tenants (slug, company_name)
    values ($1, $2)
    returning id
    `,
    [slug, `${slug} company`],
  );

  return result.rows[0].id;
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
      bidding_closes_at
    )
    values ($1, $2, 'America/Edmonton', 'CAD', '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z')
    returning id
    `,
    [tenantId, title],
  );

  return result.rows[0].id;
}

async function insertTier(client, tenantId, auctionId, startsAtAmount, incrementAmount) {
  await client.query(
    `
    insert into auction_increment_tiers (
      tenant_id,
      auction_id,
      starts_at_amount,
      increment_amount
    )
    values ($1, $2, $3::numeric, $4::numeric)
    `,
    [tenantId, auctionId, startsAtAmount, incrementAmount],
  );
}

async function createFixture(client) {
  await cleanupRows(client);

  const tenantAId = await createTenant(client, testTenantSlugs[0]);
  const tenantBId = await createTenant(client, testTenantSlugs[1]);

  const tenantA = {
    auctionId: await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: 'increment-tier-create-auction-a',
        tenantId: tenantAId,
      },
      () => createAuction(client, tenantAId, 'Increment tier auction A'),
    ),
    tenantId: tenantAId,
  };
  const tenantB = {
    auctionId: await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: 'increment-tier-create-auction-b',
        tenantId: tenantBId,
      },
      () => createAuction(client, tenantBId, 'Increment tier auction B'),
    ),
    tenantId: tenantBId,
  };

  return { tenantA, tenantB };
}

async function cleanupRows(client) {
  const tenants = await client.query(
    `
    select id, slug
    from tenants
    where slug = any($1::text[])
    `,
    [testTenantSlugs],
  );

  for (const tenant of tenants.rows) {
    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: `increment-tier-cleanup-${tenant.slug}`,
        tenantId: tenant.id,
      },
      async () => {
        await client.query('delete from auction_increment_tiers where tenant_id = $1', [tenant.id]);
        await client.query('delete from auctions where tenant_id = $1', [tenant.id]);
      },
    );
  }

  await client.query('delete from tenants where slug = any($1::text[])', [testTenantSlugs]);
}

test('auction increment tiers have tenant-aware schema, strict money constraints, and narrow app grants', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const table = await client.query(
      `
      select c.relname, c.relrowsecurity, c.relforcerowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'auction_increment_tiers'
      `,
    );

    assert.deepEqual(table.rows, [
      { relforcerowsecurity: true, relname: 'auction_increment_tiers', relrowsecurity: true },
    ]);

    const grants = await client.query(
      `
      select
        has_table_privilege('auctionpro_app', 'auction_increment_tiers', 'select') as app_can_select,
        has_table_privilege('auctionpro_app', 'auction_increment_tiers', 'insert') as app_can_insert,
        has_table_privilege('auctionpro_app', 'auction_increment_tiers', 'update') as app_can_update,
        has_table_privilege('auctionpro_app', 'auction_increment_tiers', 'delete') as app_can_delete,
        has_function_privilege(
          'auctionpro_app',
          'validate_auction_increment_schedule(uuid)',
          'execute'
        ) as app_can_validate
      `,
    );

    assert.deepEqual(grants.rows[0], {
      app_can_delete: false,
      app_can_insert: false,
      app_can_select: true,
      app_can_update: false,
      app_can_validate: true,
    });
  });
});

test('auction increment tier validation accepts the legacy fallback and complete schedules', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    try {
      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'increment-tier-legacy-fallback',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          await migrator.query('select validate_auction_increment_schedule($1)', [
            fixture.tenantA.auctionId,
          ]);
        },
      );

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'increment-tier-complete-schedule',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          await insertTier(
            migrator,
            fixture.tenantA.tenantId,
            fixture.tenantA.auctionId,
            '0.00',
            '5.00',
          );
          await insertTier(
            migrator,
            fixture.tenantA.tenantId,
            fixture.tenantA.auctionId,
            '100.00',
            '10.00',
          );
          await insertTier(
            migrator,
            fixture.tenantA.tenantId,
            fixture.tenantA.auctionId,
            '500.00',
            '25.00',
          );
          await migrator.query('select validate_auction_increment_schedule($1)', [
            fixture.tenantA.auctionId,
          ]);
        },
      );
    } finally {
      await cleanupRows(migrator);
    }
  });
});

test('auction increment tiers reject malformed boundaries, duplicate tiers, and invalid money precision', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    try {
      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'increment-tier-invalid-schedule',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          await insertTier(
            migrator,
            fixture.tenantA.tenantId,
            fixture.tenantA.auctionId,
            '100.00',
            '10.00',
          );

          await assertRejectsWithSavepoint(
            migrator,
            () =>
              migrator.query('select validate_auction_increment_schedule($1)', [
                fixture.tenantA.auctionId,
              ]),
            /increment schedule must start at 0\.00/,
          );

          await assertRejectsWithSavepoint(
            migrator,
            () =>
              insertTier(
                migrator,
                fixture.tenantA.tenantId,
                fixture.tenantA.auctionId,
                '100.00',
                '20.00',
              ),
            /duplicate key value/,
          );

          await assertRejectsWithSavepoint(
            migrator,
            () =>
              insertTier(
                migrator,
                fixture.tenantA.tenantId,
                fixture.tenantA.auctionId,
                '-1.00',
                '5.00',
              ),
            /auction_increment_tiers_start_amount_chk/,
          );

          await assertRejectsWithSavepoint(
            migrator,
            () =>
              insertTier(
                migrator,
                fixture.tenantA.tenantId,
                fixture.tenantA.auctionId,
                '0.00',
                '0.00',
              ),
            /auction_increment_tiers_increment_amount_chk/,
          );

          await assertRejectsWithSavepoint(
            migrator,
            () =>
              insertTier(
                migrator,
                fixture.tenantA.tenantId,
                fixture.tenantA.auctionId,
                '0.001',
                '5.00',
              ),
            /auction_increment_tiers_start_amount_chk/,
          );

          await assertRejectsWithSavepoint(
            migrator,
            () =>
              insertTier(
                migrator,
                fixture.tenantA.tenantId,
                fixture.tenantA.auctionId,
                '200.00',
                '5.001',
              ),
            /auction_increment_tiers_increment_amount_chk/,
          );
        },
      );
    } finally {
      await cleanupRows(migrator);
    }
  });
});

test('auction increment tiers enforce tenant context and deny direct app writes', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    try {
      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'increment-tier-seed-a',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          await insertTier(
            migrator,
            fixture.tenantA.tenantId,
            fixture.tenantA.auctionId,
            '0.00',
            '5.00',
          );
        },
      );

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'increment-tier-seed-b',
          tenantId: fixture.tenantB.tenantId,
        },
        async () => {
          await insertTier(
            migrator,
            fixture.tenantB.tenantId,
            fixture.tenantB.auctionId,
            '0.00',
            '10.00',
          );
        },
      );

      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        const noContextRows = await app.query('select id from auction_increment_tiers');
        assert.equal(noContextRows.rowCount, 0);

        await app.query('begin');
        await setLocalTenantContext(app, {
          actorType: 'bidder',
          requestId: 'increment-tier-app-read',
          tenantId: fixture.tenantA.tenantId,
        });

        const tenantRows = await app.query(
          'select tenant_id::text, auction_id::text from auction_increment_tiers order by starts_at_amount',
        );
        assert.deepEqual(tenantRows.rows, [
          { auction_id: fixture.tenantA.auctionId, tenant_id: fixture.tenantA.tenantId },
        ]);

        await assertRejectsWithSavepoint(
          app,
          () =>
            insertTier(app, fixture.tenantA.tenantId, fixture.tenantA.auctionId, '100.00', '10.00'),
          /permission denied|violates row-level security policy/,
        );
        await app.query('commit');

        const afterCommitRows = await app.query('select id from auction_increment_tiers');
        assert.equal(afterCommitRows.rowCount, 0);
      });
    } finally {
      await cleanupRows(migrator);
    }
  });
});
