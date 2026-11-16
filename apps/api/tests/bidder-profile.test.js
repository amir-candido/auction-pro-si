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
const bidderProfileUserPoolId = 'api-bidder-profile-pool';
const bidderProfileAppClientId = 'api-bidder-profile-client';
const bidderProfileToken = 'api-bidder-profile-token';
const bidderProfileEmails = [
  'api-bidder-profile-active@example.test',
  'api-bidder-profile-other@example.test',
  'api-bidder-profile-staff@example.test',
];
const forbiddenBidderProfileSafeOutputTerms = [
  bidderProfileToken,
  'Authorization',
  'Bearer',
  'api-bidder-profile-active-sub',
  'untrusted-body-email@example.test',
  'raw-proof-text',
  'deposit-secret',
  'postgres://',
  'local_password',
  'local_migrator_password',
];

function assertNoForbiddenSafeOutputTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenBidderProfileSafeOutputTerms) {
    assert.equal(serialized.includes(term), false, `bidder profile output leaked ${term}`);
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before bidder profile API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupBidderProfileRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [bidderProfileEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  if (userIds.length > 0) {
    for (const [slug, tenantId] of tenants) {
      await client.query('begin');

      try {
        await setTenantContext(client, tenantId, `api-bidder-profile-cleanup-${slug}`);
        await client.query('delete from bidder_profiles where user_id = any($1::uuid[])', [
          userIds,
        ]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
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
    [bidderProfileEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [bidderProfileEmails]);
}

async function seedBidderProfileRows(client) {
  const tenants = await tenantMap(client);
  const activeUserId = await insertUserAndIdentity(client, {
    cognitoSub: 'api-bidder-profile-active-sub',
    email: 'api-bidder-profile-active@example.test',
    identityKind: 'bidder',
    status: 'active',
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'api-bidder-profile-other-sub',
    email: 'api-bidder-profile-other@example.test',
    identityKind: 'bidder',
    status: 'active',
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'api-bidder-profile-staff-sub',
    email: 'api-bidder-profile-staff@example.test',
    identityKind: 'staff',
    status: 'active',
  });

  return { activeUserId, tenants };
}

async function insertUserAndIdentity(client, fixture) {
  const userResult = await client.query(
    `
    insert into users (email, first_name, last_name, status)
    values ($1, $2, $3, $4)
    returning id
    `,
    [
      fixture.email,
      fixture.firstName || null,
      fixture.lastName || null,
      fixture.status || 'active',
    ],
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
    values ($1, 'cognito', $2, $3, $4, $5)
    `,
    [
      userResult.rows[0].id,
      bidderProfileUserPoolId,
      fixture.cognitoSub,
      fixture.identityKind,
      fixture.email,
    ],
  );

  return userResult.rows[0].id;
}

function bidderProfileApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    BIDDER_COGNITO_APP_CLIENT_ID: bidderProfileAppClientId,
    BIDDER_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${bidderProfileUserPoolId}`,
    BIDDER_COGNITO_USER_POOL_ID: bidderProfileUserPoolId,
    BIDDER_AUTH_TEST_BEARER_TOKEN: bidderProfileToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    BIDDER_AUTH_TEST_COGNITO_SUB: cognitoSub,
    BIDDER_AUTH_TEST_EMAIL: 'bidder-profile-token-email@example.test',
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

function profileBody(overrides = {}) {
  return {
    first_name: 'Ada',
    last_name: 'Bidder',
    phone: '+1 555 0100',
    country: 'CA',
    address: {
      city: 'Calgary',
      line1: '100 Market Street',
      state: 'AB',
    },
    ...overrides,
  };
}

test('API rejects oversized required and optional JSON bodies before authentication or database access', async () => {
  const { apiProcess, port } = await startApi();
  const oversizedBody = { padding: 'x'.repeat(64 * 1024) };

  try {
    const requiredResponse = await requestJson(
      port,
      'POST',
      '/bidder/profile',
      'api-body-limit-required',
      {},
      oversizedBody,
    );
    const optionalResponse = await requestJson(
      port,
      'POST',
      '/auctions/00000000-0000-4000-8000-000000000001/registration',
      'api-body-limit-optional',
      {},
      oversizedBody,
    );

    assert.equal(requiredResponse.statusCode, 413);
    assert.deepEqual(requiredResponse.body, {
      error: 'request_body_too_large',
      request_id: 'api-body-limit-required',
    });
    assert.equal(optionalResponse.statusCode, 413);
    assert.deepEqual(optionalResponse.body, {
      error: 'request_body_too_large',
      request_id: 'api-body-limit-optional',
    });
  } finally {
    apiProcess.kill('SIGTERM');
    await new Promise((resolve) => apiProcess.once('exit', resolve));
  }
});

test('bidder profile API creates, reads, and safely handles duplicate profile creation', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupBidderProfileRows(client);
    const { tenants } = await seedBidderProfileRows(client);
    const api = await startApi(bidderProfileApiEnv('api-bidder-profile-active-sub'));

    try {
      const createLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === 'POST /bidder/profile' && line.request_id === 'api-bidder-profile-create',
      );
      const createResponse = await requestJson(
        api.port,
        'POST',
        '/bidder/profile',
        'api-bidder-profile-create',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        profileBody({
          email: 'untrusted-body-email@example.test',
          proof_document_text: 'raw-proof-text',
          deposit_secret: 'deposit-secret',
        }),
      );

      assert.equal(createResponse.statusCode, 201);
      assert.equal(createResponse.headers['cache-control'], 'no-store');
      assert.equal(createResponse.body.requestId, 'api-bidder-profile-create');
      assert.deepEqual(Object.keys(createResponse.body.profile).sort(), [
        'address',
        'bidderProfileId',
        'country',
        'createdAt',
        'email',
        'firstName',
        'lastName',
        'phone',
        'status',
        'tenantId',
        'updatedAt',
      ]);
      assert.equal(createResponse.body.profile.tenantId, tenants.get('tenant-a'));
      assert.equal(createResponse.body.profile.email, 'api-bidder-profile-active@example.test');
      assert.equal(createResponse.body.profile.firstName, 'Ada');
      assert.equal(createResponse.body.profile.lastName, 'Bidder');
      assert.equal(createResponse.body.profile.status, 'active');
      assert.match(createResponse.body.profile.bidderProfileId, /^[0-9a-f-]{36}$/);
      assert.equal(JSON.stringify(createResponse.body).includes(bidderProfileToken), false);
      assert.equal(
        JSON.stringify(createResponse.body).includes('api-bidder-profile-active-sub'),
        false,
      );
      assertNoForbiddenSafeOutputTerms(createResponse.body);

      const createLog = await createLogPromise;
      assert.equal(createLog.result, 'ok');
      assert.equal(createLog.status_code, 201);
      assert.equal(createLog.tenant_id, tenants.get('tenant-a'));
      assert.equal(createLog.error_code, null);
      assert.equal(JSON.stringify(createLog).includes(bidderProfileToken), false);
      assertNoForbiddenSafeOutputTerms(createLog);

      const duplicateResponse = await requestJson(
        api.port,
        'POST',
        '/bidder/profile',
        'api-bidder-profile-duplicate',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        profileBody({
          first_name: 'Different',
          last_name: 'Name',
        }),
      );

      assert.equal(duplicateResponse.statusCode, 201);
      assert.equal(
        duplicateResponse.body.profile.bidderProfileId,
        createResponse.body.profile.bidderProfileId,
      );
      assert.equal(duplicateResponse.body.profile.firstName, 'Ada');
      assert.equal(duplicateResponse.body.profile.lastName, 'Bidder');

      const readResponse = await requestJson(
        api.port,
        'GET',
        '/bidder/profile',
        'api-bidder-profile-read',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(readResponse.statusCode, 200);
      assert.equal(readResponse.headers['cache-control'], 'no-store');
      assert.deepEqual(readResponse.body.profile, createResponse.body.profile);

      await client.query('begin');

      try {
        await setTenantContext(client, tenants.get('tenant-a'), 'api-bidder-profile-count');
        const profileCount = await client.query(
          `
          select count(*)::int as count
          from bidder_profiles
          where tenant_id = $1
            and email = $2
          `,
          [tenants.get('tenant-a'), 'api-bidder-profile-active@example.test'],
        );

        assert.equal(profileCount.rows[0].count, 1);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupBidderProfileRows(client);
    }
  });
});

test('bidder profile API rejects unbounded or unknown address fields', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupBidderProfileRows(client);
    await seedBidderProfileRows(client);
    const api = await startApi(bidderProfileApiEnv('api-bidder-profile-active-sub'));

    try {
      const invalidAddresses = [
        { address: { city: 'Calgary', region: 'AB' } },
        { address: { line1: { nested: 'value' } } },
        { address: { line1: 'x'.repeat(201) } },
        { address: { country: 'Canada' } },
      ];

      for (const [index, override] of invalidAddresses.entries()) {
        const response = await requestJson(
          api.port,
          'POST',
          '/bidder/profile',
          `api-bidder-profile-invalid-address-${index}`,
          {
            authorization: `Bearer ${bidderProfileToken}`,
            host: 'tenant-a.auction-pro.test',
          },
          profileBody(override),
        );

        assert.equal(response.statusCode, 400);
        assert.deepEqual(response.body, {
          error: 'invalid_bidder_profile_input',
          request_id: `api-bidder-profile-invalid-address-${index}`,
        });
      }
    } finally {
      api.apiProcess.kill();
      await cleanupBidderProfileRows(client);
    }
  });
});

test('bidder profile API rejects missing auth, wrong identity kind, and client-supplied context', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupBidderProfileRows(client);
    await seedBidderProfileRows(client);
    const activeApi = await startApi(bidderProfileApiEnv('api-bidder-profile-active-sub'));
    const staffKindApi = await startApi(bidderProfileApiEnv('api-bidder-profile-staff-sub'));

    try {
      const missingAuth = await requestJson(
        activeApi.port,
        'POST',
        '/bidder/profile',
        'api-bidder-profile-missing-auth',
        {
          host: 'tenant-a.auction-pro.test',
        },
        profileBody(),
      );
      const wrongKind = await requestJson(
        staffKindApi.port,
        'GET',
        '/bidder/profile',
        'api-bidder-profile-wrong-kind',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const queryTenantContext = await requestJson(
        activeApi.port,
        'GET',
        '/bidder/profile?tenant_id=00000000-0000-4000-8000-000000000001',
        'api-bidder-profile-query-tenant',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const bodyTenantContext = await requestJson(
        activeApi.port,
        'POST',
        '/bidder/profile',
        'api-bidder-profile-body-tenant',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        profileBody({
          bidder_profile_id: '00000000-0000-4000-8000-000000000001',
          tenant_id: '00000000-0000-4000-8000-000000000002',
        }),
      );

      assert.equal(missingAuth.statusCode, 401);
      assert.deepEqual(missingAuth.body, {
        error: 'bidder_auth_missing',
        request_id: 'api-bidder-profile-missing-auth',
      });
      assert.equal(wrongKind.statusCode, 403);
      assert.deepEqual(wrongKind.body, {
        error: 'bidder_identity_wrong_kind',
        request_id: 'api-bidder-profile-wrong-kind',
      });
      assert.equal(queryTenantContext.statusCode, 400);
      assert.deepEqual(queryTenantContext.body, {
        error: 'invalid_request',
        request_id: 'api-bidder-profile-query-tenant',
      });
      assert.equal(bodyTenantContext.statusCode, 400);
      assert.deepEqual(bodyTenantContext.body, {
        error: 'invalid_request',
        request_id: 'api-bidder-profile-body-tenant',
      });
    } finally {
      activeApi.apiProcess.kill();
      staffKindApi.apiProcess.kill();
      await cleanupBidderProfileRows(client);
    }
  });
});

test('bidder profile API scopes profiles to the resolved public tenant and authenticated bidder', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupBidderProfileRows(client);
    const { tenants } = await seedBidderProfileRows(client);
    const activeApi = await startApi(bidderProfileApiEnv('api-bidder-profile-active-sub'));
    const otherApi = await startApi(bidderProfileApiEnv('api-bidder-profile-other-sub'));

    try {
      const tenantAProfile = await requestJson(
        activeApi.port,
        'POST',
        '/bidder/profile',
        'api-bidder-profile-tenant-a',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        profileBody({
          first_name: 'TenantA',
        }),
      );
      const tenantBMissing = await requestJson(
        activeApi.port,
        'GET',
        '/bidder/profile',
        'api-bidder-profile-tenant-b-missing',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-b.auction-pro.test',
        },
      );
      const otherBidderMissing = await requestJson(
        otherApi.port,
        'GET',
        '/bidder/profile',
        'api-bidder-profile-other-missing',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const tenantBProfile = await requestJson(
        activeApi.port,
        'POST',
        '/bidder/profile',
        'api-bidder-profile-tenant-b',
        {
          authorization: `Bearer ${bidderProfileToken}`,
          host: 'tenant-b.auction-pro.test',
        },
        profileBody({
          first_name: 'TenantB',
        }),
      );

      assert.equal(tenantAProfile.statusCode, 201);
      assert.equal(tenantAProfile.body.profile.tenantId, tenants.get('tenant-a'));
      assert.equal(tenantBMissing.statusCode, 404);
      assert.deepEqual(tenantBMissing.body, {
        error: 'bidder_profile_not_found',
        request_id: 'api-bidder-profile-tenant-b-missing',
      });
      assert.equal(otherBidderMissing.statusCode, 404);
      assert.deepEqual(otherBidderMissing.body, {
        error: 'bidder_profile_not_found',
        request_id: 'api-bidder-profile-other-missing',
      });
      assert.equal(tenantBProfile.statusCode, 201);
      assert.equal(tenantBProfile.body.profile.tenantId, tenants.get('tenant-b'));
      assert.notEqual(
        tenantBProfile.body.profile.bidderProfileId,
        tenantAProfile.body.profile.bidderProfileId,
      );
    } finally {
      activeApi.apiProcess.kill();
      otherApi.apiProcess.kill();
      await cleanupBidderProfileRows(client);
    }
  });
});
