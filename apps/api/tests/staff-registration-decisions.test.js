import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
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
const staffDecisionUserPoolId = 'api-staff-decisions-pool';
const staffDecisionAppClientId = 'api-staff-decisions-client';
const staffDecisionToken = 'api-staff-decisions-token';
const staffDecisionEmails = [
  'api-staff-decisions-manager@example.test',
  'api-staff-decisions-support@example.test',
  'api-staff-decisions-bidder-a@example.test',
  'api-staff-decisions-bidder-b@example.test',
];
const staffDecisionAuctionTitles = ['API Staff Decisions Tenant A', 'API Staff Decisions Tenant B'];
const forbiddenSafeTerms = [
  staffDecisionToken,
  'Authorization',
  'Bearer',
  'api-staff-decisions-manager-sub',
  'api-staff-decisions-support-sub',
  'postgres://',
  'local_password',
  'local_migrator_password',
  'staff_notes',
  'payment_reference',
];

function assertNoForbiddenTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenSafeTerms) {
    assert.equal(serialized.includes(term), false, `staff decision output leaked ${term}`);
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

function requestJson(port, method, requestPath, requestId, headers = {}, body = undefined) {
  const bodyText = body === undefined ? undefined : JSON.stringify(body);

  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: requestPath,
        method,
        headers: {
          'x-request-id': requestId,
          ...(bodyText
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(bodyText),
              }
            : {}),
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

    if (bodyText) {
      request.write(bodyText);
    }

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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff decision API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffDecisionRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffDecisionEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-decisions-cleanup-${slug}`);
      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and request_id like 'api-staff-decisions-%'
        `,
        [tenantId],
      );
      await client.query(
        `
        delete from auction_registrations
        where tenant_id = $1
          and user_id = any($2::uuid[])
        `,
        [tenantId, userIds],
      );
      await client.query(
        `
        delete from bidder_profiles
        where tenant_id = $1
          and user_id = any($2::uuid[])
        `,
        [tenantId, userIds],
      );
      await client.query(
        `
        delete from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, staffDecisionAuctionTitles],
      );
      await client.query(
        'delete from staff_memberships where tenant_id = $1 and user_id = any($2::uuid[])',
        [tenantId, userIds],
      );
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
    [staffDecisionEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [staffDecisionEmails]);
}

async function seedStaffDecisionRows(client) {
  const tenants = await tenantMap(client);
  const managerUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-decisions-manager-sub',
    email: 'api-staff-decisions-manager@example.test',
  });
  const supportUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-decisions-support-sub',
    email: 'api-staff-decisions-support@example.test',
  });

  await insertStaffMembership(client, tenants.get('tenant-a'), managerUserId, 'auction_manager');
  await insertStaffMembership(client, tenants.get('tenant-a'), supportUserId, 'support_operator');

  const tenantA = await insertAuctionAndRegistration(client, tenants.get('tenant-a'), {
    bidderEmail: 'api-staff-decisions-bidder-a@example.test',
    title: 'API Staff Decisions Tenant A',
  });
  const tenantB = await insertAuctionAndRegistration(client, tenants.get('tenant-b'), {
    bidderEmail: 'api-staff-decisions-bidder-b@example.test',
    title: 'API Staff Decisions Tenant B',
  });

  return {
    managerUserId,
    supportUserId,
    tenantA,
    tenantB,
    tenants,
  };
}

async function insertStaffUser(client, fixture) {
  const userResult = await client.query(
    `
    insert into users (email, status)
    values ($1, 'active')
    returning id
    `,
    [fixture.email],
  );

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
    values ($1, 'cognito', $2, $3, 'staff', $4)
    `,
    [userResult.rows[0].id, staffDecisionUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return userResult.rows[0].id;
}

async function insertStaffMembership(client, tenantId, userId, role) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-decisions-membership-${userId}`);
    await client.query(
      `
      insert into staff_memberships (tenant_id, user_id, role, status, invited_at, accepted_at)
      values ($1, $2, $3, 'active', now(), now())
      `,
      [tenantId, userId, role],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertAuctionAndRegistration(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-decisions-registration-${tenantId}`);
    const bidderUserResult = await client.query(
      `
      insert into users (email, status)
      values ($1, 'active')
      returning id
      `,
      [fixture.bidderEmail],
    );
    const bidderUserId = bidderUserResult.rows[0].id;
    const auctionResult = await client.query(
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
      [tenantId, fixture.title],
    );
    const profileResult = await client.query(
      `
      insert into bidder_profiles (
        tenant_id,
        user_id,
        first_name,
        last_name,
        email
      )
      values ($1, $2, 'Decision', 'Bidder', $3)
      returning id
      `,
      [tenantId, bidderUserId, fixture.bidderEmail],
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
        max_winning_lot_limit
      )
      values ($1, $2, $3, $4, 'pending', now(), 'not_required', 'not_required', 2)
      returning id
      `,
      [tenantId, auctionResult.rows[0].id, profileResult.rows[0].id, bidderUserId],
    );

    await client.query('commit');

    return {
      auctionId: auctionResult.rows[0].id,
      bidderProfileId: profileResult.rows[0].id,
      bidderUserId,
      registrationId: registrationResult.rows[0].id,
      tenantId,
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function staffDecisionApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    STAFF_COGNITO_APP_CLIENT_ID: staffDecisionAppClientId,
    STAFF_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${staffDecisionUserPoolId}`,
    STAFF_COGNITO_USER_POOL_ID: staffDecisionUserPoolId,
    STAFF_AUTH_TEST_BEARER_TOKEN: staffDecisionToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: cognitoSub,
    STAFF_AUTH_TEST_EMAIL: 'staff-decisions-token-email@example.test',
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

function decisionPath(fixture) {
  return `/staff/tenants/${fixture.tenantId}/auctions/${fixture.auctionId}/registrations/${fixture.registrationId}/decision`;
}

function limitPath(fixture) {
  return `/staff/tenants/${fixture.tenantId}/auctions/${fixture.auctionId}/registrations/${fixture.registrationId}/winning-lot-limit`;
}

test('staff registration decision API approves, rejects, blocks, unblocks, recalculates, and audits', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffDecisionRows(client);
    const fixture = await seedStaffDecisionRows(client);
    const api = await startApi(staffDecisionApiEnv('api-staff-decisions-manager-sub'));

    try {
      const approveResponse = await requestJson(
        api.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-approve',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'approve' },
      );

      assert.equal(approveResponse.statusCode, 200, JSON.stringify(approveResponse.body));
      assert.equal(approveResponse.body.decision.action, 'approve');
      assert.equal(approveResponse.body.decision.registration.registrationStatus, 'approved');
      assert.equal(approveResponse.body.decision.registration.readinessStatus, 'ready');
      assert.deepEqual(approveResponse.body.decision.registration.readinessBlockers, []);
      assert.equal(approveResponse.body.decision.registration.tenantId, fixture.tenantA.tenantId);
      assertNoForbiddenTerms(approveResponse.body);

      const blockResponse = await requestJson(
        api.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-block',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'block', reason: 'Manual review required' },
      );

      assert.equal(blockResponse.statusCode, 200);
      assert.equal(blockResponse.body.decision.registration.registrationStatus, 'blocked');
      assert.equal(blockResponse.body.decision.registration.manualBlocked, true);
      assert.equal(
        blockResponse.body.decision.registration.manualBlockReason,
        'Manual review required',
      );
      assert.equal(blockResponse.body.decision.registration.readinessStatus, 'blocked');
      assert.deepEqual(blockResponse.body.decision.registration.readinessBlockers, [
        'manual_blocked',
      ]);
      assertNoForbiddenTerms(blockResponse.body);

      const unblockResponse = await requestJson(
        api.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-unblock',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'unblock', reason: 'Review complete' },
      );

      assert.equal(unblockResponse.statusCode, 200);
      assert.equal(
        unblockResponse.body.decision.registration.registrationStatus,
        'awaiting_review',
      );
      assert.equal(unblockResponse.body.decision.registration.manualBlocked, false);
      assert.equal(unblockResponse.body.decision.registration.manualBlockReason, null);
      assert.equal(unblockResponse.body.decision.registration.readinessStatus, 'awaiting_review');
      assert.deepEqual(unblockResponse.body.decision.registration.readinessBlockers, [
        'registration_awaiting_review',
      ]);
      assertNoForbiddenTerms(unblockResponse.body);

      const rejectResponse = await requestJson(
        api.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-reject',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'reject', reason: 'Registration did not pass review' },
      );

      assert.equal(rejectResponse.statusCode, 200);
      assert.equal(rejectResponse.body.decision.registration.registrationStatus, 'rejected');
      assert.equal(rejectResponse.body.decision.registration.readinessStatus, 'rejected');
      assert.deepEqual(rejectResponse.body.decision.registration.readinessBlockers, [
        'registration_rejected',
      ]);
      assertNoForbiddenTerms(rejectResponse.body);

      await client.query('begin');

      try {
        await setTenantContext(client, fixture.tenantA.tenantId, 'api-staff-decisions-audit-read');
        const auditRows = await client.query(
          `
          select action, reason, request_id, after_state
          from audit_events
          where tenant_id = $1
            and auction_registration_id = $2
            and request_id like 'api-staff-decisions-%'
          order by created_at, action
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );

        assert.equal(
          auditRows.rows.some((row) => row.action === 'registration.approve'),
          true,
        );
        assert.equal(
          auditRows.rows.some((row) => row.action === 'registration.block'),
          true,
        );
        assert.equal(
          auditRows.rows.some((row) => row.action === 'registration.unblock'),
          true,
        );
        assert.equal(
          auditRows.rows.some((row) => row.action === 'registration.reject'),
          true,
        );
        assert.equal(
          auditRows.rows.some((row) => row.action === 'registration.readiness_changed'),
          true,
        );
        assert.equal(
          auditRows.rows.some(
            (row) =>
              row.action === 'registration.reject' &&
              row.reason === 'Registration did not pass review',
          ),
          true,
        );
        assertNoForbiddenTerms(auditRows.rows);

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupStaffDecisionRows(client);
    }
  });
});

test('staff registration decision API denies unsafe inputs, cross-tenant access, and unauthorized roles', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffDecisionRows(client);
    const fixture = await seedStaffDecisionRows(client);
    const managerApi = await startApi(staffDecisionApiEnv('api-staff-decisions-manager-sub'));
    const supportApi = await startApi(staffDecisionApiEnv('api-staff-decisions-support-sub'));

    try {
      const rejectMissingReason = await requestJson(
        managerApi.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-reject-missing-reason',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'reject' },
      );
      const blockMissingReason = await requestJson(
        managerApi.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-block-missing-reason',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'block' },
      );
      const bodyTenantRejected = await requestJson(
        managerApi.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-body-tenant-rejected',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'approve', tenant_id: fixture.tenantB.tenantId },
      );
      const supportDenied = await requestJson(
        supportApi.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-support-denied',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'approve' },
      );
      const crossTenantDenied = await requestJson(
        managerApi.port,
        'POST',
        decisionPath(fixture.tenantB),
        'api-staff-decisions-cross-tenant-denied',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'approve' },
      );
      const wrongRegistrationTenant = await requestJson(
        managerApi.port,
        'POST',
        `/staff/tenants/${fixture.tenantA.tenantId}/auctions/${fixture.tenantB.auctionId}/registrations/${fixture.tenantB.registrationId}/decision`,
        'api-staff-decisions-wrong-registration-tenant',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'approve' },
      );

      assert.deepEqual(
        [
          rejectMissingReason.statusCode,
          blockMissingReason.statusCode,
          bodyTenantRejected.statusCode,
        ],
        [400, 400, 400],
      );
      assert.equal(rejectMissingReason.body.error, 'invalid_registration_decision_input');
      assert.equal(blockMissingReason.body.error, 'invalid_registration_decision_input');
      assert.equal(bodyTenantRejected.body.error, 'invalid_registration_decision_input');
      assert.equal(supportDenied.statusCode, 403);
      assert.equal(supportDenied.body.error, 'staff_registration_decision_forbidden');
      assert.equal(crossTenantDenied.statusCode, 403);
      assert.equal(crossTenantDenied.body.error, 'staff_tenant_membership_not_found');
      assert.equal(wrongRegistrationTenant.statusCode, 404);
      assert.equal(wrongRegistrationTenant.body.error, 'auction_registration_not_found');

      assertNoForbiddenTerms([
        rejectMissingReason.body,
        blockMissingReason.body,
        bodyTenantRejected.body,
        supportDenied.body,
        crossTenantDenied.body,
        wrongRegistrationTenant.body,
      ]);
    } finally {
      managerApi.apiProcess.kill();
      supportApi.apiProcess.kill();
      await cleanupStaffDecisionRows(client);
    }
  });
});

test('staff registration limit API sets zero, positive, unlimited, and recalculates readiness', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffDecisionRows(client);
    const fixture = await seedStaffDecisionRows(client);
    const managerApi = await startApi(staffDecisionApiEnv('api-staff-decisions-manager-sub'));
    const supportApi = await startApi(staffDecisionApiEnv('api-staff-decisions-support-sub'));

    try {
      const approveResponse = await requestJson(
        managerApi.port,
        'POST',
        decisionPath(fixture.tenantA),
        'api-staff-decisions-limit-approve',
        { authorization: `Bearer ${staffDecisionToken}` },
        { action: 'approve' },
      );

      assert.equal(approveResponse.statusCode, 200, JSON.stringify(approveResponse.body));
      assert.equal(approveResponse.body.decision.registration.readinessStatus, 'ready');

      const zeroResponse = await requestJson(
        managerApi.port,
        'POST',
        limitPath(fixture.tenantA),
        'api-staff-decisions-limit-zero',
        { authorization: `Bearer ${staffDecisionToken}` },
        { max_winning_lot_limit: 0, reason: 'No deposit-backed lots approved' },
      );

      assert.equal(zeroResponse.statusCode, 200, JSON.stringify(zeroResponse.body));
      assert.equal(zeroResponse.body.limit.registration.maxWinningLotLimit, 0);
      assert.equal(zeroResponse.body.limit.registration.isLimitUnlimited, false);
      assert.equal(zeroResponse.body.limit.registration.readinessStatus, 'awaiting_review');
      assert.deepEqual(zeroResponse.body.limit.registration.readinessBlockers, ['limit_zero']);
      assertNoForbiddenTerms(zeroResponse.body);

      const positiveResponse = await requestJson(
        managerApi.port,
        'POST',
        limitPath(fixture.tenantA),
        'api-staff-decisions-limit-positive',
        { authorization: `Bearer ${staffDecisionToken}` },
        { max_winning_lot_limit: 3, reason: 'Deposit supports three lots' },
      );

      assert.equal(positiveResponse.statusCode, 200, JSON.stringify(positiveResponse.body));
      assert.equal(positiveResponse.body.limit.registration.maxWinningLotLimit, 3);
      assert.equal(positiveResponse.body.limit.registration.isLimitUnlimited, false);
      assert.equal(positiveResponse.body.limit.registration.readinessStatus, 'ready');
      assert.deepEqual(positiveResponse.body.limit.registration.readinessBlockers, []);

      await client.query('begin');

      try {
        await setTenantContext(
          client,
          fixture.tenantA.tenantId,
          'api-staff-decisions-limit-count-seed',
        );
        await client.query(
          `
          update auction_registrations
          set
            current_leading_lot_count = 2,
            sold_lot_count = 0,
            total_winning_lot_count = 2
          where tenant_id = $1
            and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }

      const loweredResponse = await requestJson(
        managerApi.port,
        'POST',
        limitPath(fixture.tenantA),
        'api-staff-decisions-limit-lowered',
        { authorization: `Bearer ${staffDecisionToken}` },
        { max_winning_lot_limit: 2, reason: 'Lower to current exposure' },
      );

      assert.equal(loweredResponse.statusCode, 200, JSON.stringify(loweredResponse.body));
      assert.equal(loweredResponse.body.limit.registration.maxWinningLotLimit, 2);
      assert.equal(loweredResponse.body.limit.registration.currentLeadingLotCount, 2);
      assert.equal(loweredResponse.body.limit.registration.totalWinningLotCount, 2);
      assert.equal(loweredResponse.body.limit.registration.readinessStatus, 'limit_reached');
      assert.deepEqual(loweredResponse.body.limit.registration.readinessBlockers, [
        'limit_reached',
      ]);

      const raisedResponse = await requestJson(
        managerApi.port,
        'POST',
        limitPath(fixture.tenantA),
        'api-staff-decisions-limit-raised',
        { authorization: `Bearer ${staffDecisionToken}` },
        { max_winning_lot_limit: 5, reason: 'Increase after review' },
      );

      assert.equal(raisedResponse.statusCode, 200, JSON.stringify(raisedResponse.body));
      assert.equal(raisedResponse.body.limit.registration.maxWinningLotLimit, 5);
      assert.equal(raisedResponse.body.limit.registration.currentLeadingLotCount, 2);
      assert.equal(raisedResponse.body.limit.registration.totalWinningLotCount, 2);
      assert.equal(raisedResponse.body.limit.registration.readinessStatus, 'ready');
      assert.deepEqual(raisedResponse.body.limit.registration.readinessBlockers, []);

      const unlimitedResponse = await requestJson(
        managerApi.port,
        'POST',
        limitPath(fixture.tenantA),
        'api-staff-decisions-limit-unlimited',
        { authorization: `Bearer ${staffDecisionToken}` },
        { is_limit_unlimited: true, reason: 'Strategic buyer approved' },
      );

      assert.equal(unlimitedResponse.statusCode, 200, JSON.stringify(unlimitedResponse.body));
      assert.equal(unlimitedResponse.body.limit.registration.maxWinningLotLimit, null);
      assert.equal(unlimitedResponse.body.limit.registration.isLimitUnlimited, true);
      assert.equal(unlimitedResponse.body.limit.registration.totalWinningLotCount, 2);
      assert.equal(unlimitedResponse.body.limit.registration.readinessStatus, 'ready');
      assertNoForbiddenTerms(unlimitedResponse.body);

      const accidentalUnlimited = await requestJson(
        managerApi.port,
        'POST',
        limitPath(fixture.tenantA),
        'api-staff-decisions-limit-accidental-unlimited',
        { authorization: `Bearer ${staffDecisionToken}` },
        { max_winning_lot_limit: null },
      );
      const supportDenied = await requestJson(
        supportApi.port,
        'POST',
        limitPath(fixture.tenantA),
        'api-staff-decisions-limit-support-denied',
        { authorization: `Bearer ${staffDecisionToken}` },
        { max_winning_lot_limit: 1 },
      );
      const crossTenantDenied = await requestJson(
        managerApi.port,
        'POST',
        limitPath(fixture.tenantB),
        'api-staff-decisions-limit-cross-tenant',
        { authorization: `Bearer ${staffDecisionToken}` },
        { max_winning_lot_limit: 1 },
      );

      assert.equal(accidentalUnlimited.statusCode, 400);
      assert.equal(accidentalUnlimited.body.error, 'invalid_registration_limit_input');
      assert.equal(supportDenied.statusCode, 403);
      assert.equal(supportDenied.body.error, 'staff_registration_limit_forbidden');
      assert.equal(crossTenantDenied.statusCode, 403);
      assert.equal(crossTenantDenied.body.error, 'staff_tenant_membership_not_found');
      assertNoForbiddenTerms([
        accidentalUnlimited.body,
        supportDenied.body,
        crossTenantDenied.body,
      ]);

      await client.query('begin');

      try {
        await setTenantContext(
          client,
          fixture.tenantA.tenantId,
          'api-staff-decisions-limit-audit-read',
        );
        const auditRows = await client.query(
          `
          select action, reason, after_state
          from audit_events
          where tenant_id = $1
            and auction_registration_id = $2
            and request_id like 'api-staff-decisions-limit-%'
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );

        assert.equal(
          auditRows.rows.filter((row) => row.action === 'registration.limit_changed').length,
          5,
        );
        assert.equal(
          auditRows.rows.some((row) => row.action === 'registration.readiness_changed'),
          true,
        );
        assert.equal(
          auditRows.rows.some(
            (row) =>
              row.action === 'registration.limit_changed' &&
              row.reason === 'Strategic buyer approved' &&
              row.after_state.is_limit_unlimited === true,
          ),
          true,
        );
        assert.equal(
          auditRows.rows.some(
            (row) =>
              row.action === 'registration.limit_changed' &&
              row.reason === 'Lower to current exposure' &&
              row.after_state.max_winning_lot_limit === 2 &&
              row.after_state.total_winning_lot_count === 2 &&
              row.after_state.readiness_status === 'limit_reached',
          ),
          true,
        );
        const countRows = await client.query(
          `
          select current_leading_lot_count, sold_lot_count, total_winning_lot_count
          from auction_registrations
          where tenant_id = $1
            and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        assert.deepEqual(countRows.rows, [
          {
            current_leading_lot_count: 2,
            sold_lot_count: 0,
            total_winning_lot_count: 2,
          },
        ]);
        assertNoForbiddenTerms(auditRows.rows);

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      managerApi.apiProcess.kill();
      supportApi.apiProcess.kill();
      await cleanupStaffDecisionRows(client);
    }
  });
});
