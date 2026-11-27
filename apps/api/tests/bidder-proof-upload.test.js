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
const bidderProofUserPoolId = 'api-bidder-proof-upload-pool';
const bidderProofAppClientId = 'api-bidder-proof-upload-client';
const bidderProofToken = 'api-bidder-proof-upload-token';
const bidderProofEmails = [
  'api-bidder-proof-active@example.test',
  'api-bidder-proof-other@example.test',
];
const bidderProofAuctionTitles = [
  'API Bidder Proof Upload Tenant A',
  'API Bidder Proof Other Registration',
  'API Bidder Proof Tenant B',
];
const proofMetadata = {
  checksum_sha256: 'c'.repeat(64),
  file_size_bytes: 4321,
  mime_type: 'application/pdf',
  original_filename: 'wire-proof.pdf',
};
const forbiddenProofTerms = [
  bidderProofToken,
  'Authorization',
  'Bearer',
  'api-bidder-proof-active-sub',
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

  for (const term of forbiddenProofTerms) {
    assert.equal(serialized.includes(term), false, `bidder proof output leaked ${term}`);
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before bidder proof API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupBidderProofRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [bidderProofEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-bidder-proof-cleanup-${slug}`);
      const auctionResult = await client.query(
        `
        select id
        from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, bidderProofAuctionTitles],
      );
      const auctionIds = auctionResult.rows.map((row) => row.id);

      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and request_id like 'api-bidder-proof-%'
        `,
        [tenantId],
      );
      if (userIds.length > 0 || auctionIds.length > 0) {
        await client.query(
          `
          delete from proof_upload_intents
          where tenant_id = $1
            and auction_id = any($2::uuid[])
          `,
          [tenantId, auctionIds],
        );
        await client.query(
          `
          delete from proof_uploads
          where tenant_id = $1
            and (
              uploaded_by_user_id = any($2::uuid[])
              or auction_id = any($3::uuid[])
            )
          `,
          [tenantId, userIds, auctionIds],
        );
      }

      if (userIds.length > 0) {
        await client.query('delete from auction_registrations where user_id = any($1::uuid[])', [
          userIds,
        ]);
        await client.query('delete from bidder_profiles where user_id = any($1::uuid[])', [
          userIds,
        ]);
      }

      await client.query(
        `
        delete from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, bidderProofAuctionTitles],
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
    [bidderProofEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [bidderProofEmails]);
}

async function seedBidderProofRows(client) {
  const tenants = await tenantMap(client);
  const activeUserId = await insertUserAndIdentity(client, {
    cognitoSub: 'api-bidder-proof-active-sub',
    email: 'api-bidder-proof-active@example.test',
  });
  const otherUserId = await insertUserAndIdentity(client, {
    cognitoSub: 'api-bidder-proof-other-sub',
    email: 'api-bidder-proof-other@example.test',
  });
  const profileAId = await insertBidderProfile(client, tenants.get('tenant-a'), activeUserId, {
    email: 'api-bidder-proof-active@example.test',
    firstName: 'Active',
  });
  const otherProfileAId = await insertBidderProfile(client, tenants.get('tenant-a'), otherUserId, {
    email: 'api-bidder-proof-other@example.test',
    firstName: 'Other',
  });
  const profileBId = await insertBidderProfile(client, tenants.get('tenant-b'), activeUserId, {
    email: 'api-bidder-proof-active@example.test',
    firstName: 'ActiveB',
  });
  const auctionAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-bidder-proof-auction-a',
    title: 'API Bidder Proof Upload Tenant A',
  });
  const otherAuctionAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-bidder-proof-auction-other',
    title: 'API Bidder Proof Other Registration',
  });
  const auctionBId = await insertAuction(client, tenants.get('tenant-b'), {
    requestId: 'api-bidder-proof-auction-b',
    title: 'API Bidder Proof Tenant B',
  });
  const registrationAId = await insertRegistration(client, tenants.get('tenant-a'), {
    auctionId: auctionAId,
    bidderProfileId: profileAId,
    userId: activeUserId,
  });
  const otherRegistrationAId = await insertRegistration(client, tenants.get('tenant-a'), {
    auctionId: otherAuctionAId,
    bidderProfileId: otherProfileAId,
    userId: otherUserId,
  });
  const registrationBId = await insertRegistration(client, tenants.get('tenant-b'), {
    auctionId: auctionBId,
    bidderProfileId: profileBId,
    userId: activeUserId,
  });

  return {
    activeUserId,
    auctionAId,
    auctionBId,
    otherAuctionAId,
    otherRegistrationAId,
    profileAId,
    profileBId,
    registrationAId,
    registrationBId,
    tenants,
  };
}

async function insertUserAndIdentity(client, fixture) {
  const result = await client.query(
    `
    insert into users (email, status)
    values ($1, 'active')
    returning id::text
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
    values ($1, 'cognito', $2, $3, 'bidder', $4)
    `,
    [result.rows[0].id, bidderProofUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return result.rows[0].id;
}

async function insertBidderProfile(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-bidder-proof-profile-${userId}`, userId);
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
      values ($1, $2, $3, 'Proof', $4, '+1 555 0170', 'CA')
      returning id::text
      `,
      [tenantId, userId, fixture.firstName, fixture.email],
    );

    await client.query('commit');
    return result.rows[0].id;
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
        deposit_required,
        published_at
      )
      values ($1, $2, $3, 'America/Edmonton', 'CAD', $4, $5, 'published', true, $6)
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

async function insertRegistration(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-bidder-proof-registration-${fixture.userId}`);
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
      values ($1, $2, $3, $4, 'awaiting_deposit', 'requested', 'missing')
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

function bidderProofApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    BIDDER_COGNITO_APP_CLIENT_ID: bidderProofAppClientId,
    BIDDER_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${bidderProofUserPoolId}`,
    BIDDER_COGNITO_USER_POOL_ID: bidderProofUserPoolId,
    BIDDER_AUTH_TEST_BEARER_TOKEN: bidderProofToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    BIDDER_AUTH_TEST_COGNITO_SUB: cognitoSub,
    BIDDER_AUTH_TEST_EMAIL: 'bidder-proof-token-email@example.test',
    PROOF_DOCUMENT_BUCKET_NAME: 'api-bidder-proof-private-bucket',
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

test('bidder proof upload API creates URL and completion metadata only for own registration', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupBidderProofRows(client);
    const fixtures = await seedBidderProofRows(client);
    const api = await startApi(bidderProofApiEnv('api-bidder-proof-active-sub'));
    const otherApi = await startApi(bidderProofApiEnv('api-bidder-proof-other-sub'));

    try {
      const uploadLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `POST /auctions/${fixtures.auctionAId}/registration/proof-upload-url` &&
          line.request_id === 'api-bidder-proof-upload-url',
      );
      const uploadResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.auctionAId}/registration/proof-upload-url`,
        'api-bidder-proof-upload-url',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        proofMetadata,
      );

      assert.equal(uploadResponse.statusCode, 200);
      assert.equal(uploadResponse.headers['cache-control'], 'no-store');
      assert.equal(uploadResponse.body.requestId, 'api-bidder-proof-upload-url');
      assert.equal(uploadResponse.body.upload.method, 'PUT');
      assert.equal(uploadResponse.body.upload.expiresInSeconds, 900);
      assert.match(uploadResponse.body.upload.proofUploadReference, /^[0-9a-f-]{36}$/);
      assert.match(
        uploadResponse.body.upload.uploadUrl,
        /^https:\/\/local-proof-upload\.auction-pro\.test\//,
      );
      assert.equal(uploadResponse.body.upload.uploadUrl.includes(fixtures.registrationAId), true);
      assert.equal(
        uploadResponse.body.upload.uploadUrl.includes(fixtures.otherRegistrationAId),
        false,
      );
      assertNoForbiddenTerms(uploadResponse.body);
      assertNoForbiddenTerms(await uploadLogPromise);

      const otherCompletionResponse = await requestJson(
        otherApi.port,
        'POST',
        `/auctions/${fixtures.otherAuctionAId}/registration/proof-upload-complete`,
        'api-bidder-proof-other-reference',
        { authorization: `Bearer ${bidderProofToken}`, host: 'tenant-a.auction-pro.test' },
        { proof_upload_reference: uploadResponse.body.upload.proofUploadReference },
      );
      assert.equal(otherCompletionResponse.statusCode, 409);
      assert.deepEqual(otherCompletionResponse.body, {
        error: 'proof_upload_intent_not_found',
        request_id: 'api-bidder-proof-other-reference',
      });
      assertNoForbiddenTerms(otherCompletionResponse.body);

      const completionLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action ===
            `POST /auctions/${fixtures.auctionAId}/registration/proof-upload-complete` &&
          line.request_id === 'api-bidder-proof-complete',
      );
      const completionResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.auctionAId}/registration/proof-upload-complete`,
        'api-bidder-proof-complete',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          proof_upload_reference: uploadResponse.body.upload.proofUploadReference,
        },
      );

      assert.equal(completionResponse.statusCode, 201);
      assert.deepEqual(Object.keys(completionResponse.body.proofUpload).sort(), [
        'auctionId',
        'auctionRegistrationId',
        'bidderProfileId',
        'checksumSha256',
        'createdAt',
        'fileSizeBytes',
        'mimeType',
        'originalFilename',
        'proofUploadId',
        'status',
        'tenantId',
        'uploadedAt',
      ]);
      assert.equal(completionResponse.body.proofUpload.tenantId, fixtures.tenants.get('tenant-a'));
      assert.equal(completionResponse.body.proofUpload.auctionId, fixtures.auctionAId);
      assert.equal(
        completionResponse.body.proofUpload.auctionRegistrationId,
        fixtures.registrationAId,
      );
      assert.equal(completionResponse.body.proofUpload.bidderProfileId, fixtures.profileAId);
      assert.equal(completionResponse.body.proofUpload.status, 'pending_review');
      assertNoForbiddenTerms(completionResponse.body);
      assertNoForbiddenTerms(await completionLogPromise);

      const duplicateCompletionResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.auctionAId}/registration/proof-upload-complete`,
        'api-bidder-proof-complete-duplicate',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          checksum_sha256: 'd'.repeat(64),
          file_size_bytes: 1,
          mime_type: 'image/png',
          original_filename: 'altered.png',
          proof_upload_reference: uploadResponse.body.upload.proofUploadReference,
        },
      );

      assert.equal(duplicateCompletionResponse.statusCode, 201);
      assert.equal(
        duplicateCompletionResponse.body.proofUpload.proofUploadId,
        completionResponse.body.proofUpload.proofUploadId,
      );
      assert.equal(duplicateCompletionResponse.body.proofUpload.mimeType, proofMetadata.mime_type);
      assert.equal(
        duplicateCompletionResponse.body.proofUpload.originalFilename,
        proofMetadata.original_filename,
      );

      const otherRegistrationResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.otherAuctionAId}/registration/proof-upload-url`,
        'api-bidder-proof-other-registration',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        proofMetadata,
      );
      const crossTenantResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.auctionBId}/registration/proof-upload-url`,
        'api-bidder-proof-cross-tenant',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        proofMetadata,
      );

      assert.equal(otherRegistrationResponse.statusCode, 404);
      assert.deepEqual(otherRegistrationResponse.body, {
        error: 'auction_registration_not_found',
        request_id: 'api-bidder-proof-other-registration',
      });
      assert.equal(crossTenantResponse.statusCode, 404);
      assert.deepEqual(crossTenantResponse.body, {
        error: 'auction_registration_not_found',
        request_id: 'api-bidder-proof-cross-tenant',
      });
      assertNoForbiddenTerms(otherRegistrationResponse.body);
      assertNoForbiddenTerms(crossTenantResponse.body);

      await client.query('begin');

      try {
        await setTenantContext(
          client,
          fixtures.tenants.get('tenant-a'),
          'api-bidder-proof-db-read',
        );
        const proofRows = await client.query(
          `
          select
            tenant_id::text,
            auction_id::text,
            auction_registration_id::text,
            bidder_profile_id::text,
            s3_bucket,
            s3_object_key,
            original_filename,
            mime_type,
            file_size_bytes::int,
            checksum_sha256,
            status
          from proof_uploads
          where tenant_id = $1
            and id = $2
          `,
          [fixtures.tenants.get('tenant-a'), completionResponse.body.proofUpload.proofUploadId],
        );
        const intentRows = await client.query(
          `
          select
            proof_upload_reference::text,
            s3_object_key,
            original_filename,
            mime_type,
            file_size_bytes::int,
            checksum_sha256,
            status,
            proof_upload_id::text
          from proof_upload_intents
          where tenant_id = $1
            and auction_registration_id = $2
          `,
          [fixtures.tenants.get('tenant-a'), fixtures.registrationAId],
        );
        const registrationRows = await client.query(
          `
          select proof_status, deposit_status, verified_deposit_amount, verified_deposit_currency
          from auction_registrations
          where tenant_id = $1
            and id = $2
          `,
          [fixtures.tenants.get('tenant-a'), fixtures.registrationAId],
        );
        const auditRows = await client.query(
          `
          select action, actor_type, actor_user_id::text as actor_user_id, after_state
          from audit_events
          where tenant_id = $1
            and request_id = 'api-bidder-proof-complete'
          `,
          [fixtures.tenants.get('tenant-a')],
        );

        assert.deepEqual(proofRows.rows, [
          {
            auction_id: fixtures.auctionAId,
            auction_registration_id: fixtures.registrationAId,
            bidder_profile_id: fixtures.profileAId,
            checksum_sha256: proofMetadata.checksum_sha256,
            file_size_bytes: proofMetadata.file_size_bytes,
            mime_type: proofMetadata.mime_type,
            original_filename: proofMetadata.original_filename,
            s3_bucket: 'api-bidder-proof-private-bucket',
            s3_object_key: [
              'tenants',
              fixtures.tenants.get('tenant-a'),
              'auctions',
              fixtures.auctionAId,
              'registrations',
              fixtures.registrationAId,
              'proofs',
              uploadResponse.body.upload.proofUploadReference,
              'wire-proof.pdf',
            ].join('/'),
            status: 'pending_review',
            tenant_id: fixtures.tenants.get('tenant-a'),
          },
        ]);
        assert.deepEqual(registrationRows.rows, [
          {
            deposit_status: 'pending_review',
            proof_status: 'pending_review',
            verified_deposit_amount: null,
            verified_deposit_currency: null,
          },
        ]);
        assert.equal(intentRows.rowCount, 1);
        assert.equal(
          intentRows.rows[0].proof_upload_reference,
          uploadResponse.body.upload.proofUploadReference,
        );
        assert.equal(intentRows.rows[0].original_filename, proofMetadata.original_filename);
        assert.equal(intentRows.rows[0].mime_type, proofMetadata.mime_type);
        assert.equal(intentRows.rows[0].file_size_bytes, proofMetadata.file_size_bytes);
        assert.equal(intentRows.rows[0].checksum_sha256, proofMetadata.checksum_sha256);
        assert.equal(intentRows.rows[0].status, 'completed');
        assert.equal(
          intentRows.rows[0].proof_upload_id,
          completionResponse.body.proofUpload.proofUploadId,
        );
        assert.equal(auditRows.rowCount, 1);
        assert.equal(auditRows.rows[0].action, 'proof.uploaded');
        assert.equal(auditRows.rows[0].actor_type, 'bidder');
        assert.equal(auditRows.rows[0].actor_user_id, fixtures.activeUserId);
        assert.equal(
          auditRows.rows[0].after_state.proof_upload_id,
          completionResponse.body.proofUpload.proofUploadId,
        );
        assertNoForbiddenTerms(registrationRows.rows);
        assertNoForbiddenTerms(auditRows.rows);

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }

      const concurrentUploadResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.auctionAId}/registration/proof-upload-url`,
        'api-bidder-proof-concurrent-upload-url',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        proofMetadata,
      );
      const concurrentCompletionBody = {
        proof_upload_reference: concurrentUploadResponse.body.upload.proofUploadReference,
      };
      const [firstConcurrentCompletion, secondConcurrentCompletion] = await Promise.all([
        requestJson(
          api.port,
          'POST',
          `/auctions/${fixtures.auctionAId}/registration/proof-upload-complete`,
          'api-bidder-proof-concurrent-complete-a',
          {
            authorization: `Bearer ${bidderProofToken}`,
            host: 'tenant-a.auction-pro.test',
          },
          concurrentCompletionBody,
        ),
        requestJson(
          api.port,
          'POST',
          `/auctions/${fixtures.auctionAId}/registration/proof-upload-complete`,
          'api-bidder-proof-concurrent-complete-b',
          {
            authorization: `Bearer ${bidderProofToken}`,
            host: 'tenant-a.auction-pro.test',
          },
          concurrentCompletionBody,
        ),
      ]);

      assert.equal(concurrentUploadResponse.statusCode, 200);
      assert.equal(firstConcurrentCompletion.statusCode, 201);
      assert.equal(secondConcurrentCompletion.statusCode, 201);
      assert.equal(
        firstConcurrentCompletion.body.proofUpload.proofUploadId,
        secondConcurrentCompletion.body.proofUpload.proofUploadId,
      );
    } finally {
      api.apiProcess.kill();
      otherApi.apiProcess.kill();
      await cleanupBidderProofRows(client);
    }
  });
});

test('bidder proof upload API rejects client-supplied tenant, bidder, registration, and proof IDs', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupBidderProofRows(client);
    const fixtures = await seedBidderProofRows(client);
    const api = await startApi(bidderProofApiEnv('api-bidder-proof-active-sub'));

    try {
      const queryResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.auctionAId}/registration/proof-upload-url?tenant_id=${fixtures.tenants.get('tenant-a')}`,
        'api-bidder-proof-client-tenant-query',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        proofMetadata,
      );
      const bodyResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.auctionAId}/registration/proof-upload-complete`,
        'api-bidder-proof-client-context-body',
        {
          authorization: `Bearer ${bidderProofToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          ...proofMetadata,
          auction_registration_id: fixtures.registrationAId,
          bidder_profile_id: fixtures.profileAId,
          proof_upload_id: '00000000-0000-4000-8000-000000000777',
          proof_upload_reference: '00000000-0000-4000-8000-000000000111',
          tenant_id: fixtures.tenants.get('tenant-a'),
        },
      );

      assert.equal(queryResponse.statusCode, 400);
      assert.deepEqual(queryResponse.body, {
        error: 'invalid_request',
        request_id: 'api-bidder-proof-client-tenant-query',
      });
      assert.equal(bodyResponse.statusCode, 400);
      assert.deepEqual(bodyResponse.body, {
        error: 'invalid_request',
        request_id: 'api-bidder-proof-client-context-body',
      });
      assertNoForbiddenTerms(queryResponse.body);
      assertNoForbiddenTerms(bodyResponse.body);
    } finally {
      api.apiProcess.kill();
      await cleanupBidderProofRows(client);
    }
  });
});
