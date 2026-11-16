import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const apiTestDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(apiTestDir, '..', '..', '..');
const apiEntrypoint = path.join(repoRoot, 'apps', 'api', 'src', 'index.ts');
const apiDatabaseUrl =
  process.env.API_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://auctionpro_app:local_password@localhost:5432/auctionpro';
const migratorDatabaseUrl =
  process.env.MIGRATOR_DATABASE_URL ||
  'postgres://auctionpro_migrator:local_migrator_password@localhost:5432/auctionpro';
const staffReadinessUserPoolId = 'api-staff-readiness-pool';
const staffReadinessAppClientId = 'api-staff-readiness-client';
const staffReadinessToken = 'api-staff-readiness-token';
const staffReadinessEmails = [
  'api-staff-readiness-active@example.test',
  'api-staff-readiness-bidder-identity@example.test',
  'api-staff-readiness-disabled@example.test',
  'api-staff-readiness-limit-reached@example.test',
  'api-staff-readiness-none@example.test',
  'api-staff-readiness-bidder-ready@example.test',
  'api-staff-readiness-bidder-blocked@example.test',
  'api-staff-readiness-bidder-cross@example.test',
];
const staffReadinessAuctionTitles = [
  'API Staff Readiness Tenant A',
  'API Staff Readiness Tenant B',
];
const forbiddenSafeTerms = [
  staffReadinessToken,
  'Authorization',
  'Bearer',
  'api-staff-readiness-active-sub',
  's3_object_key',
  's3ObjectKey',
  'private/proof-key',
  'payment_reference',
  'wire-secret-reference',
  'review_notes',
  'raw-payment-evidence',
  'postgres://',
  'local_password',
  'local_migrator_password',
];

function assertNoForbiddenTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenSafeTerms) {
    assert.equal(serialized.includes(term), false, `staff readiness output leaked ${term}`);
  }
}

function readJsonLine(stream, processHandle, stderrLines, predicate) {
  return new Promise((resolve, reject) => {
    let buffer = '';

    function onData(chunk) {
      buffer += chunk.toString('utf8');

      for (;;) {
        const newlineIndex = buffer.indexOf('\n');

        if (newlineIndex === -1) {
          return;
        }

        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);

        if (!line.trim()) {
          continue;
        }

        const parsed = JSON.parse(line);

        if (predicate(parsed)) {
          cleanup();
          resolve(parsed);
          return;
        }
      }
    }

    function onError(error) {
      cleanup();
      reject(error);
    }

    function onExit(code, signal) {
      cleanup();
      reject(
        new Error(
          `API process exited before expected log line: code=${code} signal=${signal} stderr=${stderrLines.join('')}`,
        ),
      );
    }

    function cleanup() {
      stream.off('data', onData);
      stream.off('error', onError);
      processHandle.off('exit', onExit);
    }

    stream.on('data', onData);
    stream.on('error', onError);
    processHandle.on('exit', onExit);
  });
}

function requestJson(port, method, requestPath, requestId, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: requestPath,
        method,
        headers: {
          'x-request-id': requestId,
          ...headers,
        },
      },
      (response) => {
        let responseBody = '';

        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          responseBody += chunk;
        });
        response.on('end', () => {
          try {
            resolve({
              body: JSON.parse(responseBody),
              headers: response.headers,
              statusCode: response.statusCode,
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );

    request.on('error', reject);
    request.end();
  });
}

async function withMigratorDatabaseClient(callback) {
  const client = new Client({ connectionString: migratorDatabaseUrl });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function setTenantContext(client, tenantId, requestId, actorUserId = '') {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'system', true),
      set_config('app.current_actor_user_id', $2, true),
      set_config('app.current_request_id', $3, true)
    `,
    [tenantId, actorUserId, requestId],
  );
}

async function tenantMap(client) {
  const result = await client.query(
    `
    select slug, id
    from tenants
    where slug = any($1::text[])
    order by slug
    `,
    [['tenant-a', 'tenant-b']],
  );

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff readiness API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffReadinessRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffReadinessEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-readiness-cleanup-${slug}`);

      const auctionResult = await client.query(
        `
        select id
        from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, staffReadinessAuctionTitles],
      );
      const auctionIds = auctionResult.rows.map((row) => row.id);

      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and request_id like 'api-staff-readiness-%'
        `,
        [tenantId],
      );
      await client.query(
        `
        delete from deposit_reviews
        where tenant_id = $1
          and auction_id = any($2::uuid[])
        `,
        [tenantId, auctionIds],
      );
      await client.query(
        `
        delete from proof_uploads
        where tenant_id = $1
          and auction_id = any($2::uuid[])
        `,
        [tenantId, auctionIds],
      );

      if (userIds.length > 0) {
        await client.query('delete from auction_registrations where user_id = any($1::uuid[])', [
          userIds,
        ]);
        await client.query('delete from bidder_profiles where user_id = any($1::uuid[])', [
          userIds,
        ]);
        await client.query('delete from staff_memberships where user_id = any($1::uuid[])', [
          userIds,
        ]);
      }

      await client.query('delete from auctions where tenant_id = $1 and id = any($2::uuid[])', [
        tenantId,
        auctionIds,
      ]);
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
    [staffReadinessEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [staffReadinessEmails]);
}

async function seedStaffReadinessRows(client) {
  const tenants = await tenantMap(client);
  const activeStaffId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-readiness-active-sub',
    email: 'api-staff-readiness-active@example.test',
  });
  await insertStaffUser(client, {
    cognitoSub: 'api-staff-readiness-bidder-identity-sub',
    email: 'api-staff-readiness-bidder-identity@example.test',
    identityKind: 'bidder',
  });
  const disabledStaffId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-readiness-disabled-sub',
    email: 'api-staff-readiness-disabled@example.test',
  });

  await insertStaffUser(client, {
    cognitoSub: 'api-staff-readiness-none-sub',
    email: 'api-staff-readiness-none@example.test',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), activeStaffId, {
    role: 'support_operator',
    status: 'active',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), disabledStaffId, {
    role: 'auction_manager',
    status: 'disabled',
  });

  const auctionAId = await insertAuction(client, tenants.get('tenant-a'), {
    title: 'API Staff Readiness Tenant A',
  });
  const auctionBId = await insertAuction(client, tenants.get('tenant-b'), {
    title: 'API Staff Readiness Tenant B',
  });
  const ready = await insertRegistrationFixture(client, tenants.get('tenant-a'), {
    auctionId: auctionAId,
    bidderEmail: 'api-staff-readiness-bidder-ready@example.test',
    firstName: 'Ready',
    lastName: 'Bidder',
    readinessBlockers: [],
    readinessStatus: 'ready',
    registrationStatus: 'approved',
    staffNotes: 'Staff-only readiness note',
  });
  const blocked = await insertRegistrationFixture(client, tenants.get('tenant-a'), {
    auctionId: auctionAId,
    bidderEmail: 'api-staff-readiness-bidder-blocked@example.test',
    firstName: 'Blocked',
    lastName: 'Bidder',
    manualBlockReason: 'Manual risk review',
    readinessBlockers: ['manual_blocked'],
    readinessStatus: 'blocked',
    registrationStatus: 'blocked',
    staffNotes: 'Manual block note',
  });
  const limitReached = await insertRegistrationFixture(client, tenants.get('tenant-a'), {
    auctionId: auctionAId,
    bidderEmail: 'api-staff-readiness-limit-reached@example.test',
    currentLeadingLotCount: 2,
    firstName: 'Limit',
    lastName: 'Reached',
    maxWinningLotLimit: 2,
    readinessBlockers: ['limit_reached'],
    readinessStatus: 'limit_reached',
    registrationStatus: 'approved',
    soldLotCount: 0,
    staffNotes: 'Limit reached note',
  });
  const cross = await insertRegistrationFixture(client, tenants.get('tenant-b'), {
    auctionId: auctionBId,
    bidderEmail: 'api-staff-readiness-bidder-cross@example.test',
    firstName: 'Cross',
    lastName: 'Tenant',
    readinessBlockers: ['registration_awaiting_review'],
    readinessStatus: 'awaiting_review',
    registrationStatus: 'pending',
    staffNotes: 'Cross tenant note',
  });

  await insertProofAndDepositReview(client, tenants.get('tenant-a'), ready, {
    objectKey: `private/proof-key/${ready.registrationId}/wire.pdf`,
  });

  return {
    auctionAId,
    auctionBId,
    blocked,
    cross,
    limitReached,
    ready,
    tenants,
  };
}

async function insertUser(client, email) {
  const result = await client.query(
    `
    insert into users (email, status)
    values ($1, 'active')
    returning id::text
    `,
    [email],
  );

  return result.rows[0].id;
}

async function insertStaffUser(client, fixture) {
  const userId = await insertUser(client, fixture.email);

  await client.query(
    `
    insert into auth_identities (
      user_id,
      provider,
      cognito_user_pool_id,
      cognito_sub,
      identity_kind,
      email_at_provider
    )
    values ($1, 'cognito', $2, $3, $4, $5)
    `,
    [
      userId,
      staffReadinessUserPoolId,
      fixture.cognitoSub,
      fixture.identityKind || 'staff',
      fixture.email,
    ],
  );

  return userId;
}

async function insertStaffMembership(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-readiness-membership-${userId}`);
    await client.query(
      `
      insert into staff_memberships (tenant_id, user_id, role, status, invited_at, accepted_at)
      values ($1, $2, $3, $4, now(), case when $4 = 'active' then now() else null end)
      `,
      [tenantId, userId, fixture.role, fixture.status],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertAuction(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-readiness-auction-${tenantId}`);
    const result = await client.query(
      `
      insert into auctions (
        tenant_id,
        title,
        timezone,
        currency,
        bidding_opens_at,
        bidding_closes_at,
        status,
        published_at
      )
      values ($1, $2, 'America/Edmonton', 'CAD', $3, $4, 'published', $5)
      returning id::text
      `,
      [
        tenantId,
        fixture.title,
        '2026-08-01T16:00:00.000Z',
        '2026-08-02T16:00:00.000Z',
        '2026-07-01T12:00:00.000Z',
      ],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertRegistrationFixture(client, tenantId, fixture) {
  await client.query('begin');

  try {
    const userId = await insertUser(client, fixture.bidderEmail);
    await setTenantContext(client, tenantId, `api-staff-readiness-registration-${userId}`, userId);
    const profileResult = await client.query(
      `
      insert into bidder_profiles (
        tenant_id,
        user_id,
        first_name,
        last_name,
        email
      )
      values ($1, $2, $3, $4, $5)
      returning id::text
      `,
      [tenantId, userId, fixture.firstName, fixture.lastName, fixture.bidderEmail],
    );
    const registrationResult = await client.query(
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
        verified_deposit_amount,
        verified_deposit_currency,
        max_winning_lot_limit,
        is_limit_unlimited,
        current_leading_lot_count,
        sold_lot_count,
        total_winning_lot_count,
        manual_blocked,
        manual_block_reason,
        readiness_status,
        readiness_blockers,
        staff_notes,
        reviewed_by_user_id,
        reviewed_at
      )
      values (
        $1, $2, $3, $4, $5, now(), 'verified', 'verified', 1500, 'CAD',
        $6, false, $7, $8, $7::integer + $8::integer, $9, $10, $11, $12::text[], $13, null, now()
      )
      returning id::text
      `,
      [
        tenantId,
        fixture.auctionId,
        profileResult.rows[0].id,
        userId,
        fixture.registrationStatus,
        fixture.maxWinningLotLimit ?? 2,
        fixture.currentLeadingLotCount ?? 1,
        fixture.soldLotCount ?? 0,
        fixture.registrationStatus === 'blocked',
        fixture.manualBlockReason || null,
        fixture.readinessStatus,
        fixture.readinessBlockers,
        fixture.staffNotes,
      ],
    );

    await client.query('commit');

    return {
      auctionId: fixture.auctionId,
      bidderProfileId: profileResult.rows[0].id,
      bidderUserId: userId,
      registrationId: registrationResult.rows[0].id,
      tenantId,
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertProofAndDepositReview(client, tenantId, registration, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(
      client,
      tenantId,
      `api-staff-readiness-proof-${registration.registrationId}`,
      registration.bidderUserId,
    );
    const proofResult = await client.query(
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
      values (
        $1, $2, $3, $4, 'api-staff-readiness-private-bucket', $5, 'wire.pdf',
        'application/pdf', 12345, $6, 'verified', $7
      )
      returning id::text
      `,
      [
        tenantId,
        registration.auctionId,
        registration.registrationId,
        registration.bidderProfileId,
        fixture.objectKey,
        'c'.repeat(64),
        registration.bidderUserId,
      ],
    );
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
        payment_reference,
        payment_date,
        review_notes,
        reviewed_by_user_id
      )
      values (
        $1, $2, $3, $4, $5, 'verified', 1500, 'CAD',
        'wire-secret-reference', '2026-07-01', 'raw-payment-evidence', $6
      )
      `,
      [
        tenantId,
        registration.auctionId,
        registration.registrationId,
        registration.bidderProfileId,
        proofResult.rows[0].id,
        registration.bidderUserId,
      ],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function staffReadinessApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    STAFF_COGNITO_APP_CLIENT_ID: staffReadinessAppClientId,
    STAFF_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${staffReadinessUserPoolId}`,
    STAFF_COGNITO_USER_POOL_ID: staffReadinessUserPoolId,
    STAFF_AUTH_TEST_BEARER_TOKEN: staffReadinessToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: cognitoSub,
    STAFF_AUTH_TEST_EMAIL: 'staff-readiness-token-email@example.test',
  };
}

async function startApi(envOverrides = {}) {
  const apiProcess = spawn(process.execPath, ['--experimental-strip-types', apiEntrypoint], {
    cwd: repoRoot,
    env: {
      ...process.env,
      APP_ENV: 'test',
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '0',
      ...envOverrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderrLines = [];

  apiProcess.stderr.on('data', (chunk) => {
    stderrLines.push(chunk.toString('utf8'));
  });

  const listenLog = await readJsonLine(
    apiProcess.stdout,
    apiProcess,
    stderrLines,
    (line) => line.action === 'api.listen' && line.result === 'ok',
  );

  return {
    apiProcess,
    port: listenLog.port,
    stderrLines,
  };
}

function listPath(fixtures, query = '') {
  return `/staff/tenants/${fixtures.tenants.get('tenant-a')}/auctions/${fixtures.auctionAId}/registrations/readiness${query}`;
}

function detailPath(fixtures, registrationId) {
  return `/staff/tenants/${fixtures.tenants.get('tenant-a')}/auctions/${fixtures.auctionAId}/registrations/${registrationId}/readiness`;
}

test('staff readiness API lists, filters, and reads tenant registrations safely', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffReadinessRows(client);
    const fixtures = await seedStaffReadinessRows(client);
    const api = await startApi(staffReadinessApiEnv('api-staff-readiness-active-sub'));

    try {
      const listLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action ===
            `GET /staff/tenants/${fixtures.tenants.get('tenant-a')}/auctions/${fixtures.auctionAId}/registrations/readiness` &&
          line.request_id === 'api-staff-readiness-list',
      );
      const listResponse = await requestJson(
        api.port,
        'GET',
        listPath(fixtures),
        'api-staff-readiness-list',
        { authorization: `Bearer ${staffReadinessToken}` },
      );

      assert.equal(listResponse.statusCode, 200, JSON.stringify(listResponse.body));
      assert.equal(listResponse.headers['cache-control'], 'no-store');
      assert.equal(listResponse.body.registrations.length, 3);
      assert.equal(
        JSON.stringify(listResponse.body).includes(fixtures.cross.registrationId),
        false,
      );

      const ready = listResponse.body.registrations.find(
        (registration) => registration.auctionRegistrationId === fixtures.ready.registrationId,
      );
      assert.equal(ready.bidder.email, 'api-staff-readiness-bidder-ready@example.test');
      assert.equal(ready.readinessStatus, 'ready');
      assert.equal(ready.review.staffNotes, 'Staff-only readiness note');
      assert.equal(ready.proof.latestUpload.originalFilename, 'wire.pdf');
      assert.equal(ready.proof.latestUpload.fileSizeBytes, 12345);
      assert.equal(ready.deposit.latestDecision, 'verified');
      assert.deepEqual(ready.limit, {
        isLimitReached: false,
        isUnlimited: false,
        maxWinningLotLimit: 2,
      });
      assert.equal(ready.limit.maxWinningLotLimit, 2);
      assert.deepEqual(ready.counts, {
        currentLeadingLotCount: 1,
        soldLotCount: 0,
        totalWinningLotCount: 1,
      });
      assert.equal(ready.counts.totalWinningLotCount, 1);

      const limitReached = listResponse.body.registrations.find(
        (registration) =>
          registration.auctionRegistrationId === fixtures.limitReached.registrationId,
      );
      assert.deepEqual(limitReached.limit, {
        isLimitReached: true,
        isUnlimited: false,
        maxWinningLotLimit: 2,
      });
      assert.deepEqual(limitReached.counts, {
        currentLeadingLotCount: 2,
        soldLotCount: 0,
        totalWinningLotCount: 2,
      });
      assert.equal(limitReached.review.staffNotes, 'Limit reached note');
      assertNoForbiddenTerms(listResponse.body);

      const listLog = await listLogPromise;
      assertNoForbiddenTerms(listLog);
      assert.equal(JSON.stringify(listLog).includes('Staff-only readiness note'), false);

      const filteredResponse = await requestJson(
        api.port,
        'GET',
        listPath(fixtures, '?readinessStatus=blocked&blocker=manual_blocked'),
        'api-staff-readiness-filtered',
        { authorization: `Bearer ${staffReadinessToken}` },
      );

      assert.equal(filteredResponse.statusCode, 200, JSON.stringify(filteredResponse.body));
      assert.deepEqual(
        filteredResponse.body.registrations.map(
          (registration) => registration.auctionRegistrationId,
        ),
        [fixtures.blocked.registrationId],
      );
      assert.equal(filteredResponse.body.registrations[0].manualBlock.reason, 'Manual risk review');
      assert.equal(filteredResponse.body.registrations[0].review.staffNotes, 'Manual block note');
      assertNoForbiddenTerms(filteredResponse.body);

      const detailResponse = await requestJson(
        api.port,
        'GET',
        detailPath(fixtures, fixtures.ready.registrationId),
        'api-staff-readiness-detail',
        { authorization: `Bearer ${staffReadinessToken}` },
      );

      assert.equal(detailResponse.statusCode, 200, JSON.stringify(detailResponse.body));
      assert.deepEqual(detailResponse.body.registration, ready);
      assertNoForbiddenTerms(detailResponse.body);
    } finally {
      api.apiProcess.kill();
      await cleanupStaffReadinessRows(client);
    }
  });
});

test('staff readiness API denies invalid filters, missing membership, inactive membership, and cross-tenant detail', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffReadinessRows(client);
    const fixtures = await seedStaffReadinessRows(client);
    const activeApi = await startApi(staffReadinessApiEnv('api-staff-readiness-active-sub'));
    const bidderIdentityApi = await startApi(
      staffReadinessApiEnv('api-staff-readiness-bidder-identity-sub'),
    );
    const disabledApi = await startApi(staffReadinessApiEnv('api-staff-readiness-disabled-sub'));
    const noneApi = await startApi(staffReadinessApiEnv('api-staff-readiness-none-sub'));

    try {
      const invalidFilter = await requestJson(
        activeApi.port,
        'GET',
        listPath(fixtures, '?readinessStatus=ready&blocker=not%20safe'),
        'api-staff-readiness-invalid-filter',
        { authorization: `Bearer ${staffReadinessToken}` },
      );
      const disabledMembership = await requestJson(
        disabledApi.port,
        'GET',
        listPath(fixtures),
        'api-staff-readiness-disabled',
        { authorization: `Bearer ${staffReadinessToken}` },
      );
      const bidderIdentity = await requestJson(
        bidderIdentityApi.port,
        'GET',
        listPath(fixtures),
        'api-staff-readiness-bidder-identity',
        { authorization: `Bearer ${staffReadinessToken}` },
      );
      const missingMembership = await requestJson(
        noneApi.port,
        'GET',
        listPath(fixtures),
        'api-staff-readiness-no-membership',
        { authorization: `Bearer ${staffReadinessToken}` },
      );
      const crossTenantList = await requestJson(
        activeApi.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-b')}/auctions/${fixtures.auctionBId}/registrations/readiness`,
        'api-staff-readiness-cross-list',
        { authorization: `Bearer ${staffReadinessToken}` },
      );
      const wrongRegistrationTenant = await requestJson(
        activeApi.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/auctions/${fixtures.auctionBId}/registrations/${fixtures.cross.registrationId}/readiness`,
        'api-staff-readiness-cross-detail',
        { authorization: `Bearer ${staffReadinessToken}` },
      );

      assert.equal(invalidFilter.statusCode, 400);
      assert.equal(invalidFilter.body.error, 'invalid_staff_readiness_filter');
      assert.equal(disabledMembership.statusCode, 403);
      assert.equal(disabledMembership.body.error, 'staff_tenant_membership_inactive');
      assert.equal(bidderIdentity.statusCode, 403);
      assert.equal(bidderIdentity.body.error, 'staff_identity_wrong_kind');
      assert.equal(missingMembership.statusCode, 403);
      assert.equal(missingMembership.body.error, 'staff_tenant_membership_not_found');
      assert.equal(crossTenantList.statusCode, 403);
      assert.equal(crossTenantList.body.error, 'staff_tenant_membership_not_found');
      assert.equal(wrongRegistrationTenant.statusCode, 404);
      assert.equal(wrongRegistrationTenant.body.error, 'auction_registration_not_found');
      assertNoForbiddenTerms([
        invalidFilter.body,
        bidderIdentity.body,
        disabledMembership.body,
        missingMembership.body,
        crossTenantList.body,
        wrongRegistrationTenant.body,
      ]);
    } finally {
      activeApi.apiProcess.kill();
      bidderIdentityApi.apiProcess.kill();
      disabledApi.apiProcess.kill();
      noneApi.apiProcess.kill();
      await cleanupStaffReadinessRows(client);
    }
  });
});
