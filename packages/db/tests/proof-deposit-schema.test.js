const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['proof-deposit-tenant-a', 'proof-deposit-tenant-b'];
const testEmails = [
  'proof-deposit-bidder-a@example.test',
  'proof-deposit-bidder-b@example.test',
  'proof-deposit-staff-a@example.test',
  'proof-deposit-staff-disabled@example.test',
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
        requestId: `proof-deposit-cleanup-${tenant.slug}`,
      });
      await client.query('delete from deposit_reviews where tenant_id = $1', [tenant.id]);
      await client.query('delete from proof_uploads where tenant_id = $1', [tenant.id]);
      await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
      await client.query('delete from lots where tenant_id = $1', [tenant.id]);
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

async function createStaffMembership(client, tenantId, userId, status = 'active') {
  await client.query(
    `
    insert into staff_memberships (tenant_id, user_id, role, status)
    values ($1, $2, 'finance_staff', $3)
    `,
    [tenantId, userId, status],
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
    values ($1, $2, 'America/Edmonton', 'CAD', '2026-08-01T16:00:00Z', '2026-08-02T16:00:00Z', 'published')
    returning id
    `,
    [tenantId, title],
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
    values ($1, $2, 'Proof', 'Bidder', $3)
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
      proof_status,
      deposit_status
    )
    values ($1, $2, $3, $4, 'requested', 'missing')
    returning id
    `,
    [tenantId, auctionId, bidderProfileId, userId],
  );

  return result.rows[0].id;
}

async function createProofUpload(client, fixture, suffix = 'initial') {
  const result = await client.query(
    `
    insert into proof_uploads (
      tenant_id,
      auction_id,
      auction_registration_id,
      bidder_profile_id,
      s3_bucket,
      s3_object_key,
      original_filename,
      mime_type,
      file_size_bytes,
      checksum_sha256,
      status,
      uploaded_by_user_id
    )
    values ($1, $2, $3, $4, 'proof-bucket', $5, 'proof.pdf', 'application/pdf', 1234, $6, 'pending_review', $7)
    returning id
    `,
    [
      fixture.tenantId,
      fixture.auctionId,
      fixture.registrationId,
      fixture.bidderProfileId,
      `${fixture.tenantId}/${fixture.auctionId}/${fixture.registrationId}/${suffix}.pdf`,
      'a'.repeat(64),
      fixture.bidderUserId,
    ],
  );

  return result.rows[0].id;
}

async function insertDecisionAndCurrentState(client, fixture, decision) {
  await client.query(
    `
    insert into deposit_reviews (
      tenant_id,
      auction_id,
      auction_registration_id,
      bidder_profile_id,
      proof_upload_id,
      decision,
      verified_amount,
      verified_currency,
      review_notes,
      reviewed_by_user_id
    )
    values ($1, $2, $3, $4, $5, $6, $7, $8, 'reviewed', $9)
    `,
    [
      fixture.tenantId,
      fixture.auctionId,
      fixture.registrationId,
      fixture.bidderProfileId,
      decision.proofId,
      decision.decision,
      decision.verifiedAmount,
      decision.verifiedCurrency,
      fixture.staffUserId,
    ],
  );
  await client.query(
    `
    update proof_uploads
    set status = $1
    where tenant_id = $2
      and auction_id = $3
      and id = $4
    `,
    [decision.proofStatus, fixture.tenantId, fixture.auctionId, decision.proofId],
  );
  await client.query(
    `
    update auction_registrations
    set
      proof_status = $1,
      deposit_status = $2,
      verified_deposit_amount = $3,
      verified_deposit_currency = $4,
      reviewed_by_user_id = $5,
      reviewed_at = now(),
      updated_at = now()
    where tenant_id = $6
      and auction_id = $7
      and id = $8
      and bidder_profile_id = $9
    `,
    [
      decision.proofStatus,
      decision.depositStatus,
      decision.verifiedAmount,
      decision.verifiedCurrency,
      fixture.staffUserId,
      fixture.tenantId,
      fixture.auctionId,
      fixture.registrationId,
      fixture.bidderProfileId,
    ],
  );
}

async function seedFixtures(client) {
  await cleanupRows(client);

  const tenantAId = await createTenant(client, 'proof-deposit-tenant-a', 'Proof Deposit Tenant A');
  const tenantBId = await createTenant(client, 'proof-deposit-tenant-b', 'Proof Deposit Tenant B');
  const bidderAUserId = await createUser(client, 'proof-deposit-bidder-a@example.test');
  const bidderBUserId = await createUser(client, 'proof-deposit-bidder-b@example.test');
  const staffAUserId = await createUser(client, 'proof-deposit-staff-a@example.test');
  const disabledStaffUserId = await createUser(client, 'proof-deposit-staff-disabled@example.test');

  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId: tenantAId,
      actorType: 'system',
      requestId: 'proof-deposit-seed-a',
    });
    await createStaffMembership(client, tenantAId, staffAUserId);
    await createStaffMembership(client, tenantAId, disabledStaffUserId, 'disabled');
    const auctionAId = await createAuction(client, tenantAId, 'Proof Deposit Auction A');
    const bidderAProfileId = await createBidderProfile(
      client,
      tenantAId,
      bidderAUserId,
      'proof-deposit-bidder-a@example.test',
    );
    const registrationAId = await createAuctionRegistration(
      client,
      tenantAId,
      auctionAId,
      bidderAProfileId,
      bidderAUserId,
    );

    await client.query('commit');

    await client.query('begin');

    await setLocalTenantContext(client, {
      tenantId: tenantBId,
      actorType: 'system',
      requestId: 'proof-deposit-seed-b',
    });
    const auctionBId = await createAuction(client, tenantBId, 'Proof Deposit Auction B');
    const bidderBProfileId = await createBidderProfile(
      client,
      tenantBId,
      bidderBUserId,
      'proof-deposit-bidder-b@example.test',
    );
    const registrationBId = await createAuctionRegistration(
      client,
      tenantBId,
      auctionBId,
      bidderBProfileId,
      bidderBUserId,
    );

    await client.query('commit');

    return {
      tenantA: {
        auctionId: auctionAId,
        bidderProfileId: bidderAProfileId,
        bidderUserId: bidderAUserId,
        registrationId: registrationAId,
        staffUserId: staffAUserId,
        disabledStaffUserId,
        tenantId: tenantAId,
      },
      tenantB: {
        auctionId: auctionBId,
        bidderProfileId: bidderBProfileId,
        bidderUserId: bidderBUserId,
        registrationId: registrationBId,
        tenantId: tenantBId,
      },
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

test('proof upload and deposit review tables match the canonical slice 6 shape', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const columns = await client.query(
      `
      select table_name, column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = any($1::text[])
      order by table_name, ordinal_position
      `,
      [['proof_uploads', 'deposit_reviews']],
    );

    assert.deepEqual(
      columns.rows
        .filter((row) => row.table_name === 'proof_uploads')
        .map((row) => row.column_name),
      [
        'id',
        'tenant_id',
        'auction_id',
        'auction_registration_id',
        'bidder_profile_id',
        's3_bucket',
        's3_object_key',
        'original_filename',
        'mime_type',
        'file_size_bytes',
        'checksum_sha256',
        'status',
        'uploaded_by_user_id',
        'uploaded_at',
        'superseded_by_proof_upload_id',
        'superseded_at',
        'created_at',
      ],
    );

    assert.deepEqual(
      columns.rows
        .filter((row) => row.table_name === 'deposit_reviews')
        .map((row) => row.column_name),
      [
        'id',
        'tenant_id',
        'auction_id',
        'auction_registration_id',
        'bidder_profile_id',
        'proof_upload_id',
        'decision',
        'verified_amount',
        'verified_currency',
        'payment_reference',
        'payment_date',
        'review_notes',
        'reviewed_by_user_id',
        'reviewed_at',
        'created_at',
      ],
    );
  });
});

test('proof and deposit tables have forced RLS, narrow grants, and tenant-aware indexes', async () => {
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
        and c.relname in ('proof_uploads', 'deposit_reviews')
      order by c.relname
    `);

    assert.deepEqual(
      tables.rows.map((row) => row.relname),
      ['deposit_reviews', 'proof_uploads'],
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
        has_table_privilege('auctionpro_app', 'proof_uploads', 'select') as app_can_select_proofs,
        has_table_privilege('auctionpro_app', 'proof_uploads', 'insert') as app_can_insert_proofs,
        has_table_privilege('auctionpro_app', 'proof_uploads', 'update') as app_can_update_proofs,
        has_table_privilege('auctionpro_app', 'proof_uploads', 'delete') as app_can_delete_proofs,
        has_table_privilege('auctionpro_app', 'deposit_reviews', 'select') as app_can_select_reviews,
        has_table_privilege('auctionpro_app', 'deposit_reviews', 'insert') as app_can_insert_reviews,
        has_table_privilege('auctionpro_app', 'deposit_reviews', 'update') as app_can_update_reviews,
        has_table_privilege('auctionpro_app', 'deposit_reviews', 'delete') as app_can_delete_reviews,
        has_column_privilege('auctionpro_app', 'auction_registrations', 'proof_status', 'update')
          as app_can_update_proof_status,
        has_column_privilege('auctionpro_app', 'auction_registrations', 'deposit_status', 'update')
          as app_can_update_deposit_status,
        has_column_privilege('auctionpro_app', 'auction_registrations', 'registration_status', 'update')
          as app_can_update_registration_status,
        has_table_privilege('auctionpro_worker', 'proof_uploads', 'select') as worker_can_select_proofs,
        has_table_privilege('auctionpro_worker', 'deposit_reviews', 'select') as worker_can_select_reviews
    `);

    assert.deepEqual(grants.rows[0], {
      app_can_select_proofs: true,
      app_can_insert_proofs: true,
      app_can_update_proofs: true,
      app_can_delete_proofs: false,
      app_can_select_reviews: true,
      app_can_insert_reviews: true,
      app_can_update_reviews: false,
      app_can_delete_reviews: false,
      app_can_update_proof_status: true,
      app_can_update_deposit_status: true,
      app_can_update_registration_status: true,
      worker_can_select_proofs: false,
      worker_can_select_reviews: false,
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
          'deposit_reviews_proof_upload_idx',
          'deposit_reviews_registration_idx',
          'proof_uploads_bidder_idx',
          'proof_uploads_registration_idx',
          'proof_uploads_review_idx',
        ],
      ],
    );

    assert.deepEqual(
      indexes.rows.map((row) => row.indexname),
      [
        'deposit_reviews_proof_upload_idx',
        'deposit_reviews_registration_idx',
        'proof_uploads_bidder_idx',
        'proof_uploads_registration_idx',
        'proof_uploads_review_idx',
      ],
    );
  });
});

test('proof upload intents are tenant-bound, forced-RLS, and immutable after creation', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const table = await client.query(`
      select relrowsecurity as rls_enabled, relforcerowsecurity as rls_forced
      from pg_class
      where oid = 'proof_upload_intents'::regclass
    `);
    const grants = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'proof_upload_intents', 'select') as can_select,
        has_table_privilege('auctionpro_app', 'proof_upload_intents', 'insert') as can_insert,
        has_table_privilege('auctionpro_app', 'proof_upload_intents', 'update') as can_update,
        has_table_privilege('auctionpro_worker', 'proof_upload_intents', 'select') as worker_can_select
    `);
    const trigger = await client.query(`
      select tgname
      from pg_trigger
      where tgrelid = 'proof_upload_intents'::regclass
        and not tgisinternal
    `);

    assert.deepEqual(table.rows, [{ rls_enabled: true, rls_forced: true }]);
    assert.deepEqual(grants.rows, [
      { can_insert: true, can_select: true, can_update: true, worker_can_select: false },
    ]);
    assert.deepEqual(trigger.rows, [{ tgname: 'proof_upload_intents_immutable_fields' }]);
  });
});

test('bidder proof upload RLS allows only own registration metadata', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const fixtures = await seedFixtures(migratorClient);

    try {
      await withClient(connectionStringFor('API_DATABASE_URL'), async (appClient) => {
        await appClient.query('begin');

        try {
          await setLocalTenantContext(appClient, {
            actorType: 'bidder',
            actorUserId: fixtures.tenantA.bidderUserId,
            requestId: 'proof-deposit-bidder-own',
            tenantId: fixtures.tenantA.tenantId,
          });
          const proofId = await createProofUpload(appClient, fixtures.tenantA);
          const visible = await appClient.query(
            `
            select id::text, s3_object_key, status
            from proof_uploads
            `,
          );

          assert.deepEqual(visible.rows, [
            {
              id: proofId,
              s3_object_key: `${fixtures.tenantA.tenantId}/${fixtures.tenantA.auctionId}/${fixtures.tenantA.registrationId}/initial.pdf`,
              status: 'pending_review',
            },
          ]);

          await assertRejectsWithSavepoint(
            appClient,
            () => createProofUpload(appClient, fixtures.tenantB, 'cross-tenant'),
            /violates row-level security policy|permission denied/,
          );

          await appClient.query('commit');
        } catch (error) {
          await appClient.query('rollback').catch(() => {});
          throw error;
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
        assert.deepEqual((await appClient.query('select id from proof_uploads')).rows, []);
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});

test('proof upload RLS hides tenant and bidder rows from missing or wrong context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const fixtures = await seedFixtures(migratorClient);

    try {
      await migratorClient.query('begin');
      await setLocalTenantContext(migratorClient, {
        actorType: 'system',
        requestId: 'proof-deposit-seed-proof-a',
        tenantId: fixtures.tenantA.tenantId,
      });
      await createProofUpload(migratorClient, fixtures.tenantA);
      await migratorClient.query('commit');

      await withClient(connectionStringFor('API_DATABASE_URL'), async (appClient) => {
        const missing = await appClient.query('select id from proof_uploads');

        assert.deepEqual(missing.rows, []);

        await appClient.query('begin');

        try {
          await setLocalTenantContext(appClient, {
            actorType: 'bidder',
            actorUserId: fixtures.tenantB.bidderUserId,
            requestId: 'proof-deposit-wrong-bidder',
            tenantId: fixtures.tenantA.tenantId,
          });
          const wrongBidder = await appClient.query('select id from proof_uploads');

          assert.deepEqual(wrongBidder.rows, []);

          await appClient.query('commit');
        } catch (error) {
          await appClient.query('rollback').catch(() => {});
          throw error;
        }
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});

test('staff proof and deposit review RLS requires active membership in selected tenant', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const fixtures = await seedFixtures(migratorClient);

    try {
      await migratorClient.query('begin');
      await setLocalTenantContext(migratorClient, {
        actorType: 'system',
        requestId: 'proof-deposit-seed-proof-staff',
        tenantId: fixtures.tenantA.tenantId,
      });
      const proofId = await createProofUpload(migratorClient, fixtures.tenantA);
      await migratorClient.query('commit');

      await withClient(connectionStringFor('API_DATABASE_URL'), async (appClient) => {
        await appClient.query('begin');

        try {
          await setLocalTenantContext(appClient, {
            actorType: 'staff_user',
            actorUserId: fixtures.tenantA.staffUserId,
            requestId: 'proof-deposit-staff-active',
            tenantId: fixtures.tenantA.tenantId,
          });
          const proofs = await appClient.query('select id::text from proof_uploads');

          assert.deepEqual(proofs.rows, [{ id: proofId }]);

          const review = await appClient.query(
            `
            insert into deposit_reviews (
              tenant_id,
              auction_id,
              auction_registration_id,
              bidder_profile_id,
              proof_upload_id,
              decision,
              verified_amount,
              verified_currency,
              reviewed_by_user_id
            )
            values ($1, $2, $3, $4, $5, 'verified', 100.00, 'CAD', $6)
            returning decision, verified_amount::text as verified_amount, verified_currency
            `,
            [
              fixtures.tenantA.tenantId,
              fixtures.tenantA.auctionId,
              fixtures.tenantA.registrationId,
              fixtures.tenantA.bidderProfileId,
              proofId,
              fixtures.tenantA.staffUserId,
            ],
          );

          assert.deepEqual(review.rows, [
            {
              decision: 'verified',
              verified_amount: '100.00',
              verified_currency: 'CAD',
            },
          ]);

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              appClient.query(
                `
                update deposit_reviews
                set review_notes = 'mutated'
                where tenant_id = $1
                `,
                [fixtures.tenantA.tenantId],
              ),
            /permission denied/,
          );

          await appClient.query('commit');
        } catch (error) {
          await appClient.query('rollback').catch(() => {});
          throw error;
        }

        await appClient.query('begin');

        try {
          await setLocalTenantContext(appClient, {
            actorType: 'staff_user',
            actorUserId: fixtures.tenantA.disabledStaffUserId,
            requestId: 'proof-deposit-staff-disabled',
            tenantId: fixtures.tenantA.tenantId,
          });
          const hidden = await appClient.query('select id::text from proof_uploads');

          assert.deepEqual(hidden.rows, []);

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              appClient.query(
                `
                insert into deposit_reviews (
                  tenant_id,
                  auction_id,
                  auction_registration_id,
                  bidder_profile_id,
                  proof_upload_id,
                  decision,
                  reviewed_by_user_id
                )
                values ($1, $2, $3, $4, $5, 'rejected', $6)
                `,
                [
                  fixtures.tenantA.tenantId,
                  fixtures.tenantA.auctionId,
                  fixtures.tenantA.registrationId,
                  fixtures.tenantA.bidderProfileId,
                  proofId,
                  fixtures.tenantA.disabledStaffUserId,
                ],
              ),
            /violates row-level security policy/,
          );

          await appClient.query('commit');
        } catch (error) {
          await appClient.query('rollback').catch(() => {});
          throw error;
        }
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});

test('deposit review decisions preserve immutable history and only update current proof/deposit state', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const fixtures = await seedFixtures(migratorClient);

    try {
      await migratorClient.query('begin');
      await setLocalTenantContext(migratorClient, {
        actorType: 'system',
        requestId: 'proof-deposit-action-seed',
        tenantId: fixtures.tenantA.tenantId,
      });
      const verifiedProofId = await createProofUpload(migratorClient, fixtures.tenantA, 'verified');
      const rejectedProofId = await createProofUpload(migratorClient, fixtures.tenantA, 'rejected');
      const resubmissionProofId = await createProofUpload(
        migratorClient,
        fixtures.tenantA,
        'resubmission',
      );
      await migratorClient.query('commit');

      await withClient(connectionStringFor('API_DATABASE_URL'), async (appClient) => {
        await appClient.query('begin');

        try {
          await setLocalTenantContext(appClient, {
            actorType: 'staff_user',
            actorUserId: fixtures.tenantA.staffUserId,
            requestId: 'proof-deposit-action-review',
            tenantId: fixtures.tenantA.tenantId,
          });

          await insertDecisionAndCurrentState(appClient, fixtures.tenantA, {
            decision: 'verified',
            depositStatus: 'verified',
            proofId: verifiedProofId,
            proofStatus: 'verified',
            verifiedAmount: 500,
            verifiedCurrency: 'CAD',
          });
          await insertDecisionAndCurrentState(appClient, fixtures.tenantA, {
            decision: 'rejected',
            depositStatus: 'rejected',
            proofId: rejectedProofId,
            proofStatus: 'rejected',
            verifiedAmount: null,
            verifiedCurrency: null,
          });
          await insertDecisionAndCurrentState(appClient, fixtures.tenantA, {
            decision: 'resubmission_requested',
            depositStatus: 'resubmission_requested',
            proofId: resubmissionProofId,
            proofStatus: 'resubmission_requested',
            verifiedAmount: null,
            verifiedCurrency: null,
          });

          const reviews = await appClient.query(
            `
            select decision, verified_amount::text as verified_amount, verified_currency
            from deposit_reviews
            where tenant_id = $1
              and auction_registration_id = $2
            order by reviewed_at, id
            `,
            [fixtures.tenantA.tenantId, fixtures.tenantA.registrationId],
          );
          const registration = await appClient.query(
            `
            select
              proof_status,
              deposit_status,
              verified_deposit_amount::text as verified_deposit_amount,
              verified_deposit_currency,
              registration_status,
              readiness_status
            from auction_registrations
            where tenant_id = $1
              and id = $2
            `,
            [fixtures.tenantA.tenantId, fixtures.tenantA.registrationId],
          );
          const proofs = await appClient.query(
            `
            select id::text, status
            from proof_uploads
            where tenant_id = $1
              and id = any($2::uuid[])
            order by status, id
            `,
            [fixtures.tenantA.tenantId, [verifiedProofId, rejectedProofId, resubmissionProofId]],
          );

          assert.deepEqual(reviews.rows.map((row) => row.decision).sort(), [
            'rejected',
            'resubmission_requested',
            'verified',
          ]);
          assert.deepEqual(registration.rows, [
            {
              deposit_status: 'resubmission_requested',
              proof_status: 'resubmission_requested',
              readiness_status: 'awaiting_review',
              registration_status: 'pending',
              verified_deposit_amount: null,
              verified_deposit_currency: null,
            },
          ]);
          assert.deepEqual(proofs.rows.map((row) => row.status).sort(), [
            'rejected',
            'resubmission_requested',
            'verified',
          ]);

          await assertRejectsWithSavepoint(
            appClient,
            () =>
              appClient.query(
                `
                update deposit_reviews
                set review_notes = 'mutated'
                where tenant_id = $1
                `,
                [fixtures.tenantA.tenantId],
              ),
            /permission denied/,
          );

          await appClient.query('commit');
        } catch (error) {
          await appClient.query('rollback').catch(() => {});
          throw error;
        }
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});

test('proof history is retained and status constraints reject unsafe states', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const fixtures = await seedFixtures(client);

    try {
      await withRollback(client, async () => {
        await setLocalTenantContext(client, {
          actorType: 'system',
          requestId: 'proof-deposit-history',
          tenantId: fixtures.tenantA.tenantId,
        });
        const firstProofId = await createProofUpload(client, fixtures.tenantA, 'first');
        const replacementProofId = await createProofUpload(client, fixtures.tenantA, 'replacement');

        await client.query(
          `
          update proof_uploads
          set
            status = 'superseded',
            superseded_by_proof_upload_id = $1,
            superseded_at = now()
          where tenant_id = $2
            and id = $3
          `,
          [replacementProofId, fixtures.tenantA.tenantId, firstProofId],
        );

        const proofHistory = await client.query(
          `
          select status
          from proof_uploads
          where tenant_id = $1
          order by created_at, id
          `,
          [fixtures.tenantA.tenantId],
        );

        assert.deepEqual(proofHistory.rows.map((row) => row.status).sort(), [
          'pending_review',
          'superseded',
        ]);

        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              update proof_uploads
              set status = 'superseded'
              where tenant_id = $1
                and id = $2
              `,
              [fixtures.tenantA.tenantId, replacementProofId],
            ),
          /proof_uploads_superseded_chk/,
        );

        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query(
              `
              insert into deposit_reviews (
                tenant_id,
                auction_id,
                auction_registration_id,
                bidder_profile_id,
                decision,
                verified_amount,
                reviewed_by_user_id
              )
              values ($1, $2, $3, $4, 'rejected', 100.00, $5)
              `,
              [
                fixtures.tenantA.tenantId,
                fixtures.tenantA.auctionId,
                fixtures.tenantA.registrationId,
                fixtures.tenantA.bidderProfileId,
                fixtures.tenantA.staffUserId,
              ],
            ),
          /deposit_reviews_unverified_fields_chk/,
        );
      });
    } finally {
      await cleanupRows(client);
    }
  });
});
