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
const staffProofUserPoolId = 'api-staff-proof-review-pool';
const staffProofAppClientId = 'api-staff-proof-review-client';
const staffProofToken = 'api-staff-proof-review-token';
const staffProofEmails = [
  'api-staff-proof-active@example.test',
  'api-staff-proof-disabled@example.test',
  'api-staff-proof-support@example.test',
  'api-staff-proof-none@example.test',
  'api-staff-proof-bidder-a@example.test',
  'api-staff-proof-bidder-b@example.test',
];
const staffProofAuctionTitles = [
  'API Staff Proof Review Tenant A',
  'API Staff Proof Review Tenant B',
];
const forbiddenSafeTerms = [
  staffProofToken,
  'Authorization',
  'Bearer',
  'api-staff-proof-active-sub',
  'raw-proof-text',
  'deposit-secret',
  's3_object_key',
  's3ObjectKey',
  'postgres://',
  'local_password',
  'local_migrator_password',
];

function assertNoForbiddenTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenSafeTerms) {
    assert.equal(serialized.includes(term), false, `staff proof output leaked ${term}`);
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
  return new Promise((resolve, reject) => {
    const requestBody = body === undefined ? null : JSON.stringify(body);
    const request = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: requestPath,
        method,
        headers: {
          'x-request-id': requestId,
          ...(requestBody ? { 'content-type': 'application/json' } : {}),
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
    if (requestBody) {
      request.write(requestBody);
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff proof review API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffProofRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffProofEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-proof-cleanup-${slug}`);
      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and request_id like 'api-staff-proof-%'
        `,
        [tenantId],
      );

      const auctionResult = await client.query(
        `
        select id
        from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, staffProofAuctionTitles],
      );
      const auctionIds = auctionResult.rows.map((row) => row.id);

      const proofResult = await client.query(
        `
        select id
        from proof_uploads
        where tenant_id = $1
          and (
            uploaded_by_user_id = any($2::uuid[])
            or auction_id = any($3::uuid[])
            or s3_object_key like '%/api-staff-proof-%/%'
          )
        `,
        [tenantId, userIds, auctionIds],
      );
      const proofIds = proofResult.rows.map((row) => row.id);

      if (proofIds.length > 0) {
        await client.query(
          `
          delete from deposit_reviews
          where tenant_id = $1
            and proof_upload_id = any($2::uuid[])
          `,
          [tenantId, proofIds],
        );
        await client.query(
          `
          delete from proof_uploads
          where tenant_id = $1
            and id = any($2::uuid[])
          `,
          [tenantId, proofIds],
        );
      }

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
    [staffProofEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [staffProofEmails]);
}

async function seedStaffProofRows(client) {
  const tenants = await tenantMap(client);
  const activeStaffId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-proof-active-sub',
    email: 'api-staff-proof-active@example.test',
  });
  const disabledStaffId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-proof-disabled-sub',
    email: 'api-staff-proof-disabled@example.test',
  });
  const supportStaffId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-proof-support-sub',
    email: 'api-staff-proof-support@example.test',
  });

  await insertStaffUser(client, {
    cognitoSub: 'api-staff-proof-none-sub',
    email: 'api-staff-proof-none@example.test',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), activeStaffId, {
    role: 'finance_staff',
    status: 'active',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), disabledStaffId, {
    role: 'finance_staff',
    status: 'disabled',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), supportStaffId, {
    role: 'support_operator',
    status: 'active',
  });

  const bidderAUserId = await insertUser(client, 'api-staff-proof-bidder-a@example.test');
  const bidderBUserId = await insertUser(client, 'api-staff-proof-bidder-b@example.test');
  const auctionAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-staff-proof-auction-a',
    title: 'API Staff Proof Review Tenant A',
  });
  const auctionBId = await insertAuction(client, tenants.get('tenant-b'), {
    requestId: 'api-staff-proof-auction-b',
    title: 'API Staff Proof Review Tenant B',
  });
  const profileAId = await insertBidderProfile(client, tenants.get('tenant-a'), bidderAUserId, {
    email: 'api-staff-proof-bidder-a@example.test',
    firstName: 'Proof',
    lastName: 'BidderA',
  });
  const profileBId = await insertBidderProfile(client, tenants.get('tenant-b'), bidderBUserId, {
    email: 'api-staff-proof-bidder-b@example.test',
    firstName: 'Proof',
    lastName: 'BidderB',
  });
  const registrationAId = await insertRegistration(client, tenants.get('tenant-a'), {
    auctionId: auctionAId,
    bidderProfileId: profileAId,
    userId: bidderAUserId,
  });
  const registrationBId = await insertRegistration(client, tenants.get('tenant-b'), {
    auctionId: auctionBId,
    bidderProfileId: profileBId,
    userId: bidderBUserId,
  });
  const proofAId = await insertProofUpload(client, tenants.get('tenant-a'), {
    auctionId: auctionAId,
    bidderProfileId: profileAId,
    objectKey: `tenants/${tenants.get('tenant-a')}/auctions/${auctionAId}/registrations/${registrationAId}/proofs/api-staff-proof-a/wire.pdf`,
    registrationId: registrationAId,
    userId: bidderAUserId,
  });
  const proofBId = await insertProofUpload(client, tenants.get('tenant-b'), {
    auctionId: auctionBId,
    bidderProfileId: profileBId,
    objectKey: `tenants/${tenants.get('tenant-b')}/auctions/${auctionBId}/registrations/${registrationBId}/proofs/api-staff-proof-b/wire.pdf`,
    registrationId: registrationBId,
    userId: bidderBUserId,
  });

  return {
    auctionAId,
    auctionBId,
    bidderAUserId,
    profileAId,
    proofAId,
    proofBId,
    registrationAId,
    tenants,
  };
}

async function insertUser(client, email) {
  const result = await client.query(
    `
    insert into users (email, status)
    values ($1, 'active')
    returning id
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
    values ($1, 'cognito', $2, $3, 'staff', $4)
    `,
    [userId, staffProofUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return userId;
}

async function insertStaffMembership(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-proof-membership-${userId}`);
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
    await setTenantContext(client, tenantId, fixture.requestId);
    const result = await client.query(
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
        published_at
      )
      values ($1, $2, $3, 'America/Edmonton', 'CAD', $4, $5, 'published', $6)
      returning id::text
      `,
      [
        tenantId,
        fixture.title,
        `${fixture.title} description`,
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

async function insertBidderProfile(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-proof-profile-${userId}`, userId);
    const result = await client.query(
      `
      insert into bidder_profiles (
        tenant_id,
        user_id,
        first_name,
        last_name,
        email,
        phone,
        country
      )
      values ($1, $2, $3, $4, $5, '+1 555 0160', 'CA')
      returning id::text
      `,
      [tenantId, userId, fixture.firstName, fixture.lastName, fixture.email],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertRegistration(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-proof-registration-${fixture.userId}`);
    const result = await client.query(
      `
      insert into auction_registrations (
        tenant_id,
        auction_id,
        bidder_profile_id,
        user_id,
        registration_status,
        proof_status,
        deposit_status
      )
      values ($1, $2, $3, $4, 'awaiting_deposit', 'pending_review', 'pending_review')
      returning id::text
      `,
      [tenantId, fixture.auctionId, fixture.bidderProfileId, fixture.userId],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertProofUpload(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(
      client,
      tenantId,
      `api-staff-proof-upload-${fixture.userId}`,
      fixture.userId,
    );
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
      values ($1, $2, $3, $4, 'api-staff-proof-private-bucket', $5, 'wire.pdf', 'application/pdf', 12345, $6, 'pending_review', $7)
      returning id::text
      `,
      [
        tenantId,
        fixture.auctionId,
        fixture.registrationId,
        fixture.bidderProfileId,
        fixture.objectKey,
        'b'.repeat(64),
        fixture.userId,
      ],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function staffProofApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    PROOF_DOCUMENT_BUCKET_NAME: 'api-staff-proof-private-bucket',
    STAFF_COGNITO_APP_CLIENT_ID: staffProofAppClientId,
    STAFF_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${staffProofUserPoolId}`,
    STAFF_COGNITO_USER_POOL_ID: staffProofUserPoolId,
    STAFF_AUTH_TEST_BEARER_TOKEN: staffProofToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: cognitoSub,
    STAFF_AUTH_TEST_EMAIL: 'staff-proof-token-email@example.test',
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

test('staff proof review API lists, reads, views, and audits tenant proof metadata safely', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffProofRows(client);
    const fixtures = await seedStaffProofRows(client);
    const api = await startApi(staffProofApiEnv('api-staff-proof-active-sub'));

    try {
      const listLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `GET /staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads` &&
          line.request_id === 'api-staff-proof-list',
      );
      const listResponse = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads`,
        'api-staff-proof-list',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );

      assert.equal(listResponse.statusCode, 200);
      assert.equal(listResponse.headers['cache-control'], 'no-store');
      assert.equal(listResponse.body.proofUploads.length, 1);
      assert.equal(listResponse.body.proofUploads[0].proofUploadId, fixtures.proofAId);
      assert.equal(listResponse.body.proofUploads[0].tenantId, fixtures.tenants.get('tenant-a'));
      assert.equal(listResponse.body.proofUploads[0].auctionId, fixtures.auctionAId);
      assert.equal(
        listResponse.body.proofUploads[0].auctionRegistrationId,
        fixtures.registrationAId,
      );
      assert.equal(listResponse.body.proofUploads[0].bidderProfileId, fixtures.profileAId);
      assert.equal(
        listResponse.body.proofUploads[0].bidderEmail,
        'api-staff-proof-bidder-a@example.test',
      );
      assert.equal(listResponse.body.proofUploads[0].status, 'pending_review');
      assert.equal(listResponse.body.proofUploads[0].proofStatus, 'pending_review');
      assert.equal(listResponse.body.proofUploads[0].depositStatus, 'pending_review');
      assert.equal(JSON.stringify(listResponse.body).includes(fixtures.proofBId), false);
      assert.equal(JSON.stringify(listResponse.body).includes('api-staff-proof-a/wire.pdf'), false);
      assertNoForbiddenTerms(listResponse.body);
      assertNoForbiddenTerms(await listLogPromise);

      const detailResponse = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}`,
        'api-staff-proof-detail',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );

      assert.equal(detailResponse.statusCode, 200);
      assert.deepEqual(detailResponse.body.proofUpload, listResponse.body.proofUploads[0]);
      assertNoForbiddenTerms(detailResponse.body);

      const viewLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action ===
            `POST /staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}/view-url` &&
          line.request_id === 'api-staff-proof-view',
      );
      const viewResponse = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}/view-url`,
        'api-staff-proof-view',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );

      assert.equal(viewResponse.statusCode, 200);
      assert.equal(viewResponse.body.proofView.method, 'GET');
      assert.equal(viewResponse.body.proofView.expiresInSeconds, 300);
      assert.match(
        viewResponse.body.proofView.viewUrl,
        /^https:\/\/local-proof-view\.auction-pro\.test\//,
      );
      assert.equal(viewResponse.body.proofView.viewUrl.includes(fixtures.registrationAId), true);
      assert.deepEqual(viewResponse.body.proofView.proofUpload, listResponse.body.proofUploads[0]);
      assertNoForbiddenTerms(await viewLogPromise);

      await client.query('begin');

      try {
        await setTenantContext(
          client,
          fixtures.tenants.get('tenant-a'),
          'api-staff-proof-audit-read',
        );
        const auditRows = await client.query(
          `
          select action, actor_type, actor_user_id::text as actor_user_id, after_state
          from audit_events
          where tenant_id = $1
            and request_id = 'api-staff-proof-view'
          `,
          [fixtures.tenants.get('tenant-a')],
        );

        assert.equal(auditRows.rowCount, 1);
        assert.equal(auditRows.rows[0].action, 'proof.viewed');
        assert.equal(auditRows.rows[0].actor_type, 'staff_user');
        assert.equal(auditRows.rows[0].after_state.proof_upload_id, fixtures.proofAId);
        assert.equal(
          auditRows.rows[0].after_state.auction_registration_id,
          fixtures.registrationAId,
        );
        assertNoForbiddenTerms(auditRows.rows);

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupStaffProofRows(client);
    }
  });
});

test('staff deposit review API verifies, rejects, requests resubmission, and keeps history safely', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffProofRows(client);
    const fixtures = await seedStaffProofRows(client);
    const api = await startApi(staffProofApiEnv('api-staff-proof-active-sub'));

    try {
      const rejectedProofId = await insertProofUpload(client, fixtures.tenants.get('tenant-a'), {
        auctionId: fixtures.auctionAId,
        bidderProfileId: fixtures.profileAId,
        objectKey: `tenants/${fixtures.tenants.get('tenant-a')}/auctions/${fixtures.auctionAId}/registrations/${fixtures.registrationAId}/proofs/api-staff-proof-reject/wire.pdf`,
        registrationId: fixtures.registrationAId,
        userId: fixtures.bidderAUserId,
      });
      const resubmissionProofId = await insertProofUpload(
        client,
        fixtures.tenants.get('tenant-a'),
        {
          auctionId: fixtures.auctionAId,
          bidderProfileId: fixtures.profileAId,
          objectKey: `tenants/${fixtures.tenants.get('tenant-a')}/auctions/${fixtures.auctionAId}/registrations/${fixtures.registrationAId}/proofs/api-staff-proof-resubmit/wire.pdf`,
          registrationId: fixtures.registrationAId,
          userId: fixtures.bidderAUserId,
        },
      );

      const verifyLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action ===
            `POST /staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}/deposit-review` &&
          line.request_id === 'api-staff-proof-verify',
      );
      const numericAmountResponse = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}/deposit-review`,
        'api-staff-proof-numeric-amount',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
        {
          decision: 'verified',
          verified_amount: 2500,
          verified_currency: 'CAD',
        },
      );
      const verifyResponse = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}/deposit-review`,
        'api-staff-proof-verify',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
        {
          decision: 'verified',
          verified_amount: '2500.00',
          verified_currency: 'CAD',
          payment_reference: 'wire-confirmed',
          payment_date: '2026-07-08',
          review_notes: 'matches bank feed',
        },
      );

      assert.equal(numericAmountResponse.statusCode, 400);
      assert.deepEqual(numericAmountResponse.body, {
        error: 'invalid_deposit_review_input',
        request_id: 'api-staff-proof-numeric-amount',
      });
      assert.equal(verifyResponse.statusCode, 200);
      assert.equal(verifyResponse.body.review.depositReview.decision, 'verified');
      assert.equal(verifyResponse.body.review.depositReview.verifiedAmount, '2500.00');
      assert.equal(verifyResponse.body.review.depositReview.verifiedCurrency, 'CAD');
      assert.equal(verifyResponse.body.review.depositReview.paymentDate, '2026-07-08');
      assert.equal(verifyResponse.body.review.proofUpload.status, 'verified');
      assert.equal(verifyResponse.body.review.registration.proofStatus, 'verified');
      assert.equal(verifyResponse.body.review.registration.depositStatus, 'verified');
      assert.equal(verifyResponse.body.review.registration.verifiedDepositAmount, '2500.00');
      assert.equal(verifyResponse.body.review.registration.verifiedDepositCurrency, 'CAD');
      assertNoForbiddenTerms(verifyResponse.body);
      assertNoForbiddenTerms(await verifyLogPromise);

      const rejectResponse = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${rejectedProofId}/deposit-review`,
        'api-staff-proof-reject',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
        {
          decision: 'rejected',
          reason: 'amount does not match required deposit',
        },
      );

      assert.equal(rejectResponse.statusCode, 200);
      assert.equal(rejectResponse.body.review.depositReview.decision, 'rejected');
      assert.equal(rejectResponse.body.review.depositReview.verifiedAmount, null);
      assert.equal(rejectResponse.body.review.depositReview.verifiedCurrency, null);
      assert.equal(rejectResponse.body.review.proofUpload.status, 'rejected');
      assert.equal(rejectResponse.body.review.registration.proofStatus, 'rejected');
      assert.equal(rejectResponse.body.review.registration.depositStatus, 'rejected');
      assert.equal(rejectResponse.body.review.registration.verifiedDepositAmount, null);
      assert.equal(rejectResponse.body.review.registration.verifiedDepositCurrency, null);
      assertNoForbiddenTerms(rejectResponse.body);

      const resubmissionResponse = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${resubmissionProofId}/deposit-review`,
        'api-staff-proof-resubmission',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
        {
          decision: 'resubmission_requested',
          reason: 'proof image is unreadable',
        },
      );

      assert.equal(resubmissionResponse.statusCode, 200);
      assert.equal(
        resubmissionResponse.body.review.depositReview.decision,
        'resubmission_requested',
      );
      assert.equal(resubmissionResponse.body.review.depositReview.verifiedAmount, null);
      assert.equal(resubmissionResponse.body.review.proofUpload.status, 'resubmission_requested');
      assert.equal(
        resubmissionResponse.body.review.registration.proofStatus,
        'resubmission_requested',
      );
      assert.equal(
        resubmissionResponse.body.review.registration.depositStatus,
        'resubmission_requested',
      );
      assertNoForbiddenTerms(resubmissionResponse.body);

      const invalidReject = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${resubmissionProofId}/deposit-review`,
        'api-staff-proof-invalid',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
        {
          decision: 'rejected',
        },
      );

      assert.equal(invalidReject.statusCode, 400);
      assert.deepEqual(invalidReject.body, {
        error: 'invalid_deposit_review_input',
        request_id: 'api-staff-proof-invalid',
      });
      assertNoForbiddenTerms(invalidReject.body);

      await client.query('begin');

      try {
        await setTenantContext(
          client,
          fixtures.tenants.get('tenant-a'),
          'api-staff-proof-review-read',
        );
        const reviewRows = await client.query(
          `
          select decision, verified_amount::text as verified_amount, verified_currency, review_notes
          from deposit_reviews
          where tenant_id = $1
            and auction_registration_id = $2
          order by reviewed_at, id
          `,
          [fixtures.tenants.get('tenant-a'), fixtures.registrationAId],
        );
        const registrationRows = await client.query(
          `
          select
            proof_status,
            deposit_status,
            verified_deposit_amount::text as verified_deposit_amount,
            verified_deposit_currency,
            readiness_status,
            registration_status
          from auction_registrations
          where tenant_id = $1
            and id = $2
          `,
          [fixtures.tenants.get('tenant-a'), fixtures.registrationAId],
        );
        const auditRows = await client.query(
          `
          select action
          from audit_events
          where tenant_id = $1
            and request_id in (
              'api-staff-proof-verify',
              'api-staff-proof-reject',
              'api-staff-proof-resubmission'
            )
          order by created_at, action
          `,
          [fixtures.tenants.get('tenant-a')],
        );

        assert.deepEqual(
          reviewRows.rows.map((row) => row.decision),
          ['verified', 'rejected', 'resubmission_requested'],
        );
        assert.deepEqual(reviewRows.rows[0], {
          decision: 'verified',
          review_notes: 'matches bank feed',
          verified_amount: '2500.00',
          verified_currency: 'CAD',
        });
        assert.deepEqual(registrationRows.rows, [
          {
            deposit_status: 'resubmission_requested',
            proof_status: 'resubmission_requested',
            readiness_status: 'awaiting_review',
            registration_status: 'awaiting_deposit',
            verified_deposit_amount: null,
            verified_deposit_currency: null,
          },
        ]);
        assert.deepEqual(
          auditRows.rows.map((row) => row.action),
          ['deposit.verified', 'proof.reviewed', 'proof.reviewed', 'proof.reviewed'],
        );
        assertNoForbiddenTerms(reviewRows.rows);
        assertNoForbiddenTerms(registrationRows.rows);
        assertNoForbiddenTerms(auditRows.rows);

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupStaffProofRows(client);
    }
  });
});

test('staff proof review API denies cross-tenant, missing membership, inactive membership, and unsupported role access', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffProofRows(client);
    const fixtures = await seedStaffProofRows(client);
    const activeApi = await startApi(staffProofApiEnv('api-staff-proof-active-sub'));
    const disabledApi = await startApi(staffProofApiEnv('api-staff-proof-disabled-sub'));
    const supportApi = await startApi(staffProofApiEnv('api-staff-proof-support-sub'));
    const noneApi = await startApi(staffProofApiEnv('api-staff-proof-none-sub'));

    try {
      const crossTenantList = await requestJson(
        activeApi.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-b')}/proof-uploads`,
        'api-staff-proof-cross-tenant-list',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );
      const crossTenantDetail = await requestJson(
        activeApi.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofBId}`,
        'api-staff-proof-cross-tenant-detail',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );
      const crossTenantReview = await requestJson(
        activeApi.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofBId}/deposit-review`,
        'api-staff-proof-cross-tenant-review',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
        {
          decision: 'verified',
          verified_amount: '100.00',
          verified_currency: 'CAD',
        },
      );
      const disabledMembership = await requestJson(
        disabledApi.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads`,
        'api-staff-proof-disabled',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );
      const missingMembership = await requestJson(
        noneApi.port,
        'GET',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads`,
        'api-staff-proof-none',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );
      const unsupportedRole = await requestJson(
        supportApi.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}/view-url`,
        'api-staff-proof-support-role',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
      );
      const unsupportedRoleReview = await requestJson(
        supportApi.port,
        'POST',
        `/staff/tenants/${fixtures.tenants.get('tenant-a')}/proof-uploads/${fixtures.proofAId}/deposit-review`,
        'api-staff-proof-support-role-review',
        {
          authorization: `Bearer ${staffProofToken}`,
        },
        {
          decision: 'rejected',
          reason: 'support role cannot review deposits',
        },
      );

      assert.equal(crossTenantList.statusCode, 403);
      assert.deepEqual(crossTenantList.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-proof-cross-tenant-list',
      });
      assert.equal(crossTenantDetail.statusCode, 404);
      assert.deepEqual(crossTenantDetail.body, {
        error: 'proof_upload_not_found',
        request_id: 'api-staff-proof-cross-tenant-detail',
      });
      assert.equal(crossTenantReview.statusCode, 404);
      assert.deepEqual(crossTenantReview.body, {
        error: 'proof_upload_not_found',
        request_id: 'api-staff-proof-cross-tenant-review',
      });
      assert.equal(disabledMembership.statusCode, 403);
      assert.deepEqual(disabledMembership.body, {
        error: 'staff_tenant_membership_inactive',
        request_id: 'api-staff-proof-disabled',
      });
      assert.equal(missingMembership.statusCode, 403);
      assert.deepEqual(missingMembership.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-proof-none',
      });
      assert.equal(unsupportedRole.statusCode, 403);
      assert.deepEqual(unsupportedRole.body, {
        error: 'staff_proof_review_forbidden',
        request_id: 'api-staff-proof-support-role',
      });
      assert.equal(unsupportedRoleReview.statusCode, 403);
      assert.deepEqual(unsupportedRoleReview.body, {
        error: 'staff_proof_review_forbidden',
        request_id: 'api-staff-proof-support-role-review',
      });
      assertNoForbiddenTerms(crossTenantList.body);
      assertNoForbiddenTerms(crossTenantDetail.body);
      assertNoForbiddenTerms(crossTenantReview.body);
      assertNoForbiddenTerms(disabledMembership.body);
      assertNoForbiddenTerms(missingMembership.body);
      assertNoForbiddenTerms(unsupportedRole.body);
      assertNoForbiddenTerms(unsupportedRoleReview.body);
    } finally {
      activeApi.apiProcess.kill();
      disabledApi.apiProcess.kill();
      supportApi.apiProcess.kill();
      noneApi.apiProcess.kill();
      await cleanupStaffProofRows(client);
    }
  });
});
