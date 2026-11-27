const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['bidder-registration-tenant-a', 'bidder-registration-tenant-b'];
const testEmails = [
  'bidder-registration-user-a@example.test',
  'bidder-registration-user-b@example.test',
  'bidder-registration-staff@example.test',
  'bidder-registration-duplicate@example.test',
  'bidder-registration-blank-name@example.test',
  'bidder-registration-invalid-status@example.test',
  'bidder-registration-invalid-deposit@example.test',
  'bidder-registration-invalid-counts@example.test',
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
        requestId: `bidder-registration-cleanup-${tenant.slug}`,
      });
      await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
      await client.query('delete from lots where tenant_id = $1', [tenant.id]);
      await client.query('delete from auction_registrations where tenant_id = $1', [tenant.id]);
      await client.query('delete from bidder_profiles where tenant_id = $1', [tenant.id]);
      await client.query('delete from auctions where tenant_id = $1', [tenant.id]);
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
      status
    )
    values ($1, $2, 'America/Edmonton', 'CAD', $3, $4, $5)
    returning id
    `,
    [
      tenantId,
      options.title || 'Bidder Registration Auction',
      options.opensAt || '2026-08-01T16:00:00Z',
      options.closesAt || '2026-08-02T16:00:00Z',
      options.status || 'published',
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
      effective_close_at
    )
    values ($1, $2, $3, $4, 100, 10, $5, $5)
    returning id
    `,
    [
      tenantId,
      auctionId,
      options.lotNumber || '1',
      options.title || 'Bidder registration lot',
      options.closeAt || '2026-08-02T16:00:00Z',
    ],
  );

  return result.rows[0].id;
}

async function createBidderProfile(client, tenantId, userId, options = {}) {
  const result = await client.query(
    `
    insert into bidder_profiles (
      tenant_id,
      user_id,
      first_name,
      last_name,
      email,
      phone,
      country,
      address,
      status
    )
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    returning id
    `,
    [
      tenantId,
      userId,
      options.firstName || 'Ada',
      options.lastName || 'Bidder',
      options.email || 'bidder-registration-user-a@example.test',
      options.phone || null,
      options.country || null,
      options.address || null,
      options.status || 'active',
    ],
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
      user_id
    )
    values ($1, $2, $3, $4)
    returning id
    `,
    [tenantId, auctionId, bidderProfileId, userId],
  );

  return result.rows[0].id;
}

async function visibleProfiles(client, tenantId, requestId) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId,
      actorType: 'bidder',
      requestId,
    });

    const result = await client.query(
      `
      select email::text as email, first_name, last_name, status
      from bidder_profiles
      order by email::text
      `,
    );

    await client.query('commit');
    return result.rows;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function visibleRegistrations(client, tenantId, requestId) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId,
      actorType: 'bidder',
      requestId,
    });

    const result = await client.query(
      `
      select registration_status, proof_status, deposit_status, readiness_status
      from auction_registrations
      order by created_at
      `,
    );

    await client.query('commit');
    return result.rows;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

test('bidder profile and auction registration tables match the canonical slice 5 shape', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const columns = await client.query(
      `
      select table_name, column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = any($1::text[])
      order by table_name, ordinal_position
      `,
      [['bidder_profiles', 'auction_registrations']],
    );

    assert.deepEqual(
      columns.rows
        .filter((row) => row.table_name === 'bidder_profiles')
        .map((row) => row.column_name),
      [
        'id',
        'tenant_id',
        'user_id',
        'first_name',
        'last_name',
        'email',
        'phone',
        'country',
        'address',
        'status',
        'created_at',
        'updated_at',
      ],
    );

    assert.deepEqual(
      columns.rows
        .filter((row) => row.table_name === 'auction_registrations')
        .map((row) => row.column_name),
      [
        'id',
        'tenant_id',
        'auction_id',
        'bidder_profile_id',
        'user_id',
        'registration_status',
        'accepted_terms_at',
        'proof_status',
        'deposit_status',
        'verified_deposit_amount',
        'verified_deposit_currency',
        'max_winning_lot_limit',
        'is_limit_unlimited',
        'current_leading_lot_count',
        'sold_lot_count',
        'total_winning_lot_count',
        'manual_blocked',
        'manual_block_reason',
        'manual_blocked_at',
        'manual_blocked_by_user_id',
        'readiness_status',
        'readiness_blockers',
        'staff_notes',
        'reviewed_by_user_id',
        'reviewed_at',
        'created_at',
        'updated_at',
      ],
    );
  });
});

test('bidder registration tables have forced RLS, narrow grants, and tenant-aware indexes', async () => {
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
        and c.relname in ('bidder_profiles', 'auction_registrations')
      order by c.relname
    `);

    assert.deepEqual(
      tables.rows.map((row) => row.relname),
      ['auction_registrations', 'bidder_profiles'],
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
        has_table_privilege('auctionpro_app', 'bidder_profiles', 'select')
          as app_can_select_profiles,
        has_table_privilege('auctionpro_app', 'bidder_profiles', 'insert')
          as app_can_insert_profiles,
        has_table_privilege('auctionpro_app', 'bidder_profiles', 'update')
          as app_can_update_profiles,
        has_table_privilege('auctionpro_app', 'bidder_profiles', 'delete')
          as app_can_delete_profiles,
        has_table_privilege('auctionpro_app', 'auction_registrations', 'select')
          as app_can_select_registrations,
        has_table_privilege('auctionpro_app', 'auction_registrations', 'insert')
          as app_can_insert_registrations,
        has_table_privilege('auctionpro_app', 'auction_registrations', 'update')
          as app_can_update_registrations,
        has_column_privilege(
          'auctionpro_app',
          'auction_registrations',
          'accepted_terms_at',
          'update'
        ) as app_can_update_registration_terms,
        has_column_privilege(
          'auctionpro_app',
          'auction_registrations',
          'registration_status',
          'update'
        ) as app_can_update_registration_status,
        has_table_privilege('auctionpro_app', 'auction_registrations', 'delete')
          as app_can_delete_registrations,
        has_table_privilege('auctionpro_worker', 'bidder_profiles', 'select')
          as worker_can_select_profiles,
        has_table_privilege('auctionpro_worker', 'auction_registrations', 'select')
          as worker_can_select_registrations
    `);

    assert.deepEqual(grants.rows[0], {
      app_can_select_profiles: true,
      app_can_insert_profiles: true,
      app_can_update_profiles: false,
      app_can_delete_profiles: false,
      app_can_select_registrations: true,
      app_can_insert_registrations: true,
      app_can_update_registrations: false,
      app_can_update_registration_terms: true,
      app_can_update_registration_status: true,
      app_can_delete_registrations: false,
      worker_can_select_profiles: false,
      worker_can_select_registrations: false,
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
          'bidder_profiles_tenant_status_idx',
          'bidder_profiles_user_idx',
          'registrations_auction_status_idx',
          'registrations_bidder_idx',
          'registrations_readiness_idx',
          'registrations_user_idx',
        ],
      ],
    );

    assert.deepEqual(
      indexes.rows.map((row) => row.indexname),
      [
        'bidder_profiles_tenant_status_idx',
        'bidder_profiles_user_idx',
        'registrations_auction_status_idx',
        'registrations_bidder_idx',
        'registrations_readiness_idx',
        'registrations_user_idx',
      ],
    );

    const constraints = await client.query(
      `
      select conname
      from pg_constraint
      where conname = any($1::text[])
      order by conname
      `,
      [
        [
          'lots_current_leading_bidder_profile_fk',
          'lots_current_leading_registration_fk',
          'lots_final_winner_bidder_profile_fk',
          'lots_final_winner_registration_fk',
        ],
      ],
    );

    assert.deepEqual(
      constraints.rows.map((row) => row.conname),
      [
        'lots_current_leading_bidder_profile_fk',
        'lots_current_leading_registration_fk',
        'lots_final_winner_bidder_profile_fk',
        'lots_final_winner_registration_fk',
      ],
    );
  });
});

test('bidder profile and registration constraints enforce canonical state boundaries', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await cleanupRows(client);

    try {
      await withRollback(client, async () => {
        const tenantId = await createTenant(
          client,
          'bidder-registration-tenant-a',
          'Bidder Registration Tenant A',
        );
        const userId = await createUser(client, 'bidder-registration-user-a@example.test');

        await setLocalTenantContext(client, {
          tenantId,
          actorType: 'system',
          requestId: 'bidder-registration-constraints',
        });

        const auctionId = await createAuction(client, tenantId);
        const bidderProfileId = await createBidderProfile(client, tenantId, userId);

        await assertRejectsWithSavepoint(
          client,
          () =>
            createBidderProfile(client, tenantId, userId, {
              email: 'bidder-registration-duplicate@example.test',
            }),
          /bidder_profiles_tenant_id_user_id_key/,
        );

        await assertRejectsWithSavepoint(
          client,
          async () => {
            const blankNameUserId = await createUser(
              client,
              'bidder-registration-blank-name@example.test',
            );

            return createBidderProfile(client, tenantId, blankNameUserId, {
              firstName: ' ',
              email: 'bidder-registration-blank-name@example.test',
            });
          },
          /bidder_profiles_first_name_chk/,
        );

        const duplicateUserId = await createUser(
          client,
          'bidder-registration-duplicate@example.test',
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            createBidderProfile(client, tenantId, duplicateUserId, {
              status: 'blocked',
            }),
          /bidder_profiles_status_chk/,
        );

        const registrationId = await createAuctionRegistration(
          client,
          tenantId,
          auctionId,
          bidderProfileId,
          userId,
        );

        assert.notEqual(registrationId, bidderProfileId);
        assert.notEqual(registrationId, userId);
        assert.notEqual(bidderProfileId, userId);

        await assertRejectsWithSavepoint(
          client,
          () => createAuctionRegistration(client, tenantId, auctionId, bidderProfileId, userId),
          /auction_registrations_tenant_id_auction_id_bidder_profile.*key/,
        );

        const invalidRegistrationStatusUserId = await createUser(
          client,
          'bidder-registration-invalid-status@example.test',
        );
        const invalidRegistrationStatusProfileId = await createBidderProfile(
          client,
          tenantId,
          invalidRegistrationStatusUserId,
          {
            email: 'bidder-registration-invalid-status@example.test',
          },
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              insert into auction_registrations (
                tenant_id,
                auction_id,
                bidder_profile_id,
                user_id,
                registration_status
              )
              values ($1, $2, $3, $4, 'invited')
              `,
              [
                tenantId,
                auctionId,
                invalidRegistrationStatusProfileId,
                invalidRegistrationStatusUserId,
              ],
            ),
          /auction_registrations_status_chk/,
        );

        const invalidDepositUserId = await createUser(
          client,
          'bidder-registration-invalid-deposit@example.test',
        );
        const invalidDepositProfileId = await createBidderProfile(
          client,
          tenantId,
          invalidDepositUserId,
          {
            email: 'bidder-registration-invalid-deposit@example.test',
          },
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              insert into auction_registrations (
                tenant_id,
                auction_id,
                bidder_profile_id,
                user_id,
                verified_deposit_amount
              )
              values ($1, $2, $3, $4, -1)
              `,
              [tenantId, auctionId, invalidDepositProfileId, invalidDepositUserId],
            ),
          /auction_registrations_deposit_amount_chk/,
        );

        const invalidCountsUserId = await createUser(
          client,
          'bidder-registration-invalid-counts@example.test',
        );
        const invalidCountsProfileId = await createBidderProfile(
          client,
          tenantId,
          invalidCountsUserId,
          {
            email: 'bidder-registration-invalid-counts@example.test',
          },
        );
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              insert into auction_registrations (
                tenant_id,
                auction_id,
                bidder_profile_id,
                user_id,
                current_leading_lot_count,
                sold_lot_count,
                total_winning_lot_count
              )
              values ($1, $2, $3, $4, 1, 1, 1)
              `,
              [tenantId, auctionId, invalidCountsProfileId, invalidCountsUserId],
            ),
          /auction_registration(s_counts|_winning_lot_count_invariant)_chk/,
        );
      });
    } finally {
      await cleanupRows(client);
    }
  });
});

test('bidder profile and registration RLS isolates rows by tenant context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    await cleanupRows(migratorClient);

    try {
      const tenantAId = await createTenant(
        migratorClient,
        'bidder-registration-tenant-a',
        'Bidder Registration Tenant A',
      );
      const tenantBId = await createTenant(
        migratorClient,
        'bidder-registration-tenant-b',
        'Bidder Registration Tenant B',
      );
      const userAId = await createUser(migratorClient, 'bidder-registration-user-a@example.test');
      const userBId = await createUser(migratorClient, 'bidder-registration-user-b@example.test');

      await migratorClient.query('begin');

      let auctionAId;
      let auctionBId;
      let profileAId;
      let profileBId;

      try {
        await setLocalTenantContext(migratorClient, {
          tenantId: tenantAId,
          actorType: 'system',
          requestId: 'bidder-registration-seed-a',
        });
        auctionAId = await createAuction(migratorClient, tenantAId, {
          title: 'Tenant A Bidder Auction',
        });
        profileAId = await createBidderProfile(migratorClient, tenantAId, userAId, {
          email: 'bidder-registration-user-a@example.test',
          firstName: 'Tenant',
          lastName: 'A',
        });
        await createAuctionRegistration(migratorClient, tenantAId, auctionAId, profileAId, userAId);

        await setLocalTenantContext(migratorClient, {
          tenantId: tenantBId,
          actorType: 'system',
          requestId: 'bidder-registration-seed-b',
        });
        auctionBId = await createAuction(migratorClient, tenantBId, {
          title: 'Tenant B Bidder Auction',
        });
        profileBId = await createBidderProfile(migratorClient, tenantBId, userBId, {
          email: 'bidder-registration-user-b@example.test',
          firstName: 'Tenant',
          lastName: 'B',
        });
        await createAuctionRegistration(migratorClient, tenantBId, auctionBId, profileBId, userBId);

        await migratorClient.query('commit');
      } catch (error) {
        await migratorClient.query('rollback').catch(() => {});
        throw error;
      }

      await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
        assert.deepEqual(
          await visibleProfiles(appClient, tenantAId, 'bidder-registration-read-profile-a'),
          [
            {
              email: 'bidder-registration-user-a@example.test',
              first_name: 'Tenant',
              last_name: 'A',
              status: 'active',
            },
          ],
        );
        assert.deepEqual(
          await visibleProfiles(appClient, tenantBId, 'bidder-registration-read-profile-b'),
          [
            {
              email: 'bidder-registration-user-b@example.test',
              first_name: 'Tenant',
              last_name: 'B',
              status: 'active',
            },
          ],
        );
        assert.deepEqual(
          await visibleRegistrations(appClient, tenantAId, 'bidder-registration-read-reg-a'),
          [
            {
              registration_status: 'pending',
              proof_status: 'not_required',
              deposit_status: 'not_required',
              readiness_status: 'awaiting_review',
            },
          ],
        );

        const missingProfiles = await appClient.query('select id from bidder_profiles');
        const missingRegistrations = await appClient.query('select id from auction_registrations');
        assert.deepEqual(missingProfiles.rows, []);
        assert.deepEqual(missingRegistrations.rows, []);

        await appClient.query('begin');

        try {
          await assertRejectsWithSavepoint(
            appClient,
            () =>
              createBidderProfile(appClient, tenantAId, userAId, {
                email: 'missing-context@example.test',
              }),
            /row-level security/,
          );

          await setLocalTenantContext(appClient, {
            tenantId: tenantAId,
            actorType: 'bidder',
            actorUserId: userAId,
            requestId: 'bidder-registration-cross-tenant-write',
          });

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              createBidderProfile(appClient, tenantBId, userBId, {
                email: 'cross-tenant-profile@example.test',
              }),
            /row-level security/,
          );

          await assertRejectsWithSavepoint(
            appClient,
            () => createAuctionRegistration(appClient, tenantAId, auctionBId, profileAId, userAId),
            /violates foreign key constraint/,
          );

          await assertRejectsWithSavepoint(
            appClient,
            () => createAuctionRegistration(appClient, tenantAId, auctionAId, profileBId, userBId),
            /violates foreign key constraint/,
          );
        } finally {
          await appClient.query('rollback');
        }
        const resetContext = await appClient.query(`
          select current_setting('app.current_tenant_id', true) as tenant_id,
                 current_setting('app.current_actor_type', true) as actor_type,
                 current_setting('app.current_actor_user_id', true) as actor_user_id,
                 current_setting('app.current_request_id', true) as request_id
        `);
        for (const value of Object.values(resetContext.rows[0])) {
          assert.ok(value === '' || value === null);
        }
        assert.deepEqual((await appClient.query('select id from bidder_profiles')).rows, []);
        assert.deepEqual((await appClient.query('select id from auction_registrations')).rows, []);
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});

test('lot leader and winner fields must reference registrations and profiles from the same tenant', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await cleanupRows(client);

    try {
      await withRollback(client, async () => {
        const tenantAId = await createTenant(
          client,
          'bidder-registration-tenant-a',
          'Bidder Registration Tenant A',
        );
        const tenantBId = await createTenant(
          client,
          'bidder-registration-tenant-b',
          'Bidder Registration Tenant B',
        );
        const userAId = await createUser(client, 'bidder-registration-user-a@example.test');
        const userBId = await createUser(client, 'bidder-registration-user-b@example.test');

        await setLocalTenantContext(client, {
          tenantId: tenantAId,
          actorType: 'system',
          requestId: 'bidder-registration-lot-fks-a',
        });
        const auctionAId = await createAuction(client, tenantAId);
        const profileAId = await createBidderProfile(client, tenantAId, userAId, {
          email: 'bidder-registration-user-a@example.test',
        });
        const registrationAId = await createAuctionRegistration(
          client,
          tenantAId,
          auctionAId,
          profileAId,
          userAId,
        );
        const lotAId = await createLot(client, tenantAId, auctionAId);

        await setLocalTenantContext(client, {
          tenantId: tenantBId,
          actorType: 'system',
          requestId: 'bidder-registration-lot-fks-b',
        });
        const auctionBId = await createAuction(client, tenantBId);
        const profileBId = await createBidderProfile(client, tenantBId, userBId, {
          email: 'bidder-registration-user-b@example.test',
        });
        const registrationBId = await createAuctionRegistration(
          client,
          tenantBId,
          auctionBId,
          profileBId,
          userBId,
        );

        await setLocalTenantContext(client, {
          tenantId: tenantAId,
          actorType: 'system',
          requestId: 'bidder-registration-lot-fks-update-a',
        });

        await client.query(
          `
          update lots
          set
            current_leading_bidder_profile_id = $3,
            current_leading_auction_registration_id = $4,
            final_winner_bidder_profile_id = $3,
            final_winner_auction_registration_id = $4
          where tenant_id = $1
            and id = $2
          `,
          [tenantAId, lotAId, profileAId, registrationAId],
        );

        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              update lots
              set current_leading_auction_registration_id = $3
              where tenant_id = $1
                and id = $2
              `,
              [tenantAId, lotAId, registrationBId],
            ),
          /lots_current_leading_registration_fk/,
        );

        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              update lots
              set final_winner_bidder_profile_id = $3
              where tenant_id = $1
                and id = $2
              `,
              [tenantAId, lotAId, profileBId],
            ),
          /lots_final_winner_bidder_profile_fk/,
        );
      });
    } finally {
      await cleanupRows(client);
    }
  });
});
