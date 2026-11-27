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
const staffBidAttemptUserPoolId = 'api-staff-bid-attempt-pool';
const staffBidAttemptAppClientId = 'api-staff-bid-attempt-client';
const staffBidAttemptToken = 'api-staff-bid-attempt-token';
const staffBidAttemptEmails = [
  'api-staff-bid-attempt-manager@example.test',
  'api-staff-bid-attempt-bidder@example.test',
];
const staffBidAttemptAuctionTitles = [
  'API Staff Bid Attempts Tenant A',
  'API Staff Bid Attempts Tenant B',
];
const forbiddenSafeTerms = [
  staffBidAttemptToken,
  'Authorization',
  'Bearer',
  'api-staff-bid-attempt-manager-sub',
  'request_metadata',
  'raw-payment-evidence',
  'payment_reference',
  's3_object_key',
  'private/proof-key',
  'postgres://',
  'local_password',
  'local_migrator_password',
];

function assertNoForbiddenTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenSafeTerms) {
    assert.equal(serialized.includes(term), false, `staff bid-attempt output leaked ${term}`);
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff bid-attempt API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffBidAttemptRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffBidAttemptEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-bid-attempt-cleanup-${slug}`);

      const auctionResult = await client.query(
        `
        select id
        from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, staffBidAttemptAuctionTitles],
      );
      const auctionIds = auctionResult.rows.map((row) => row.id);

      await client.query(
        'delete from bid_attempts where tenant_id = $1 and auction_id = any($2::uuid[])',
        [tenantId, auctionIds],
      );
      await client.query(
        'delete from auction_registrations where tenant_id = $1 and auction_id = any($2::uuid[])',
        [tenantId, auctionIds],
      );
      await client.query(
        'delete from bidder_profiles where tenant_id = $1 and user_id = any($2::uuid[])',
        [tenantId, userIds],
      );
      await client.query('delete from lots where tenant_id = $1 and auction_id = any($2::uuid[])', [
        tenantId,
        auctionIds,
      ]);
      await client.query('delete from auctions where tenant_id = $1 and id = any($2::uuid[])', [
        tenantId,
        auctionIds,
      ]);

      if (userIds.length > 0) {
        await client.query(
          'delete from staff_memberships where tenant_id = $1 and user_id = any($2::uuid[])',
          [tenantId, userIds],
        );
      }

      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    }
  }

  if (userIds.length > 0) {
    await client.query('delete from auth_identities where user_id = any($1::uuid[])', [userIds]);
    await client.query('delete from users where id = any($1::uuid[])', [userIds]);
  }
}

async function seedFixture(client) {
  const tenants = await tenantMap(client);
  const tenantAId = tenants.get('tenant-a');
  const tenantBId = tenants.get('tenant-b');
  const managerUserId = await insertUserWithIdentity(
    client,
    'api-staff-bid-attempt-manager@example.test',
    'api-staff-bid-attempt-manager-sub',
    'staff',
  );
  const bidderUserId = await insertUserWithIdentity(
    client,
    'api-staff-bid-attempt-bidder@example.test',
    'api-staff-bid-attempt-bidder-sub',
    'bidder',
  );
  const tenantAFixture = await seedTenantFixture(
    client,
    tenantAId,
    managerUserId,
    bidderUserId,
    'API Staff Bid Attempts Tenant A',
    'api-staff-bid-attempt-a',
  );
  const tenantBFixture = await seedTenantFixture(
    client,
    tenantBId,
    managerUserId,
    bidderUserId,
    'API Staff Bid Attempts Tenant B',
    'api-staff-bid-attempt-b',
  );

  await insertStaffMembership(client, tenantAId, managerUserId, 'auction_manager');

  return {
    managerUserId,
    tenantAId,
    tenantBId,
    tenantA: tenantAFixture,
    tenantB: tenantBFixture,
  };
}

async function insertUserWithIdentity(client, email, cognitoSub, identityKind) {
  const result = await client.query(
    `
    insert into users (email, first_name, last_name, status)
    values ($1, 'API', 'StaffBidAttempt', 'active')
    returning id
    `,
    [email],
  );
  const userId = result.rows[0].id;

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
    [userId, staffBidAttemptUserPoolId, cognitoSub, identityKind, email],
  );

  return userId;
}

async function insertStaffMembership(client, tenantId, userId, role) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-bid-attempt-membership-${userId}`);
    await client.query(
      `
      insert into staff_memberships (tenant_id, user_id, role, status, invited_at, accepted_at)
      values ($1, $2, $3, 'active', now(), now())
      on conflict (tenant_id, user_id)
      do update set role = excluded.role, status = excluded.status, accepted_at = excluded.accepted_at
      `,
      [tenantId, userId, role],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function seedTenantFixture(
  client,
  tenantId,
  managerUserId,
  bidderUserId,
  auctionTitle,
  keyPrefix,
) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `${keyPrefix}-seed`, managerUserId);
    const auction = await client.query(
      `
      insert into auctions (
        tenant_id,
        title,
        description,
        timezone,
        currency,
        bidding_opens_at,
        bidding_closes_at,
        status,
        created_by_user_id,
        updated_by_user_id
      )
      values (
        $1,
        $2,
        'Retained bid attempts API test',
        'America/Edmonton',
        'CAD',
        now() - interval '1 hour',
        now() + interval '1 day',
        'open',
        $3,
        $3
      )
      returning id
      `,
      [tenantId, auctionTitle, managerUserId],
    );
    const auctionId = auction.rows[0].id;
    const lot = await client.query(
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
        status,
        created_by_user_id,
        updated_by_user_id
      )
      values ($1, $2, '1', 'Retained attempt lot', 100.00, 10.00, now() + interval '1 day', now() + interval '1 day', 'open', $3, $3)
      returning id
      `,
      [tenantId, auctionId, managerUserId],
    );
    const lotId = lot.rows[0].id;
    const profile = await client.query(
      `
      insert into bidder_profiles (tenant_id, user_id, first_name, last_name, email, status)
      values ($1, $2, 'Rejected', 'Bidder', $3, 'active')
      returning id
      `,
      [tenantId, bidderUserId, `${keyPrefix}@example.test`],
    );
    const bidderProfileId = profile.rows[0].id;
    const registration = await client.query(
      `
      insert into auction_registrations (
        tenant_id,
        auction_id,
        bidder_profile_id,
        user_id,
        registration_status,
        proof_status,
        deposit_status,
        max_winning_lot_limit,
        readiness_status
      )
      values ($1, $2, $3, $4, 'approved', 'verified', 'verified', 3, 'ready')
      returning id
      `,
      [tenantId, auctionId, bidderProfileId, bidderUserId],
    );
    const auctionRegistrationId = registration.rows[0].id;
    const attempt = await client.query(
      `
      insert into bid_attempts (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
        bidder_user_id,
        attempted_amount,
        currency,
        status,
        rejection_reason,
        idempotency_key,
        request_metadata,
        request_id
      )
      values (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        90.00,
        'CAD',
        'rejected',
        'BID_TOO_LOW',
        $7,
        '{"raw-payment-evidence":"do-not-return","payment_reference":"secret","s3_object_key":"private/proof-key"}'::jsonb,
        $8
      )
      returning id
      `,
      [
        tenantId,
        auctionId,
        lotId,
        bidderProfileId,
        auctionRegistrationId,
        bidderUserId,
        `${keyPrefix}-idempotency-key`,
        `${keyPrefix}-request`,
      ],
    );

    await client.query('commit');

    return {
      auctionId,
      auctionRegistrationId,
      bidAttemptId: attempt.rows[0].id,
      bidderProfileId,
      lotId,
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function setManagerRole(client, tenantId, managerUserId, role) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-bid-attempt-role-${role}`);
    await client.query(
      `
      update staff_memberships
      set role = $3,
          updated_at = now()
      where tenant_id = $1
        and user_id = $2
      `,
      [tenantId, managerUserId, role],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function startApi(extraEnv = {}) {
  const apiProcess = spawn(process.execPath, ['--experimental-strip-types', apiEntrypoint], {
    cwd: repoRoot,
    env: {
      ...process.env,
      API_DATABASE_URL: apiDatabaseUrl,
      APP_ENV: 'test',
      LOG_LEVEL: 'info',
      NODE_ENV: 'test',
      PORT: '0',
      STAFF_AUTH_TEST_BEARER_TOKEN: staffBidAttemptToken,
      ENABLE_TEST_AUTH_BYPASS: '1',
      STAFF_AUTH_TEST_COGNITO_SUB: 'api-staff-bid-attempt-manager-sub',
      STAFF_AUTH_TEST_EMAIL: 'api-staff-bid-attempt-manager@example.test',
      STAFF_COGNITO_APP_CLIENT_ID: staffBidAttemptAppClientId,
      STAFF_COGNITO_ISSUER:
        'https://cognito-idp.ca-central-1.amazonaws.com/api-staff-bid-attempt-pool',
      STAFF_COGNITO_USER_POOL_ID: staffBidAttemptUserPoolId,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderrLines = [];

  apiProcess.stderr.on('data', (chunk) => stderrLines.push(chunk.toString('utf8')));

  const listening = await readJsonLine(
    apiProcess.stdout,
    apiProcess,
    stderrLines,
    (line) => line.action === 'api.listen',
  );

  return { apiProcess, port: listening.port, stderrLines };
}

test('staff bid-attempt API exposes only retained tenant attempts to authorized staff', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffBidAttemptRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi();

    try {
      const list = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/bid-attempts?auctionId=${fixture.tenantA.auctionId}&lotId=${fixture.tenantA.lotId}&bidderProfileId=${fixture.tenantA.bidderProfileId}&rejectionReason=BID_TOO_LOW`,
        'api-staff-bid-attempt-list',
        { authorization: `Bearer ${staffBidAttemptToken}` },
      );
      const detail = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/bid-attempts/${fixture.tenantA.bidAttemptId}`,
        'api-staff-bid-attempt-detail',
        { authorization: `Bearer ${staffBidAttemptToken}` },
      );
      const crossTenantDetail = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/bid-attempts/${fixture.tenantB.bidAttemptId}`,
        'api-staff-bid-attempt-cross-detail',
        { authorization: `Bearer ${staffBidAttemptToken}` },
      );
      const crossTenantSelected = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantBId}/bid-attempts`,
        'api-staff-bid-attempt-cross-selected',
        { authorization: `Bearer ${staffBidAttemptToken}` },
      );
      const bidderDenied = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/bid-attempts`,
        'api-staff-bid-attempt-bidder-denied',
        { authorization: 'Bearer api-bidder-token' },
      );

      await setManagerRole(client, fixture.tenantAId, fixture.managerUserId, 'finance_staff');
      const financeDenied = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/bid-attempts`,
        'api-staff-bid-attempt-finance-denied',
        { authorization: `Bearer ${staffBidAttemptToken}` },
      );
      await client.query('begin');
      try {
        await setTenantContext(client, fixture.tenantAId, 'api-staff-bid-attempt-remove-access');
        await client.query(
          "update staff_memberships set role = 'auction_manager', status = 'removed' where tenant_id = $1 and user_id = $2",
          [fixture.tenantAId, fixture.managerUserId],
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
      const revokedDenied = await requestJson(
        api.port, 'GET', `/staff/tenants/${fixture.tenantAId}/bid-attempts`,
        'api-staff-bid-attempt-revoked', { authorization: `Bearer ${staffBidAttemptToken}` },
      );
      await client.query("update users set status = 'suspended' where id = $1", [fixture.managerUserId]);
      const suspendedDenied = await requestJson(
        api.port, 'GET', `/staff/tenants/${fixture.tenantAId}/bid-attempts`,
        'api-staff-bid-attempt-suspended', { authorization: `Bearer ${staffBidAttemptToken}` },
      );

      assert.equal(list.statusCode, 200);
      assert.equal(list.body.bidAttempts.length, 1);
      assert.deepEqual(list.body.bidAttempts[0], {
        attemptedAmount: '90.00',
        auctionId: fixture.tenantA.auctionId,
        auctionRegistrationId: fixture.tenantA.auctionRegistrationId,
        bidAttemptId: fixture.tenantA.bidAttemptId,
        bidderProfileId: fixture.tenantA.bidderProfileId,
        currency: 'CAD',
        idempotencyKey: 'api-staff-bid-attempt-a-idempotency-key',
        lotId: fixture.tenantA.lotId,
        rejectionReason: 'BID_TOO_LOW',
        status: 'rejected',
        submittedAt: list.body.bidAttempts[0].submittedAt,
        tenantId: fixture.tenantAId,
      });
      assert.equal(detail.statusCode, 200);
      assert.deepEqual(detail.body.bidAttempt, list.body.bidAttempts[0]);
      assert.equal(crossTenantDetail.statusCode, 404);
      assert.deepEqual(crossTenantDetail.body, {
        error: 'bid_attempt_not_found',
        request_id: 'api-staff-bid-attempt-cross-detail',
      });
      assert.equal(crossTenantSelected.statusCode, 403);
      assert.equal(crossTenantSelected.body.error, 'staff_tenant_membership_not_found');
      assert.equal(bidderDenied.statusCode, 401);
      assert.equal(financeDenied.statusCode, 403);
      assert.deepEqual(financeDenied.body, {
        error: 'staff_bid_attempt_forbidden',
        request_id: 'api-staff-bid-attempt-finance-denied',
      });
      assert.equal(revokedDenied.statusCode, 403);
      assert.equal(revokedDenied.body.error, 'staff_tenant_membership_inactive');
      assert.equal(suspendedDenied.statusCode, 403);
      assert.equal(suspendedDenied.body.error, 'staff_user_suspended');
      assertNoForbiddenTerms([list.body, detail.body, crossTenantDetail.body, financeDenied.body, revokedDenied.body, suspendedDenied.body]);
    } finally {
      api.apiProcess.kill();
      await cleanupStaffBidAttemptRows(client);
    }
  });
});
