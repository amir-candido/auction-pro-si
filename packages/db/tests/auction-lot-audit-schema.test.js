const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['auction-schema-tenant-a', 'auction-schema-tenant-b'];
const testEmails = ['auction-schema-staff@example.test'];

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

async function withRollback(client, callback) {
  await client.query('begin');

  try {
    await callback();
  } finally {
    await client.query('rollback');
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
    await client.query('begin');

    try {
      await setLocalTenantContext(client, {
        tenantId: tenant.id,
        actorType: 'system',
        requestId: `auction-schema-cleanup-${tenant.slug}`,
      });
      await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
      await client.query('delete from lots where tenant_id = $1', [tenant.id]);
      await client.query('delete from auctions where tenant_id = $1', [tenant.id]);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    }
  }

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

async function createAuction(client, tenantId, options = {}) {
  const result = await client.query(
    `
    insert into auctions (
      tenant_id,
      title,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      created_by_user_id,
      updated_by_user_id
    )
    values ($1, $2, 'America/Edmonton', 'CAD', $3, $4, $5, $5)
    returning id
    `,
    [
      tenantId,
      options.title || 'Spring Equipment Auction',
      options.opensAt || '2026-08-01T16:00:00Z',
      options.closesAt || '2026-08-02T16:00:00Z',
      options.userId || null,
    ],
  );

  return result.rows[0].id;
}

async function createLot(client, tenantId, auctionId, options = {}) {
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
      created_by_user_id,
      updated_by_user_id
    )
    values ($1, $2, $3, $4, $5, $6, $7, $7, $8, $8)
    returning id
    `,
    [
      tenantId,
      auctionId,
      options.lotNumber || '1',
      options.title || 'Compact tractor',
      options.openingBidAmount ?? '100.00',
      options.minimumBidIncrement ?? '10.00',
      options.closeAt || '2026-08-02T16:00:00Z',
      options.userId || null,
    ],
  );

  return result.rows[0].id;
}

async function visibleAuctionTitles(client, tenantId, requestId) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId,
      actorType: 'staff_user',
      requestId,
    });

    const result = await client.query(
      `
      select title
      from auctions
      order by title
      `,
    );

    await client.query('commit');
    return result.rows.map((row) => row.title);
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function visibleLotNumbers(client, tenantId, requestId) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId,
      actorType: 'staff_user',
      requestId,
    });

    const result = await client.query(
      `
      select lot_number
      from lots
      order by lot_number
      `,
    );

    await client.query('commit');
    return result.rows.map((row) => row.lot_number);
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

test('auction, lot, and audit foundation tables match the canonical slice 3 shape', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const columns = await client.query(
      `
      select table_name, column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = any($1::text[])
      order by table_name, column_name
      `,
      [['auctions', 'lots', 'audit_events']],
    );

    assert.deepEqual(
      columns.rows
        .filter((row) => row.table_name === 'auctions')
        .map((row) => row.column_name)
        .sort(),
      [
        'id',
        'tenant_id',
        'title',
        'description',
        'timezone',
        'currency',
        'preview_starts_at',
        'bidding_opens_at',
        'bidding_closes_at',
        'status',
        'deposit_required',
        'deposit_instructions',
        'payment_instructions',
        'pickup_instructions',
        'shipping_notes',
        'terms_and_conditions',
        'soft_close_enabled',
        'soft_close_trigger_seconds',
        'soft_close_extension_seconds',
        'soft_close_max_extensions',
        'trailing_close_enabled',
        'trailing_close_trigger_seconds',
        'trailing_close_extension_seconds',
        'trailing_close_max_extensions',
        'trailing_close_extension_count',
        'effective_close_at',
        'published_at',
        'closed_at',
        'archived_at',
        'created_by_user_id',
        'updated_by_user_id',
        'created_at',
        'updated_at',
      ].sort(),
    );

    assert.deepEqual(
      columns.rows
        .filter((row) => row.table_name === 'lots')
        .map((row) => row.column_name)
        .sort(),
      [
        'id',
        'tenant_id',
        'auction_id',
        'lot_number',
        'title',
        'description',
        'category',
        'opening_bid_amount',
        'minimum_bid_increment',
        'current_bid_amount',
        'current_leading_bidder_profile_id',
        'current_leading_auction_registration_id',
        'bid_count',
        'scheduled_close_at',
        'effective_close_at',
        'soft_close_extension_count',
        'status',
        'final_winner_bidder_profile_id',
        'final_winner_auction_registration_id',
        'final_sale_amount',
        'finalized_at',
        'withdrawn_reason',
        'passed_reason',
        'created_by_user_id',
        'updated_by_user_id',
        'created_at',
        'updated_at',
      ].sort(),
    );

    assert.deepEqual(
      columns.rows
        .filter((row) => row.table_name === 'audit_events')
        .map((row) => row.column_name)
        .sort(),
      [
        'id',
        'tenant_id',
        'auction_id',
        'lot_id',
        'bidder_profile_id',
        'auction_registration_id',
        'actor_type',
        'actor_user_id',
        'actor_label',
        'action',
        'before_state',
        'after_state',
        'reason',
        'metadata',
        'request_id',
        'ip_address',
        'user_agent',
        'created_at',
      ].sort(),
    );
  });
});

test('auction, lot, and audit foundation has forced RLS, narrow grants, and staff indexes', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const tables = await client.query(`
      select
        c.relname,
        pg_get_userbyid(c.relowner) as owner,
        c.relrowsecurity as rls_enabled,
        c.relforcerowsecurity as rls_forced
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('auctions', 'lots', 'audit_events')
      order by c.relname
    `);

    assert.deepEqual(
      tables.rows.map((row) => row.relname),
      ['auctions', 'audit_events', 'lots'],
    );

    for (const table of tables.rows) {
      assert.deepEqual(table, {
        relname: table.relname,
        owner: 'auctionpro_migrator',
        rls_enabled: true,
        rls_forced: true,
      });
    }

    const grants = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'auctions', 'select') as app_can_select_auctions,
        has_table_privilege('auctionpro_app', 'auctions', 'insert') as app_can_insert_auctions,
        has_table_privilege('auctionpro_app', 'auctions', 'update') as app_can_update_auctions,
        has_table_privilege('auctionpro_app', 'auctions', 'delete') as app_can_delete_auctions,
        has_table_privilege('auctionpro_app', 'lots', 'select') as app_can_select_lots,
        has_table_privilege('auctionpro_app', 'lots', 'insert') as app_can_insert_lots,
        has_table_privilege('auctionpro_app', 'lots', 'update') as app_can_update_lots,
        has_table_privilege('auctionpro_app', 'lots', 'delete') as app_can_delete_lots,
        has_table_privilege('auctionpro_app', 'audit_events', 'insert') as app_can_insert_audit,
        has_table_privilege('auctionpro_app', 'audit_events', 'select') as app_can_select_audit,
        has_table_privilege('auctionpro_app', 'audit_events', 'update') as app_can_update_audit,
        has_table_privilege('auctionpro_app', 'audit_events', 'delete') as app_can_delete_audit,
        has_table_privilege('auctionpro_worker', 'auctions', 'select') as worker_can_select_auctions,
        has_table_privilege('auctionpro_worker', 'auctions', 'insert') as worker_can_insert_auctions,
        has_table_privilege('auctionpro_worker', 'lots', 'select') as worker_can_select_lots,
        has_table_privilege('auctionpro_worker', 'lots', 'insert') as worker_can_insert_lots,
        has_table_privilege('auctionpro_worker', 'audit_events', 'insert') as worker_can_insert_audit
    `);

    assert.deepEqual(grants.rows[0], {
      app_can_select_auctions: true,
      app_can_insert_auctions: true,
      app_can_update_auctions: false,
      app_can_delete_auctions: false,
      app_can_select_lots: true,
      app_can_insert_lots: true,
      app_can_update_lots: false,
      app_can_delete_lots: false,
      app_can_insert_audit: true,
      app_can_select_audit: true,
      app_can_update_audit: false,
      app_can_delete_audit: false,
      worker_can_select_auctions: false,
      worker_can_insert_auctions: false,
      worker_can_select_lots: false,
      worker_can_insert_lots: false,
      worker_can_insert_audit: false,
    });

    const indexes = await client.query(
      `
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and indexname = any($1::text[])
      order by indexname
    `,
      [
        [
          'auctions_tenant_dates_idx',
          'auctions_tenant_status_idx',
          'lots_auction_status_idx',
          'lots_current_leader_idx',
          'lots_due_close_idx',
          'audit_events_tenant_time_idx',
          'audit_events_auction_time_idx',
          'audit_events_lot_time_idx',
          'audit_events_bidder_time_idx',
        ],
      ],
    );

    assert.deepEqual(
      indexes.rows.map((row) => row.indexname),
      [
        'auctions_tenant_dates_idx',
        'auctions_tenant_status_idx',
        'audit_events_auction_time_idx',
        'audit_events_bidder_time_idx',
        'audit_events_lot_time_idx',
        'audit_events_tenant_time_idx',
        'lots_auction_status_idx',
        'lots_current_leader_idx',
        'lots_due_close_idx',
      ],
    );
  });
});

test('auction and lot constraints enforce MVP setup invariants', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await cleanupRows(client);

    try {
      await withRollback(client, async () => {
        const tenantId = await createTenant(client, 'auction-schema-tenant-a', 'Auction Tenant A');
        const userId = await createUser(client, 'auction-schema-staff@example.test');

        await setLocalTenantContext(client, {
          tenantId,
          actorType: 'system',
          requestId: 'auction-schema-constraints',
        });

        const auctionId = await createAuction(client, tenantId, { userId });

        await assertRejectsWithSavepoint(
          client,
          () => createAuction(client, tenantId, { title: '   ', userId }),
          /auctions_title_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              insert into auctions (
                tenant_id,
                title,
                timezone,
                currency,
                bidding_opens_at,
                bidding_closes_at
              )
              values ($1, 'Bad currency', 'America/Edmonton', 'cad', $2, $3)
              `,
              [tenantId, '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z'],
            ),
          /auctions_currency_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            createAuction(client, tenantId, {
              opensAt: '2026-08-02T16:00:00Z',
              closesAt: '2026-08-01T16:00:00Z',
              userId,
            }),
          /auctions_time_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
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
              values ($1, 'Bad status', 'America/Edmonton', 'CAD', $2, $3, 'deleted')
              `,
              [tenantId, '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z'],
            ),
          /auctions_status_chk/,
        );

        const globalAuction = await client.query(
          `
          insert into auctions (
            tenant_id,
            title,
            timezone,
            currency,
            bidding_opens_at,
            bidding_closes_at,
            soft_close_enabled,
            trailing_close_enabled,
            trailing_close_trigger_seconds,
            trailing_close_extension_seconds,
            trailing_close_max_extensions,
            effective_close_at
          )
          values ($1, 'Global close auction', 'America/Edmonton', 'CAD', $2, $3, false, true, 90, 60, 4, $3)
          returning id
          `,
          [tenantId, '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z'],
        );
        const globalAuctionId = globalAuction.rows[0].id;

        await createLot(client, tenantId, globalAuctionId, {
          lotNumber: 'global-matching-close',
          closeAt: '2026-08-02T16:00:00Z',
          userId,
        });
        await assertRejectsWithSavepoint(
          client,
          () =>
            createLot(client, tenantId, globalAuctionId, {
              lotNumber: 'global-mismatched-close',
              closeAt: '2026-08-02T16:01:00Z',
              userId,
            }),
          /global trailing-close auctions require every lot scheduled close/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              insert into auctions (
                tenant_id,
                title,
                timezone,
                currency,
                bidding_opens_at,
                bidding_closes_at,
                trailing_close_enabled,
                effective_close_at
              )
              values ($1, 'Invalid global close', 'America/Edmonton', 'CAD', $2, $3, true, $3)
              `,
              [tenantId, '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z'],
            ),
          /auctions_trailing_close_configuration_chk/,
        );

        await createLot(client, tenantId, auctionId, { userId });

        await assertRejectsWithSavepoint(
          client,
          () =>
            createLot(client, tenantId, auctionId, {
              title: 'Duplicate lot number',
              userId,
            }),
          /lots_tenant_id_auction_id_lot_number_key/,
        );

        await assertRejectsWithSavepoint(
          client,
          () => createLot(client, tenantId, auctionId, { lotNumber: ' ', userId }),
          /lots_lot_number_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () => createLot(client, tenantId, auctionId, { title: ' ', userId }),
          /lots_title_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            createLot(client, tenantId, auctionId, {
              openingBidAmount: '-1.00',
              userId,
            }),
          /lots_amount_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            createLot(client, tenantId, auctionId, {
              minimumBidIncrement: '0.00',
              userId,
            }),
          /lots_amount_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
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
              values ($1, $2, 'bad-status', 'Bad status', 100, 10, $3, $3, 'openish')
              `,
              [tenantId, auctionId, '2026-08-02T16:00:00Z'],
            ),
          /lots_status_chk/,
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              insert into lots (
                tenant_id,
                auction_id,
                lot_number,
                title,
                opening_bid_amount,
                minimum_bid_increment,
                scheduled_close_at,
                effective_close_at
              )
              values ($1, $2, 'bad-close', 'Bad close', 100, 10, $3, $4)
              `,
              [tenantId, auctionId, '2026-08-02T16:00:00Z', '2026-08-02T15:59:59Z'],
            ),
          /lots_close_chk/,
        );
      });
    } finally {
      await cleanupRows(client);
    }
  });
});

test('auction and lot RLS isolates selected-tenant staff setup rows', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    await cleanupRows(migratorClient);

    try {
      const tenantAId = await createTenant(
        migratorClient,
        'auction-schema-tenant-a',
        'Auction Tenant A',
      );
      const tenantBId = await createTenant(
        migratorClient,
        'auction-schema-tenant-b',
        'Auction Tenant B',
      );

      await migratorClient.query('begin');

      let auctionAId;
      let auctionBId;

      try {
        await setLocalTenantContext(migratorClient, {
          tenantId: tenantAId,
          actorType: 'system',
          requestId: 'auction-schema-seed-a',
        });
        auctionAId = await createAuction(migratorClient, tenantAId, {
          title: 'Tenant A Auction',
        });
        await createLot(migratorClient, tenantAId, auctionAId, { lotNumber: 'A-1' });

        await setLocalTenantContext(migratorClient, {
          tenantId: tenantBId,
          actorType: 'system',
          requestId: 'auction-schema-seed-b',
        });
        auctionBId = await createAuction(migratorClient, tenantBId, {
          title: 'Tenant B Auction',
        });
        await createLot(migratorClient, tenantBId, auctionBId, { lotNumber: 'B-1' });

        await migratorClient.query('commit');
      } catch (error) {
        await migratorClient.query('rollback').catch(() => {});
        throw error;
      }

      await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
        assert.deepEqual(
          await visibleAuctionTitles(appClient, tenantAId, 'auction-schema-read-a'),
          ['Tenant A Auction'],
        );
        assert.deepEqual(
          await visibleAuctionTitles(appClient, tenantBId, 'auction-schema-read-b'),
          ['Tenant B Auction'],
        );
        assert.deepEqual(
          await visibleLotNumbers(appClient, tenantAId, 'auction-schema-lot-read-a'),
          ['A-1'],
        );
        assert.deepEqual(
          await visibleLotNumbers(appClient, tenantBId, 'auction-schema-lot-read-b'),
          ['B-1'],
        );

        const missingAuctionContext = await appClient.query('select title from auctions');
        const missingLotContext = await appClient.query('select lot_number from lots');
        assert.deepEqual(missingAuctionContext.rows, []);
        assert.deepEqual(missingLotContext.rows, []);

        await appClient.query('begin');

        try {
          await assertRejectsWithSavepoint(
            appClient,
            () =>
              createAuction(appClient, tenantAId, {
                title: 'Missing tenant context auction',
              }),
            /row-level security/,
          );
          await assertRejectsWithSavepoint(
            appClient,
            () =>
              createLot(appClient, tenantAId, auctionAId, {
                lotNumber: 'missing-context-lot',
              }),
            /auction .* not found for lot/,
          );

          await setLocalTenantContext(appClient, {
            tenantId: tenantAId,
            actorType: 'staff_user',
            requestId: 'auction-schema-cross-tenant-write',
          });

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              createAuction(appClient, tenantBId, {
                title: 'Cross tenant auction',
              }),
            /row-level security/,
          );
          await assertRejectsWithSavepoint(
            appClient,
            () =>
              createLot(appClient, tenantAId, auctionBId, {
                lotNumber: 'cross-tenant-lot',
              }),
            /auction .* not found for lot/,
          );
        } finally {
          await appClient.query('rollback');
        }
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});

test('audit_events allows scoped creation events and rejects unsafe tenant context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    await cleanupRows(migratorClient);

    try {
      const tenantAId = await createTenant(
        migratorClient,
        'auction-schema-tenant-a',
        'Auction Tenant A',
      );
      const tenantBId = await createTenant(
        migratorClient,
        'auction-schema-tenant-b',
        'Auction Tenant B',
      );
      const userId = await createUser(migratorClient, 'auction-schema-staff@example.test');

      await migratorClient.query('begin');

      let auctionAId;
      let lotAId;

      try {
        await setLocalTenantContext(migratorClient, {
          tenantId: tenantAId,
          actorType: 'system',
          requestId: 'audit-schema-seed-a',
        });
        auctionAId = await createAuction(migratorClient, tenantAId, {
          title: 'Tenant A Auction',
          userId,
        });
        lotAId = await createLot(migratorClient, tenantAId, auctionAId, {
          lotNumber: 'A-1',
          userId,
        });

        await setLocalTenantContext(migratorClient, {
          tenantId: tenantBId,
          actorType: 'system',
          requestId: 'audit-schema-seed-b',
        });
        await createAuction(migratorClient, tenantBId, {
          title: 'Tenant B Auction',
          userId,
        });

        await migratorClient.query('commit');
      } catch (error) {
        await migratorClient.query('rollback').catch(() => {});
        throw error;
      }

      await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
        await appClient.query('begin');

        try {
          await setLocalTenantContext(appClient, {
            tenantId: tenantAId,
            actorType: 'staff_user',
            actorUserId: userId,
            requestId: 'audit-schema-create-a',
          });

          await appClient.query(
            `
            insert into audit_events (
              tenant_id,
              auction_id,
              lot_id,
              actor_type,
              actor_user_id,
              action,
              after_state,
              request_id
            )
            values ($1, $2, $3, 'staff_user', $4, 'lot.created', '{"status":"draft"}', $5)
            `,
            [tenantAId, auctionAId, lotAId, userId, 'audit-schema-create-a'],
          );

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              appClient.query(
                `
                insert into audit_events (
                  tenant_id,
                  auction_id,
                  actor_type,
                  actor_user_id,
                  action,
                  request_id
                )
                values ($1, $2, 'staff_user', $3, 'auction.created', 'audit-schema-cross')
                `,
                [tenantBId, auctionAId, userId],
              ),
            /row-level security/,
          );

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              appClient.query(
                `
                insert into audit_events (
                  tenant_id,
                  lot_id,
                  actor_type,
                  actor_user_id,
                  action,
                  request_id
                )
                values ($1, $2, 'staff_user', $3, 'lot.created', 'audit-schema-lot-no-auction')
                `,
                [tenantAId, lotAId, userId],
              ),
            /audit_events_lot_requires_auction_chk/,
          );

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              appClient.query(
                `
                insert into audit_events (
                  tenant_id,
                  actor_type,
                  actor_user_id,
                  action,
                  request_id
                )
                values ($1, 'auctioneer', $2, 'auction.created', 'audit-schema-bad-actor')
                `,
                [tenantAId, userId],
              ),
            /audit_events_actor_type_chk/,
          );

          await appClient.query('commit');
        } catch (error) {
          await appClient.query('rollback').catch(() => {});
          throw error;
        }

        await assert.rejects(
          appClient.query(
            `
            insert into audit_events (
              tenant_id,
              actor_type,
              actor_user_id,
              action,
              request_id
            )
            values ($1, 'staff_user', $2, 'auction.created', 'audit-schema-missing-context')
            `,
            [tenantAId, userId],
          ),
          /row-level security/,
        );
      });

      await migratorClient.query('begin');

      try {
        await setLocalTenantContext(migratorClient, {
          tenantId: tenantAId,
          actorType: 'system',
          requestId: 'audit-schema-verify-a',
        });

        const auditRows = await migratorClient.query(
          `
          select action, request_id, after_state
          from audit_events
          where tenant_id = $1
          order by created_at
          `,
          [tenantAId],
        );

        assert.deepEqual(auditRows.rows, [
          {
            action: 'lot.created',
            request_id: 'audit-schema-create-a',
            after_state: { status: 'draft' },
          },
        ]);

        await migratorClient.query('commit');
      } catch (error) {
        await migratorClient.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});
