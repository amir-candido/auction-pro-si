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
const staffMeUserPoolId = 'api-staff-me-pool';
const staffMeAppClientId = 'api-staff-me-client';
const staffMeToken = 'api-staff-me-token';
const invalidStaffMeJwt = `${Buffer.from(
  JSON.stringify({ alg: 'HS256', kid: 'wrong-alg' }),
).toString(
  'base64url',
)}.${Buffer.from(JSON.stringify({ sub: 'api-staff-me-active-sub' })).toString('base64url')}.sig`;
const staffMeEmails = [
  'api-staff-me-active@example.test',
  'api-staff-me-suspended@example.test',
  'api-staff-me-closed@example.test',
];
const staffTenantsSuspendedSlug = 'api-staff-tenants-suspended';
const staffTenantsEmails = [
  'api-staff-tenants-active-a@example.test',
  'api-staff-tenants-active-b@example.test',
  'api-staff-tenants-disabled@example.test',
  'api-staff-tenants-no-membership@example.test',
  'api-staff-tenants-suspended-tenant@example.test',
];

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

        let parsed;

        try {
          parsed = JSON.parse(line);
        } catch (error) {
          reject(error);
          return;
        }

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

function requestJson(port, requestPath, requestId, headers = {}) {
  return requestJsonWithBody(port, requestPath, requestId, headers);
}

function requestJsonWithBody(port, requestPath, requestId, headers = {}, body = undefined) {
  const bodyText = body === undefined ? undefined : JSON.stringify(body);

  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: requestPath,
        method: 'GET',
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
        let body = '';

        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => {
          try {
            resolve({
              statusCode: response.statusCode,
              headers: response.headers,
              body: JSON.parse(body),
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

async function withApiDatabaseClient(callback) {
  const client = new Client({ connectionString: apiDatabaseUrl });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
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

async function tenantIds(client) {
  const result = await client.query(`
    select slug, id
    from tenants
    where slug in ('tenant-a', 'tenant-b')
    order by slug
  `);

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before API tenant debug tests.');

  return Object.fromEntries(result.rows.map((row) => [row.slug, row.id]));
}

async function setTenantContext(client, tenantId, requestId) {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'system', true),
      set_config('app.current_actor_user_id', '', true),
      set_config('app.current_request_id', $2, true)
    `,
    [tenantId, requestId],
  );
}

async function cleanupTenantTestRecords(client, tenants) {
  for (const [slug, tenantId] of Object.entries(tenants)) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-tenant-cleanup-${slug}`);
      await client.query(`
        delete from tenant_test_records
        where label in ('api-tenant-a-record', 'api-tenant-b-record')
      `);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  }
}

async function insertTenantTestRecord(client, tenantId, label, requestId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, requestId);
    await client.query(
      `
      insert into tenant_test_records (tenant_id, label)
      values ($1, $2)
      `,
      [tenantId, label],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function cleanupStaffMeRows(client) {
  await client.query(
    `
    delete from auth_identities
    where user_id in (
      select id
      from users
      where email = any($1::citext[])
    )
    `,
    [staffMeEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [staffMeEmails]);
}

async function cleanupStaffTenantsRows(client) {
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffTenantsEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  if (userIds.length > 0) {
    const tenants = await staffTenantsTenantRows(client);

    for (const tenant of tenants) {
      await client.query('begin');

      try {
        await setTenantContext(client, tenant.id, `api-staff-tenants-cleanup-${tenant.slug}`);
        await client.query('delete from staff_memberships where user_id = any($1::uuid[])', [
          userIds,
        ]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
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
    [staffTenantsEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [staffTenantsEmails]);
  await client.query('delete from tenants where slug = $1', [staffTenantsSuspendedSlug]);
}

async function seedStaffTenantsRows(client) {
  const tenants = await staffTenantsTenantMap(client);
  const users = new Map();

  users.set(
    'active-a',
    await insertStaffAccessUser(client, {
      cognitoSub: 'api-staff-tenants-active-a-sub',
      email: 'api-staff-tenants-active-a@example.test',
      firstName: 'Tenant',
      lastName: 'A',
    }),
  );
  users.set(
    'active-b',
    await insertStaffAccessUser(client, {
      cognitoSub: 'api-staff-tenants-active-b-sub',
      email: 'api-staff-tenants-active-b@example.test',
      firstName: 'Tenant',
      lastName: 'B',
    }),
  );
  users.set(
    'disabled',
    await insertStaffAccessUser(client, {
      cognitoSub: 'api-staff-tenants-disabled-sub',
      email: 'api-staff-tenants-disabled@example.test',
      firstName: 'Tenant',
      lastName: 'Disabled',
    }),
  );
  users.set(
    'none',
    await insertStaffAccessUser(client, {
      cognitoSub: 'api-staff-tenants-no-membership-sub',
      email: 'api-staff-tenants-no-membership@example.test',
      firstName: 'Tenant',
      lastName: 'None',
    }),
  );
  users.set(
    'suspended-tenant',
    await insertStaffAccessUser(client, {
      cognitoSub: 'api-staff-tenants-suspended-tenant-sub',
      email: 'api-staff-tenants-suspended-tenant@example.test',
      firstName: 'Tenant',
      lastName: 'SuspendedTenant',
    }),
  );

  await insertStaffMembership(client, tenants.get('tenant-a'), users.get('active-a'), {
    role: 'auction_manager',
    status: 'active',
  });
  await insertStaffMembership(client, tenants.get('tenant-b'), users.get('active-b'), {
    role: 'finance_staff',
    status: 'active',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), users.get('disabled'), {
    role: 'support_operator',
    status: 'disabled',
  });
  await insertStaffMembership(
    client,
    tenants.get(staffTenantsSuspendedSlug),
    users.get('suspended-tenant'),
    {
      role: 'auction_manager',
      status: 'active',
    },
  );
}

async function staffTenantsTenantRows(client) {
  await client.query(
    `
    insert into tenants (slug, company_name, status)
    values ($1, 'Suspended Selector Tenant', 'suspended')
    on conflict (slug) do update
    set
      company_name = excluded.company_name,
      status = excluded.status,
      updated_at = now()
    `,
    [staffTenantsSuspendedSlug],
  );

  const result = await client.query(
    `
    select slug, id
    from tenants
    where slug = any($1::text[])
    order by slug
    `,
    [['tenant-a', 'tenant-b', staffTenantsSuspendedSlug]],
  );

  assert.equal(result.rowCount, 3, 'Run npm run db:seed before API staff tenant tests.');
  return result.rows;
}

async function staffTenantsTenantMap(client) {
  const tenants = await staffTenantsTenantRows(client);

  return new Map(tenants.map((tenant) => [tenant.slug, tenant.id]));
}

async function seedStaffMeRows(client) {
  await insertStaffMeUser(client, {
    cognitoSub: 'api-staff-me-active-sub',
    email: 'api-staff-me-active@example.test',
    firstName: 'Me',
    lastName: 'Active',
    status: 'active',
  });
  await insertStaffMeUser(client, {
    cognitoSub: 'api-staff-me-suspended-sub',
    email: 'api-staff-me-suspended@example.test',
    firstName: 'Me',
    lastName: 'Suspended',
    status: 'suspended',
  });
  await insertStaffMeUser(client, {
    cognitoSub: 'api-staff-me-closed-sub',
    email: 'api-staff-me-closed@example.test',
    firstName: 'Me',
    lastName: 'Closed',
    status: 'closed',
  });
}

async function insertStaffAccessUser(client, fixture) {
  const userResult = await client.query(
    `
    insert into users (email, first_name, last_name, status)
    values ($1, $2, $3, 'active')
    returning id
    `,
    [fixture.email, fixture.firstName, fixture.lastName],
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
    [userResult.rows[0].id, staffMeUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return userResult.rows[0].id;
}

async function insertStaffMembership(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-tenants-insert-${userId}`);
    await client.query(
      `
      insert into staff_memberships (tenant_id, user_id, role, status, invited_at, accepted_at)
      values ($1, $2, $3, $4, now(), case when $4 = 'active' then now() else null end)
      `,
      [tenantId, userId, fixture.role, fixture.status],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function insertStaffMeUser(client, fixture) {
  const userResult = await client.query(
    `
    insert into users (email, first_name, last_name, status)
    values ($1, $2, $3, $4)
    returning id
    `,
    [fixture.email, fixture.firstName, fixture.lastName, fixture.status],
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
    [userResult.rows[0].id, staffMeUserPoolId, fixture.cognitoSub, fixture.email],
  );
}

function staffMeApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    STAFF_COGNITO_APP_CLIENT_ID: staffMeAppClientId,
    STAFF_COGNITO_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/api-staff-me-pool',
    STAFF_COGNITO_USER_POOL_ID: staffMeUserPoolId,
    STAFF_AUTH_TEST_BEARER_TOKEN: staffMeToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: cognitoSub,
    STAFF_AUTH_TEST_EMAIL: 'staff-me-token-email@example.test',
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

test('GET /health returns ok with request_id and structured request log', async () => {
  const api = await startApi();

  try {
    const response = await requestJson(api.port, '/health', 'api-health-test-request');

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /application\/json/);
    assert.deepEqual(response.body, {
      status: 'ok',
      request_id: 'api-health-test-request',
    });

    const requestLog = await readJsonLine(
      api.apiProcess.stdout,
      api.apiProcess,
      api.stderrLines,
      (line) => line.action === 'GET /health' && line.request_id === 'api-health-test-request',
    );

    assert.equal(requestLog.environment, 'test');
    assert.equal(requestLog.result, 'ok');
    assert.equal(requestLog.status_code, 200);
    assert.equal(typeof requestLog.latency_ms, 'number');
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /debug/staff-auth returns safe auth errors and request log in test mode', async () => {
  const api = await startApi();

  try {
    const response = await requestJson(api.port, '/debug/staff-auth', 'api-staff-auth-missing');

    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.body, {
      error: 'staff_auth_missing',
      request_id: 'api-staff-auth-missing',
    });

    const requestLog = await readJsonLine(
      api.apiProcess.stdout,
      api.apiProcess,
      api.stderrLines,
      (line) =>
        line.action === 'GET /debug/staff-auth' && line.request_id === 'api-staff-auth-missing',
    );

    assert.equal(requestLog.result, 'ok');
    assert.equal(requestLog.status_code, 401);
    assert.equal(requestLog.error_code, 'staff_auth_missing');
    assert.equal(JSON.stringify(requestLog).includes('Authorization'), false);
    assert.equal(JSON.stringify(requestLog).includes('Bearer'), false);
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /debug/staff-auth accepts explicit local test staff principal only in test mode', async () => {
  const api = await startApi({
    STAFF_COGNITO_APP_CLIENT_ID: 'local-staff-app-client-id',
    STAFF_COGNITO_USER_POOL_ID: 'local-staff-user-pool-id',
    STAFF_AUTH_TEST_BEARER_TOKEN: 'local-test-staff-token',
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: 'local-staff-user-a-sub',
    STAFF_AUTH_TEST_EMAIL: 'staff-user-a@example.test',
  });

  try {
    const response = await requestJson(api.port, '/debug/staff-auth', 'api-staff-auth-valid', {
      authorization: 'Bearer local-test-staff-token',
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      authenticated: true,
      principal: {
        client_id: 'local-staff-app-client-id',
        cognito_sub: 'local-staff-user-a-sub',
        email: 'staff-user-a@example.test',
        provider: 'cognito',
        token_use: 'access',
        user_pool_id: 'local-staff-user-pool-id',
        username: null,
      },
      request_id: 'api-staff-auth-valid',
    });

    const requestLog = await readJsonLine(
      api.apiProcess.stdout,
      api.apiProcess,
      api.stderrLines,
      (line) =>
        line.action === 'GET /debug/staff-auth' && line.request_id === 'api-staff-auth-valid',
    );

    assert.equal(requestLog.result, 'ok');
    assert.equal(requestLog.status_code, 200);
    assert.equal(requestLog.error_code, null);
    assert.equal(JSON.stringify(requestLog).includes('local-test-staff-token'), false);
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /staff/me returns the authenticated staff user safe profile', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffMeRows(client);
    await seedStaffMeRows(client);

    const api = await startApi(staffMeApiEnv('api-staff-me-active-sub'));

    try {
      const response = await requestJson(api.port, '/staff/me', 'api-staff-me-success', {
        authorization: `Bearer ${staffMeToken}`,
      });

      assert.equal(response.statusCode, 200);
      assert.equal(response.body.identityKind, 'staff');
      assert.equal(response.body.requestId, 'api-staff-me-success');
      assert.match(response.body.user.id, /^[0-9a-f-]{36}$/);
      assert.deepEqual(
        {
          email: response.body.user.email,
          firstName: response.body.user.firstName,
          lastName: response.body.user.lastName,
          status: response.body.user.status,
        },
        {
          email: 'api-staff-me-active@example.test',
          firstName: 'Me',
          lastName: 'Active',
          status: 'active',
        },
      );
      assert.equal(JSON.stringify(response.body).includes('api-staff-me-active-sub'), false);
      assert.equal(JSON.stringify(response.body).includes(staffMeToken), false);

      const requestLog = await readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) => line.action === 'GET /staff/me' && line.request_id === 'api-staff-me-success',
      );

      assert.equal(requestLog.result, 'ok');
      assert.equal(requestLog.status_code, 200);
      assert.equal(requestLog.error_code, null);
      assert.equal(JSON.stringify(requestLog).includes(staffMeToken), false);
    } finally {
      api.apiProcess.kill();
      await cleanupStaffMeRows(client);
    }
  });
});

test('GET /staff/me rejects missing, malformed, and invalid staff tokens', async () => {
  const api = await startApi(staffMeApiEnv('api-staff-me-active-sub'));

  try {
    const missing = await requestJson(api.port, '/staff/me', 'api-staff-me-missing');
    const malformed = await requestJson(api.port, '/staff/me', 'api-staff-me-malformed', {
      authorization: 'Basic not-a-bearer-token',
    });
    const invalid = await requestJson(api.port, '/staff/me', 'api-staff-me-invalid', {
      authorization: `Bearer ${invalidStaffMeJwt}`,
    });

    assert.equal(missing.statusCode, 401);
    assert.deepEqual(missing.body, {
      error: 'staff_auth_missing',
      request_id: 'api-staff-me-missing',
    });
    assert.equal(malformed.statusCode, 401);
    assert.deepEqual(malformed.body, {
      error: 'staff_auth_malformed',
      request_id: 'api-staff-me-malformed',
    });
    assert.equal(invalid.statusCode, 401);
    assert.deepEqual(invalid.body, {
      error: 'staff_auth_invalid',
      request_id: 'api-staff-me-invalid',
    });
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /staff/me rejects unknown identity mappings and inactive users', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffMeRows(client);
    await seedStaffMeRows(client);

    const unknownApi = await startApi(staffMeApiEnv('api-staff-me-unknown-sub'));
    const suspendedApi = await startApi(staffMeApiEnv('api-staff-me-suspended-sub'));
    const closedApi = await startApi(staffMeApiEnv('api-staff-me-closed-sub'));

    try {
      const unknown = await requestJson(unknownApi.port, '/staff/me', 'api-staff-me-unknown', {
        authorization: `Bearer ${staffMeToken}`,
      });
      const suspended = await requestJson(
        suspendedApi.port,
        '/staff/me',
        'api-staff-me-suspended',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );
      const closed = await requestJson(closedApi.port, '/staff/me', 'api-staff-me-closed', {
        authorization: `Bearer ${staffMeToken}`,
      });

      assert.equal(unknown.statusCode, 403);
      assert.deepEqual(unknown.body, {
        error: 'staff_identity_not_found',
        request_id: 'api-staff-me-unknown',
      });
      assert.equal(suspended.statusCode, 403);
      assert.deepEqual(suspended.body, {
        error: 'staff_user_suspended',
        request_id: 'api-staff-me-suspended',
      });
      assert.equal(closed.statusCode, 403);
      assert.deepEqual(closed.body, {
        error: 'staff_user_closed',
        request_id: 'api-staff-me-closed',
      });
    } finally {
      unknownApi.apiProcess.kill();
      suspendedApi.apiProcess.kill();
      closedApi.apiProcess.kill();
      await cleanupStaffMeRows(client);
    }
  });
});

test('GET /staff/tenants returns only active tenant memberships for the staff user', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffTenantsRows(client);
    await seedStaffTenantsRows(client);

    const activeAApi = await startApi(staffMeApiEnv('api-staff-tenants-active-a-sub'));
    const activeBApi = await startApi(staffMeApiEnv('api-staff-tenants-active-b-sub'));
    const disabledApi = await startApi(staffMeApiEnv('api-staff-tenants-disabled-sub'));
    const suspendedTenantApi = await startApi(
      staffMeApiEnv('api-staff-tenants-suspended-tenant-sub'),
    );
    const noMembershipApi = await startApi(staffMeApiEnv('api-staff-tenants-no-membership-sub'));

    try {
      const activeA = await requestJson(activeAApi.port, '/staff/tenants', 'api-staff-tenants-a', {
        authorization: `Bearer ${staffMeToken}`,
      });
      const activeB = await requestJson(activeBApi.port, '/staff/tenants', 'api-staff-tenants-b', {
        authorization: `Bearer ${staffMeToken}`,
      });
      const disabled = await requestJson(
        disabledApi.port,
        '/staff/tenants',
        'api-staff-tenants-disabled',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );
      const suspendedTenant = await requestJson(
        suspendedTenantApi.port,
        '/staff/tenants',
        'api-staff-tenants-suspended-tenant',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );
      const noMembership = await requestJson(
        noMembershipApi.port,
        '/staff/tenants',
        'api-staff-tenants-none',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );

      assert.equal(activeA.statusCode, 200);
      assert.equal(activeA.body.requestId, 'api-staff-tenants-a');
      assert.deepEqual(
        activeA.body.tenants.map((tenant) => tenant.slug),
        ['tenant-a'],
      );
      assert.equal(activeA.body.tenants[0].companyName, 'Tenant A Auctioneers');
      assert.equal(activeA.body.tenants[0].role, 'auction_manager');
      assert.match(activeA.body.tenants[0].tenantId, /^[0-9a-f-]{36}$/);
      assert.match(activeA.body.tenants[0].membershipId, /^[0-9a-f-]{36}$/);

      assert.equal(activeB.statusCode, 200);
      assert.deepEqual(
        activeB.body.tenants.map((tenant) => tenant.slug),
        ['tenant-b'],
      );
      assert.equal(activeB.body.tenants[0].companyName, 'Tenant B Auctioneers');
      assert.equal(activeB.body.tenants[0].role, 'finance_staff');

      assert.equal(disabled.statusCode, 200);
      assert.deepEqual(disabled.body.tenants, []);

      assert.equal(suspendedTenant.statusCode, 200);
      assert.deepEqual(suspendedTenant.body.tenants, []);

      assert.equal(noMembership.statusCode, 200);
      assert.deepEqual(noMembership.body.tenants, []);

      assert.equal(JSON.stringify(activeA.body).includes('api-staff-tenants-active-a-sub'), false);
      assert.equal(JSON.stringify(activeA.body).includes(staffMeToken), false);
    } finally {
      activeAApi.apiProcess.kill();
      activeBApi.apiProcess.kill();
      disabledApi.apiProcess.kill();
      suspendedTenantApi.apiProcess.kill();
      noMembershipApi.apiProcess.kill();
      await cleanupStaffTenantsRows(client);
    }
  });
});

test('GET /staff/tenants rejects missing tokens and unknown staff identities', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffTenantsRows(client);
    await seedStaffTenantsRows(client);

    const missingTokenApi = await startApi(staffMeApiEnv('api-staff-tenants-active-a-sub'));
    const unknownIdentityApi = await startApi(staffMeApiEnv('api-staff-tenants-unknown-sub'));

    try {
      const missingToken = await requestJson(
        missingTokenApi.port,
        '/staff/tenants',
        'api-staff-tenants-missing-token',
      );
      const unknownIdentity = await requestJson(
        unknownIdentityApi.port,
        '/staff/tenants',
        'api-staff-tenants-unknown',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );

      assert.equal(missingToken.statusCode, 401);
      assert.deepEqual(missingToken.body, {
        error: 'staff_auth_missing',
        request_id: 'api-staff-tenants-missing-token',
      });

      assert.equal(unknownIdentity.statusCode, 403);
      assert.deepEqual(unknownIdentity.body, {
        error: 'staff_identity_not_found',
        request_id: 'api-staff-tenants-unknown',
      });
    } finally {
      missingTokenApi.apiProcess.kill();
      unknownIdentityApi.apiProcess.kill();
      await cleanupStaffTenantsRows(client);
    }
  });
});

test('GET /staff/tenants/{tenantId}/access-check returns safe authorized tenant context', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffTenantsRows(client);
    await seedStaffTenantsRows(client);
    const tenants = await staffTenantsTenantMap(client);
    const api = await startApi(staffMeApiEnv('api-staff-tenants-active-a-sub'));

    try {
      const response = await requestJson(
        api.port,
        `/staff/tenants/${tenants.get('tenant-a')}/access-check`,
        'api-staff-access-check-a',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );

      assert.equal(response.statusCode, 200);
      assert.deepEqual(
        {
          status: response.body.status,
          tenantId: response.body.tenantId,
          role: response.body.role,
          requestId: response.body.requestId,
        },
        {
          status: 'ok',
          tenantId: tenants.get('tenant-a'),
          role: 'auction_manager',
          requestId: 'api-staff-access-check-a',
        },
      );
      assert.match(response.body.membershipId, /^[0-9a-f-]{36}$/);
      assert.equal(JSON.stringify(response.body).includes('api-staff-tenants-active-a-sub'), false);
      assert.equal(JSON.stringify(response.body).includes(staffMeToken), false);

      const requestLog = await readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `GET /staff/tenants/${tenants.get('tenant-a')}/access-check` &&
          line.request_id === 'api-staff-access-check-a',
      );

      assert.equal(requestLog.result, 'ok');
      assert.equal(requestLog.status_code, 200);
      assert.equal(requestLog.error_code, null);
      assert.equal(JSON.stringify(requestLog).includes(staffMeToken), false);
    } finally {
      api.apiProcess.kill();
      await cleanupStaffTenantsRows(client);
    }
  });
});

test('GET /staff/tenants/{tenantId}/access-check rejects unsafe access paths', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffTenantsRows(client);
    await seedStaffTenantsRows(client);
    const tenants = await staffTenantsTenantMap(client);
    const activeAApi = await startApi(staffMeApiEnv('api-staff-tenants-active-a-sub'));
    const disabledApi = await startApi(staffMeApiEnv('api-staff-tenants-disabled-sub'));
    const noMembershipApi = await startApi(staffMeApiEnv('api-staff-tenants-no-membership-sub'));

    try {
      const deniedLogPromise = readJsonLine(
        activeAApi.apiProcess.stdout,
        activeAApi.apiProcess,
        activeAApi.stderrLines,
        (line) =>
          line.action === `GET /staff/tenants/${tenants.get('tenant-b')}/access-check` &&
          line.request_id === 'api-staff-access-check-cross-tenant',
      );
      const crossTenant = await requestJson(
        activeAApi.port,
        `/staff/tenants/${tenants.get('tenant-b')}/access-check`,
        'api-staff-access-check-cross-tenant',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );
      const rawBodyTenantId = await requestJsonWithBody(
        activeAApi.port,
        `/staff/tenants/${tenants.get('tenant-b')}/access-check`,
        'api-staff-access-check-raw-body-tenant-id',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
        {
          tenant_id: tenants.get('tenant-a'),
        },
      );
      const disabled = await requestJson(
        disabledApi.port,
        `/staff/tenants/${tenants.get('tenant-a')}/access-check`,
        'api-staff-access-check-disabled',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );
      const noMembership = await requestJson(
        noMembershipApi.port,
        `/staff/tenants/${tenants.get('tenant-a')}/access-check`,
        'api-staff-access-check-none',
        {
          authorization: `Bearer ${staffMeToken}`,
        },
      );
      const missingAuth = await requestJson(
        activeAApi.port,
        `/staff/tenants/${tenants.get('tenant-a')}/access-check`,
        'api-staff-access-check-missing-auth',
      );
      const invalidAuth = await requestJson(
        activeAApi.port,
        `/staff/tenants/${tenants.get('tenant-a')}/access-check`,
        'api-staff-access-check-invalid-auth',
        {
          authorization: `Bearer ${invalidStaffMeJwt}`,
        },
      );

      assert.equal(crossTenant.statusCode, 403);
      assert.deepEqual(crossTenant.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-access-check-cross-tenant',
      });
      assert.equal(rawBodyTenantId.statusCode, 403);
      assert.deepEqual(rawBodyTenantId.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-access-check-raw-body-tenant-id',
      });
      assert.equal(disabled.statusCode, 403);
      assert.deepEqual(disabled.body, {
        error: 'staff_tenant_membership_inactive',
        request_id: 'api-staff-access-check-disabled',
      });
      assert.equal(noMembership.statusCode, 403);
      assert.deepEqual(noMembership.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-access-check-none',
      });
      assert.equal(missingAuth.statusCode, 401);
      assert.deepEqual(missingAuth.body, {
        error: 'staff_auth_missing',
        request_id: 'api-staff-access-check-missing-auth',
      });
      assert.equal(invalidAuth.statusCode, 401);
      assert.deepEqual(invalidAuth.body, {
        error: 'staff_auth_invalid',
        request_id: 'api-staff-access-check-invalid-auth',
      });

      const deniedLog = await deniedLogPromise;

      assert.equal(deniedLog.result, 'ok');
      assert.equal(deniedLog.status_code, 403);
      assert.equal(deniedLog.error_code, 'staff_tenant_membership_not_found');
      assert.equal(JSON.stringify(deniedLog).includes(staffMeToken), false);
    } finally {
      activeAApi.apiProcess.kill();
      disabledApi.apiProcess.kill();
      noMembershipApi.apiProcess.kill();
      await cleanupStaffTenantsRows(client);
    }
  });
});

test('auctionpro_app runtime role cannot bypass staff membership RLS', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffTenantsRows(client);
    await seedStaffTenantsRows(client);
    const tenants = await staffTenantsTenantMap(client);

    try {
      await withApiDatabaseClient(async (appClient) => {
        const withoutContext = await appClient.query(
          'select count(*)::int as row_count from staff_memberships',
        );

        assert.equal(withoutContext.rows[0].row_count, 0);

        await appClient.query('begin');

        try {
          await setTenantContext(
            appClient,
            tenants.get('tenant-a'),
            'api-staff-membership-rls-runtime-role',
          );

          const tenantAContext = await appClient.query(
            `
            select u.email, sm.tenant_id::text as tenant_id
            from staff_memberships sm
            join users u on u.id = sm.user_id
            where u.email = any($1::citext[])
            order by u.email
            `,
            [staffTenantsEmails],
          );
          const explicitTenantBRead = await appClient.query(
            `
            select count(*)::int as row_count
            from staff_memberships
            where tenant_id = $1
            `,
            [tenants.get('tenant-b')],
          );

          assert.deepEqual(
            tenantAContext.rows.map((row) => ({
              email: row.email,
              tenantId: row.tenant_id,
            })),
            [
              {
                email: 'api-staff-tenants-active-a@example.test',
                tenantId: tenants.get('tenant-a'),
              },
              {
                email: 'api-staff-tenants-disabled@example.test',
                tenantId: tenants.get('tenant-a'),
              },
            ],
          );
          assert.equal(explicitTenantBRead.rows[0].row_count, 0);

          await appClient.query('commit');
        } catch (error) {
          await appClient.query('rollback');
          throw error;
        }
      });
    } finally {
      await cleanupStaffTenantsRows(client);
    }
  });
});

test('GET /debug/db-health returns safe database connectivity details in test mode', async () => {
  const api = await startApi({
    API_DATABASE_URL: apiDatabaseUrl,
  });

  try {
    const response = await requestJson(api.port, '/debug/db-health', 'api-db-health-test-request');

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      status: 'ok',
      database: 'connected',
      current_user: 'auctionpro_app',
      current_database: 'auctionpro',
      request_id: 'api-db-health-test-request',
    });

    const requestLog = await readJsonLine(
      api.apiProcess.stdout,
      api.apiProcess,
      api.stderrLines,
      (line) =>
        line.action === 'GET /debug/db-health' && line.request_id === 'api-db-health-test-request',
    );

    assert.equal(requestLog.result, 'ok');
    assert.equal(requestLog.status_code, 200);
    assert.equal(JSON.stringify(requestLog).includes('local_password'), false);
    assert.equal(JSON.stringify(response.body).includes('local_password'), false);
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /debug/tenant-test returns only records visible to the tenant slug', async () => {
  await withApiDatabaseClient(async (client) => {
    const tenants = await tenantIds(client);
    await cleanupTenantTestRecords(client, tenants);

    try {
      await insertTenantTestRecord(
        client,
        tenants['tenant-a'],
        'api-tenant-a-record',
        'api-tenant-insert-a',
      );
      await insertTenantTestRecord(
        client,
        tenants['tenant-b'],
        'api-tenant-b-record',
        'api-tenant-insert-b',
      );

      const api = await startApi({ API_DATABASE_URL: apiDatabaseUrl });

      try {
        const tenantAResponse = await requestJson(
          api.port,
          '/debug/tenant-test?tenantSlug=tenant-a',
          'api-tenant-test-a',
        );
        const tenantBResponse = await requestJson(
          api.port,
          '/debug/tenant-test?tenantSlug=tenant-b',
          'api-tenant-test-b',
        );

        assert.equal(tenantAResponse.statusCode, 200);
        assert.equal(tenantAResponse.body.tenant_slug, 'tenant-a');
        assert.equal(tenantAResponse.body.request_id, 'api-tenant-test-a');
        const tenantALabels = tenantAResponse.body.records.map((record) => record.label);
        assert.equal(tenantALabels.includes('api-tenant-a-record'), true);
        assert.equal(tenantALabels.includes('api-tenant-b-record'), false);

        assert.equal(tenantBResponse.statusCode, 200);
        assert.equal(tenantBResponse.body.tenant_slug, 'tenant-b');
        assert.equal(tenantBResponse.body.request_id, 'api-tenant-test-b');
        const tenantBLabels = tenantBResponse.body.records.map((record) => record.label);
        assert.equal(tenantBLabels.includes('api-tenant-b-record'), true);
        assert.equal(tenantBLabels.includes('api-tenant-a-record'), false);
      } finally {
        api.apiProcess.kill();
      }
    } finally {
      await cleanupTenantTestRecords(client, tenants);
    }
  });
});

test('GET /debug/tenant-test returns safe errors for invalid tenant debug requests', async () => {
  const api = await startApi({ API_DATABASE_URL: apiDatabaseUrl });

  try {
    const unknownSlug = await requestJson(
      api.port,
      '/debug/tenant-test?tenantSlug=unknown-tenant',
      'api-tenant-test-unknown',
    );
    const rawTenantId = await requestJson(
      api.port,
      '/debug/tenant-test?tenant_id=00000000-0000-4000-8000-000000000001',
      'api-tenant-test-raw-id',
    );

    assert.equal(unknownSlug.statusCode, 404);
    assert.deepEqual(unknownSlug.body, {
      error: 'not_found',
      request_id: 'api-tenant-test-unknown',
    });

    assert.equal(rawTenantId.statusCode, 400);
    assert.deepEqual(rawTenantId.body, {
      error: 'invalid_request',
      request_id: 'api-tenant-test-raw-id',
    });
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /debug/tenant-test fails closed outside local and test environments', async () => {
  const api = await startApi({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    API_DATABASE_URL: apiDatabaseUrl,
  });

  try {
    const response = await requestJson(
      api.port,
      '/debug/tenant-test?tenantSlug=tenant-a',
      'api-tenant-test-disabled',
    );

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.body, {
      error: 'not_found',
      request_id: 'api-tenant-test-disabled',
    });
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /debug/db-health returns safe error when database is unavailable', async () => {
  const api = await startApi({
    API_DATABASE_URL: '',
    DATABASE_URL: '',
  });

  try {
    const response = await requestJson(api.port, '/debug/db-health', 'api-db-unavailable-request');

    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.body, {
      error: 'database_unavailable',
      request_id: 'api-db-unavailable-request',
    });

    const requestLog = await readJsonLine(
      api.apiProcess.stdout,
      api.apiProcess,
      api.stderrLines,
      (line) =>
        line.action === 'GET /debug/db-health' && line.request_id === 'api-db-unavailable-request',
    );

    assert.equal(requestLog.result, 'error');
    assert.equal(requestLog.status_code, 503);
    assert.equal(JSON.stringify(requestLog).includes('postgres://'), false);
  } finally {
    api.apiProcess.kill();
  }
});

test('GET /debug/db-health fails closed outside local and test environments', async () => {
  const api = await startApi({
    APP_ENV: 'production',
    NODE_ENV: 'production',
    API_DATABASE_URL: '',
    DATABASE_URL: '',
  });

  try {
    const response = await requestJson(api.port, '/debug/db-health', 'api-db-disabled-request');

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.body, {
      error: 'not_found',
      request_id: 'api-db-disabled-request',
    });
  } finally {
    api.apiProcess.kill();
  }
});
