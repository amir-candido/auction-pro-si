const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['readiness-tenant-a', 'readiness-tenant-b'];
const testEmails = [
  'readiness-bidder-a@example.test',
  'readiness-bidder-b@example.test',
  'readiness-bidder-suspended@example.test',
  'readiness-staff-a@example.test',
  'readiness-staff-b@example.test',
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
        requestId: `readiness-cleanup-${tenant.slug}`,
      });
      await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
      await client.query('delete from auction_registrations where tenant_id = $1', [tenant.id]);
      await client.query('delete from bidder_profiles where tenant_id = $1', [tenant.id]);
      await client.query('delete from auctions where tenant_id = $1', [tenant.id]);
      await client.query('delete from staff_memberships where tenant_id = $1', [tenant.id]);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    }
  }

  await client.query(
    `
    delete from auth_identities
    where user_id in (
      select id
      from users
      where email = any($1::citext[])
        or email::text like 'readiness-%@example.test'
    )
    `,
    [testEmails],
  );
  await client.query(
    `
    delete from users
    where email = any($1::citext[])
      or email::text like 'readiness-%@example.test'
    `,
    [testEmails],
  );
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

async function createUser(client, email, status = 'active') {
  const result = await client.query(
    `
    insert into users (email, status)
    values ($1, $2)
    returning id
    `,
    [email, status],
  );

  return result.rows[0].id;
}

async function createAuction(client, tenantId) {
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
    values ($1, 'Readiness Auction', 'America/Edmonton', 'CAD', '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z', 'published')
    returning id
    `,
    [tenantId],
  );

  return result.rows[0].id;
}

async function createBidderProfile(client, tenantId, userId, email, status = 'active') {
  const result = await client.query(
    `
    insert into bidder_profiles (
      tenant_id,
      user_id,
      first_name,
      last_name,
      email,
      status
    )
    values ($1, $2, 'Ready', 'Bidder', $3, $4)
    returning id
    `,
    [tenantId, userId, email, status],
  );

  return result.rows[0].id;
}

async function createRegistration(client, fixture, overrides = {}) {
  const result = await client.query(
    `
    insert into auction_registrations (
      tenant_id,
      auction_id,
      bidder_profile_id,
      user_id,
      registration_status,
      accepted_terms_at,
      proof_status,
      deposit_status,
      max_winning_lot_limit,
      is_limit_unlimited,
      current_leading_lot_count,
      sold_lot_count,
      total_winning_lot_count,
      manual_blocked,
      manual_block_reason,
      manual_blocked_at,
      manual_blocked_by_user_id,
      readiness_status,
      readiness_blockers
    )
    values (
      $1,
      $2,
      $3,
      $4,
      $5,
      $6,
      $7,
      $8,
      $9,
      $10,
      $11,
      $12,
      $13,
      $14,
      $15,
      $16,
      $17,
      'awaiting_review',
      '{}'
    )
    returning id
    `,
    [
      fixture.tenantId,
      fixture.auctionId,
      fixture.bidderProfileId,
      fixture.bidderUserId,
      overrides.registrationStatus || 'approved',
      overrides.acceptedTermsAt === undefined ? '2026-07-09T12:00:00Z' : overrides.acceptedTermsAt,
      overrides.proofStatus || 'not_required',
      overrides.depositStatus || 'not_required',
      overrides.maxWinningLotLimit === undefined ? 1 : overrides.maxWinningLotLimit,
      overrides.isLimitUnlimited || false,
      overrides.currentLeadingLotCount || 0,
      overrides.soldLotCount || 0,
      overrides.totalWinningLotCount || 0,
      overrides.manualBlocked || false,
      overrides.manualBlocked ? overrides.manualBlockReason || 'staff review' : null,
      overrides.manualBlocked ? '2026-07-09T12:00:00Z' : null,
      overrides.manualBlocked ? fixture.staffUserId : null,
    ],
  );

  return result.rows[0].id;
}

async function createFixture(client, suffix = 'a', profileStatus = 'active') {
  const tenantId = await createTenant(
    client,
    suffix === 'a' ? 'readiness-tenant-a' : 'readiness-tenant-b',
    `Readiness Tenant ${suffix.toUpperCase()}`,
  );
  const bidderUserId = await createUser(client, `readiness-bidder-${suffix}@example.test`);
  const staffUserId = await createUser(client, `readiness-staff-${suffix}@example.test`);

  await setLocalTenantContext(client, {
    tenantId,
    actorType: 'system',
    requestId: `readiness-fixture-${suffix}`,
  });

  const auctionId = await createAuction(client, tenantId);
  const bidderProfileId = await createBidderProfile(
    client,
    tenantId,
    bidderUserId,
    `readiness-bidder-${suffix}@example.test`,
    profileStatus,
  );

  return {
    auctionId,
    bidderProfileId,
    bidderUserId,
    staffUserId,
    tenantId,
  };
}

async function recalculate(client, registrationId) {
  const result = await client.query(
    `
    select
      auction_registration_id::text,
      readiness_status,
      readiness_blockers
    from recalculate_registration_readiness($1)
    `,
    [registrationId],
  );

  return result.rows[0];
}

test('readiness recalculation function has narrow app execute and update grants', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const grants = await client.query(`
      select
        has_function_privilege(
          'auctionpro_app',
          'recalculate_registration_readiness(uuid)',
          'execute'
        ) as app_can_execute,
        has_function_privilege(
          'auctionpro_worker',
          'recalculate_registration_readiness(uuid)',
          'execute'
        ) as worker_can_execute,
        has_column_privilege(
          'auctionpro_app',
          'auction_registrations',
          'readiness_status',
          'update'
        ) as app_can_update_readiness_status,
        has_column_privilege(
          'auctionpro_app',
          'auction_registrations',
          'readiness_blockers',
          'update'
        ) as app_can_update_readiness_blockers,
        has_column_privilege(
          'auctionpro_app',
          'auction_registrations',
          'max_winning_lot_limit',
          'update'
        ) as app_can_update_max_winning_lot_limit,
        has_column_privilege(
          'auctionpro_app',
          'auction_registrations',
          'is_limit_unlimited',
          'update'
        ) as app_can_update_is_limit_unlimited,
        has_table_privilege(
          'auctionpro_app',
          'auction_registrations',
          'delete'
        ) as app_can_delete_registrations
    `);

    assert.deepEqual(grants.rows[0], {
      app_can_execute: true,
      worker_can_execute: false,
      app_can_delete_registrations: false,
      app_can_update_is_limit_unlimited: true,
      app_can_update_max_winning_lot_limit: true,
      app_can_update_readiness_blockers: true,
      app_can_update_readiness_status: true,
    });
  });
});

test('readiness recalculation covers registration, proof, deposit, block, ready, and limit states', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await cleanupRows(client);

    try {
      await withRollback(client, async () => {
        const fixture = await createFixture(client);

        await setLocalTenantContext(client, {
          tenantId: fixture.tenantId,
          actorType: 'staff_user',
          actorUserId: fixture.staffUserId,
          requestId: 'readiness-state-matrix',
        });

        const cases = [
          {
            blockers: ['registration_pending', 'terms_not_accepted', 'limit_zero'],
            expected: 'awaiting_review',
            name: 'pending',
            overrides: {
              acceptedTermsAt: null,
              maxWinningLotLimit: null,
              registrationStatus: 'pending',
            },
          },
          {
            blockers: ['registration_awaiting_deposit', 'deposit_missing'],
            expected: 'awaiting_deposit',
            name: 'awaiting deposit',
            overrides: {
              depositStatus: 'missing',
              registrationStatus: 'awaiting_deposit',
            },
          },
          {
            blockers: ['proof_awaiting_review', 'deposit_awaiting_review'],
            expected: 'awaiting_review',
            name: 'awaiting review',
            overrides: {
              depositStatus: 'pending_review',
              proofStatus: 'pending_review',
            },
          },
          {
            blockers: ['registration_rejected'],
            expected: 'rejected',
            name: 'rejected',
            overrides: { registrationStatus: 'rejected' },
          },
          {
            blockers: ['manual_blocked'],
            expected: 'blocked',
            name: 'blocked',
            overrides: { manualBlocked: true, registrationStatus: 'blocked' },
          },
          {
            blockers: ['account_issue'],
            expected: 'account_issue',
            name: 'account issue',
            overrides: {
              bidderProfileStatus: 'suspended',
            },
          },
          {
            blockers: [],
            expected: 'ready',
            name: 'approved ready',
            overrides: {},
          },
          {
            blockers: ['limit_zero'],
            expected: 'awaiting_review',
            name: 'limit zero',
            overrides: { maxWinningLotLimit: 0 },
          },
          {
            blockers: [],
            expected: 'ready',
            name: 'explicit unlimited',
            overrides: {
              currentLeadingLotCount: 4,
              isLimitUnlimited: true,
              maxWinningLotLimit: null,
              totalWinningLotCount: 4,
            },
          },
          {
            blockers: ['limit_reached'],
            expected: 'limit_reached',
            name: 'limit reached',
            overrides: {
              currentLeadingLotCount: 1,
              maxWinningLotLimit: 1,
              totalWinningLotCount: 1,
            },
          },
        ];

        for (const [index, scenario] of cases.entries()) {
          const bidderUserId = await createUser(
            client,
            `readiness-bidder-a-matrix-${index}@example.test`,
          );
          const bidderProfileId = await createBidderProfile(
            client,
            fixture.tenantId,
            bidderUserId,
            `readiness-bidder-a-matrix-${index}@example.test`,
            scenario.overrides.bidderProfileStatus || 'active',
          );
          const registrationId = await createRegistration(
            client,
            {
              ...fixture,
              bidderProfileId,
              bidderUserId,
            },
            scenario.overrides,
          );
          const row = await recalculate(client, registrationId);

          assert.equal(row.readiness_status, scenario.expected, scenario.name);
          assert.deepEqual(row.readiness_blockers, scenario.blockers, scenario.name);
        }

        const auditEvents = await client.query(
          `
          select action, request_id
          from audit_events
          where tenant_id = $1
            and action = 'registration.readiness_changed'
          `,
          [fixture.tenantId],
        );

        assert.equal(auditEvents.rowCount, 10);
        assert.equal(
          auditEvents.rows.every((row) => row.request_id === 'readiness-state-matrix'),
          true,
        );
      });
    } finally {
      await cleanupRows(client);
    }
  });
});

test('manual block survives other state changes until explicit unblock fields are cleared', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await cleanupRows(client);

    try {
      await withRollback(client, async () => {
        const fixture = await createFixture(client);

        await setLocalTenantContext(client, {
          tenantId: fixture.tenantId,
          actorType: 'staff_user',
          actorUserId: fixture.staffUserId,
          requestId: 'readiness-manual-block',
        });

        const registrationId = await createRegistration(client, fixture, {
          manualBlocked: true,
          registrationStatus: 'approved',
        });

        let row = await recalculate(client, registrationId);
        assert.equal(row.readiness_status, 'blocked');
        assert.deepEqual(row.readiness_blockers, ['manual_blocked']);

        await client.query(
          `
          update auction_registrations
          set
            deposit_status = 'verified',
            proof_status = 'verified',
            max_winning_lot_limit = 10,
            is_limit_unlimited = false
          where tenant_id = $1
            and id = $2
          `,
          [fixture.tenantId, registrationId],
        );

        row = await recalculate(client, registrationId);
        assert.equal(row.readiness_status, 'blocked');
        assert.deepEqual(row.readiness_blockers, ['manual_blocked']);

        await client.query(
          `
          update auction_registrations
          set
            manual_blocked = false,
            manual_block_reason = null,
            manual_blocked_at = null,
            manual_blocked_by_user_id = null
          where tenant_id = $1
            and id = $2
          `,
          [fixture.tenantId, registrationId],
        );

        row = await recalculate(client, registrationId);
        assert.equal(row.readiness_status, 'ready');
        assert.deepEqual(row.readiness_blockers, []);
      });
    } finally {
      await cleanupRows(client);
    }
  });
});

test('readiness recalculation requires tenant context and denies cross-tenant registrations', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    await cleanupRows(migratorClient);

    try {
      let tenantAId;
      let tenantBId;
      let registrationBId;
      let staffUserId;
      let staffUserBId;

      await migratorClient.query('begin');

      try {
        const fixtureA = await createFixture(migratorClient, 'a');
        const fixtureB = await createFixture(migratorClient, 'b');

        tenantAId = fixtureA.tenantId;
        tenantBId = fixtureB.tenantId;
        staffUserId = fixtureA.staffUserId;
        staffUserBId = fixtureB.staffUserId;

        await setLocalTenantContext(migratorClient, {
          tenantId: tenantBId,
          actorType: 'staff_user',
          actorUserId: fixtureB.staffUserId,
          requestId: 'readiness-cross-tenant-seed',
        });
        registrationBId = await createRegistration(migratorClient, fixtureB);

        await migratorClient.query('commit');
      } catch (error) {
        await migratorClient.query('rollback').catch(() => {});
        throw error;
      }

      await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
        await appClient.query('begin');

        try {
          await assertRejectsWithSavepoint(
            appClient,
            () => recalculate(appClient, registrationBId),
            /missing tenant context/,
          );

          await setLocalTenantContext(appClient, {
            tenantId: tenantAId,
            actorType: 'staff_user',
            actorUserId: staffUserId,
            requestId: 'readiness-cross-tenant-denied',
          });

          await assertRejectsWithSavepoint(
            appClient,
            () => recalculate(appClient, registrationBId),
            /auction registration not found/,
          );

          await setLocalTenantContext(appClient, {
            tenantId: tenantBId,
            actorType: 'staff_user',
            actorUserId: staffUserBId,
            requestId: 'readiness-tenant-b-allowed',
          });

          const row = await recalculate(appClient, registrationBId);
          assert.equal(row.readiness_status, 'ready');
        } finally {
          await appClient.query('rollback');
        }
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});
