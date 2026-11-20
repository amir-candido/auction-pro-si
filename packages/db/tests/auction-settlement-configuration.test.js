const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const suffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
const tenantSlugs = [`settlement-auction-a-${suffix}`, `settlement-auction-b-${suffix}`];

function connectionStringFor(name) {
  if (!process.env[name]) {
    throw new Error(`Set ${name} before running database tests.`);
  }
  return process.env[name];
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

async function createFixture(client) {
  await cleanupFixture(client);
  const tenants = {};
  const users = {};

  for (const slug of tenantSlugs) {
    const tenant = await client.query(
      `insert into tenants (slug, company_name) values ($1, $2) returning id`,
      [slug, `${slug} company`],
    );
    tenants[slug] = tenant.rows[0].id;

    const user = await client.query(`insert into users (email) values ($1) returning id`, [
      `${slug}@example.test`,
    ]);
    users[slug] = user.rows[0].id;

    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: `settlement-auction-fixture-${slug}`,
        tenantId: tenants[slug],
      },
      () =>
        client.query(
          `
          insert into staff_memberships (tenant_id, user_id, role, status, accepted_at)
          values ($1, $2, 'account_owner', 'active', now())
          `,
          [tenants[slug], users[slug]],
        ),
    );
  }

  return { tenants, users };
}

async function cleanupFixture(client) {
  const tenants = await client.query(`select id from tenants where slug = any($1::text[])`, [
    tenantSlugs,
  ]);
  const tenantIds = tenants.rows.map((row) => row.id);

  if (tenantIds.length === 0) return;

  for (const tenantId of tenantIds) {
    await withTransaction(
      client,
      { actorType: 'system', requestId: `settlement-auction-cleanup-${tenantId}`, tenantId },
      async () => {
        await client.query('delete from audit_events where tenant_id = $1', [tenantId]);
        await client.query('delete from auction_settlement_configurations where tenant_id = $1', [
          tenantId,
        ]);
        await client.query('delete from staff_memberships where tenant_id = $1', [tenantId]);
        await client.query('delete from auctions where tenant_id = $1', [tenantId]);
      },
    );
  }

  await client.query('delete from staff_memberships where tenant_id = any($1::uuid[])', [
    tenantIds,
  ]);
  await client.query('delete from users where email like $1', [`%${suffix}@example.test`]);
  await client.query('delete from tenants where id = any($1::uuid[])', [tenantIds]);
}

async function insertAuction(client, tenantId, userId, title, status = 'draft') {
  return withTransaction(
    client,
    {
      actorType: 'system',
      actorUserId: userId,
      requestId: `settlement-auction-${title}`,
      tenantId,
    },
    async () => {
      const result = await client.query(
        `
        insert into auctions (
          tenant_id, title, timezone, currency, bidding_opens_at,
          bidding_closes_at, status, created_by_user_id, updated_by_user_id
        )
        values ($1, $2, 'America/Edmonton', 'CAD', now(), now() + interval '1 day', $3, $4, $4)
        returning id
        `,
        [tenantId, title, status, userId],
      );
      return result.rows[0].id;
    },
  );
}

async function insertConfiguration(client, tenantId, auctionId, userId, complete = true) {
  await withTransaction(
    client,
    {
      actorType: 'system',
      actorUserId: userId,
      requestId: `settlement-configuration-${auctionId}`,
      tenantId,
    },
    () =>
      client.query(
        `
        insert into auction_settlement_configurations (
          tenant_id, auction_id, buyer_premium_rate, tax_rate, tax_base,
          invoice_approval_mode, payment_terms, created_by_user_id, updated_by_user_id
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $8)
        `,
        [
          tenantId,
          auctionId,
          complete ? '15.0000' : null,
          complete ? '5.0000' : null,
          complete ? 'hammer_plus_premium' : null,
          complete ? 'approval_required' : null,
          complete ? 'Payment due within 14 days.' : null,
          userId,
        ],
      ),
  );
}

test('auction settlement configuration has tenant-safe ownership and narrow grants', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const table = await client.query(`
      select pg_get_userbyid(c.relowner) as owner, c.relrowsecurity, c.relforcerowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'auction_settlement_configurations'
    `);
    assert.deepEqual(table.rows[0], {
      owner: 'auctionpro_migrator',
      relforcerowsecurity: true,
      relrowsecurity: true,
    });

    const grants = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'auction_settlement_configurations', 'select') as can_select,
        has_table_privilege('auctionpro_app', 'auction_settlement_configurations', 'insert') as can_insert,
        has_table_privilege('auctionpro_app', 'auction_settlement_configurations', 'update') as can_update,
        has_table_privilege('auctionpro_app', 'auction_settlement_configurations', 'delete') as can_delete,
        has_table_privilege('auctionpro_worker', 'auction_settlement_configurations', 'select') as worker_can_select,
        has_function_privilege('auctionpro_app', 'publish_auction_with_settlement_configuration(uuid,bigint)', 'execute') as can_publish
    `);
    assert.deepEqual(grants.rows[0], {
      can_delete: false,
      can_insert: true,
      can_publish: true,
      can_select: true,
      can_update: true,
      worker_can_select: false,
    });
  });
});

test('readiness, publication freeze, and cross-tenant isolation are enforced', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const tenantA = fixture.tenants[tenantSlugs[0]];
    const tenantB = fixture.tenants[tenantSlugs[1]];
    const userA = fixture.users[tenantSlugs[0]];
    const userB = fixture.users[tenantSlugs[1]];
    const auctionA = await insertAuction(migrator, tenantA, userA, 'Settlement auction A');
    const incompleteAuction = await insertAuction(migrator, tenantA, userA, 'Incomplete auction');

    try {
      await insertConfiguration(migrator, tenantA, auctionA, userA, true);
      await insertConfiguration(migrator, tenantA, incompleteAuction, userA, false);

      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        const ready = await withTransaction(
          app,
          {
            actorType: 'staff_user',
            actorUserId: userA,
            requestId: 'settlement-ready',
            tenantId: tenantA,
          },
          () => app.query(`select settlement_configuration_readiness($1) as readiness`, [auctionA]),
        );
        assert.deepEqual(ready.rows[0].readiness, {
          isReady: true,
          missingFields: [],
          currencyMinorUnitScale: 2,
        });

        await assert.rejects(
          withTransaction(
            app,
            {
              actorType: 'staff_user',
              actorUserId: userA,
              requestId: 'settlement-incomplete',
              tenantId: tenantA,
            },
            () =>
              app.query(`select publish_auction_with_settlement_configuration($1, 1)`, [
                incompleteAuction,
              ]),
          ),
          /incomplete/,
        );

        await assert.rejects(withTransaction(app, {
          actorType: 'staff_user', actorUserId: userA, requestId: 'settlement-stale', tenantId: tenantA,
        }, () => app.query('select publish_auction_with_settlement_configuration($1, 2)', [auctionA])), /revision conflict/);

        await app.query('begin');
        await app.query("select set_config('app.current_tenant_id', $1, true), set_config('app.current_actor_user_id', $2, true), set_config('app.current_actor_type', '', true)", [tenantA, userA]);
        await assert.rejects(app.query('select publish_auction_with_settlement_configuration($1, 1)', [auctionA]), { code: '42501' });
        await app.query('rollback');

        await app.query('begin');
        await setLocalTenantContext(app, { actorType: 'staff_user', actorUserId: userA, requestId: 'settlement-rollback', tenantId: tenantA });
        await app.query('select publish_auction_with_settlement_configuration($1, 1)', [auctionA]);
        await app.query('rollback');
        const before = await withTransaction(migrator, { actorType: 'system', requestId: 'settlement-rollback-read', tenantId: tenantA },
          () => migrator.query(`select a.status, c.revision, c.frozen_at,
            (select count(*)::int from audit_events where tenant_id = $1 and request_id = 'settlement-rollback') as audits
            from auctions a join auction_settlement_configurations c on c.tenant_id = a.tenant_id and c.auction_id = a.id
            where a.tenant_id = $1 and a.id = $2`, [tenantA, auctionA]));
        assert.deepEqual(before.rows[0], { status: 'draft', revision: '1', frozen_at: null, audits: 0 });

        const published = await withTransaction(
          app,
          {
            actorType: 'staff_user',
            actorUserId: userA,
            requestId: 'settlement-publish',
            tenantId: tenantA,
          },
          () =>
            app.query(`select publish_auction_with_settlement_configuration($1, 1) as result`, [
              auctionA,
            ]),
        );
        assert.equal(published.rows[0].result.status, 'published');
        const audits = await withTransaction(migrator, { actorType: 'system', requestId: 'settlement-audit-read', tenantId: tenantA },
          () => migrator.query(`select action from audit_events where tenant_id = $1 and auction_id = $2
            and request_id = 'settlement-publish' order by action`, [tenantA, auctionA]));
        assert.deepEqual(audits.rows.map(row => row.action), ['auction.published', 'auction.settlement_configuration_frozen']);

        await assert.rejects(
          withTransaction(
            app,
            {
              actorType: 'staff_user',
              actorUserId: userA,
              requestId: 'settlement-frozen-update',
              tenantId: tenantA,
            },
            () =>
              app.query(
                `update auction_settlement_configurations set revision = revision + 1 where tenant_id = $1 and auction_id = $2`,
                [tenantA, auctionA],
              ),
          ),
          /frozen/,
        );

        const crossTenant = await withTransaction(
          app,
          {
            actorType: 'staff_user',
            actorUserId: userB,
            requestId: 'settlement-cross-tenant',
            tenantId: tenantB,
          },
          () => app.query(`select auction_id from auction_settlement_configurations`),
        );
        assert.deepEqual(crossTenant.rows, []);
      });
    } finally {
      await cleanupFixture(migrator);
    }
  });
});
