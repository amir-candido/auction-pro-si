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
const staffAuctionUserPoolId = 'api-staff-auctions-pool';
const staffAuctionAppClientId = 'api-staff-auctions-client';
const staffAuctionToken = 'api-staff-auctions-token';
const invalidStaffAuctionJwt = `${Buffer.from(JSON.stringify({ alg: 'HS256' })).toString(
  'base64url',
)}.${Buffer.from(JSON.stringify({ sub: 'api-staff-auctions-active-a-sub' })).toString(
  'base64url',
)}.sig`;
const staffAuctionEmails = [
  'api-staff-auctions-active-a@example.test',
  'api-staff-auctions-disabled@example.test',
  'api-staff-auctions-none@example.test',
  'api-staff-auctions-suspended@example.test',
];
const testAuctionTitles = [
  'API Staff Auction A',
  'API Staff Auction Body Tenant Ignored',
  'API Staff Auction B',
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff auction API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffAuctionRows(client) {
  const tenants = await tenantMap(client);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-auctions-cleanup-${slug}`);
      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and action in ('auction.created', 'auction.settlement_configuration_initialized')
          and request_id like 'api-staff-auctions-%'
        `,
        [tenantId],
      );
      await client.query(
        `
        delete from auction_settlement_configurations
        where tenant_id = $1
          and auction_id in (
            select id from auctions
            where tenant_id = $1 and title = any($2::text[]) and status = 'draft'
          )
          and frozen_at is null
        `,
        [tenantId, testAuctionTitles],
      );
      await client.query(
        `
        delete from auctions
        where tenant_id = $1
          and title = any($2::text[])
          and status = 'draft'
        `,
        [tenantId, testAuctionTitles],
      );
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    }
  }

  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffAuctionEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  if (userIds.length > 0) {
    for (const [slug, tenantId] of tenants) {
      await client.query('begin');

      try {
        await setTenantContext(client, tenantId, `api-staff-auctions-membership-cleanup-${slug}`);
        await client.query('delete from staff_memberships where user_id = any($1::uuid[])', [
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
    [staffAuctionEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [staffAuctionEmails]);
}

async function seedStaffAuctionRows(client) {
  const tenants = await tenantMap(client);
  const activeAUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-auctions-active-a-sub',
    email: 'api-staff-auctions-active-a@example.test',
    status: 'active',
  });
  const disabledUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-auctions-disabled-sub',
    email: 'api-staff-auctions-disabled@example.test',
    status: 'active',
  });

  await insertStaffUser(client, {
    cognitoSub: 'api-staff-auctions-none-sub',
    email: 'api-staff-auctions-none@example.test',
    status: 'active',
  });
  await insertStaffUser(client, {
    cognitoSub: 'api-staff-auctions-suspended-sub',
    email: 'api-staff-auctions-suspended@example.test',
    status: 'suspended',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), activeAUserId, {
    role: 'auction_manager',
    status: 'active',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), disabledUserId, {
    role: 'auction_manager',
    status: 'disabled',
  });

  return tenants;
}

async function insertStaffUser(client, fixture) {
  const userResult = await client.query(
    `
    insert into users (email, status)
    values ($1, $2)
    returning id
    `,
    [fixture.email, fixture.status],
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
    [userResult.rows[0].id, staffAuctionUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return userResult.rows[0].id;
}

async function insertStaffMembership(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-auctions-membership-${userId}`);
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

function staffAuctionApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    STAFF_COGNITO_APP_CLIENT_ID: staffAuctionAppClientId,
    STAFF_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${staffAuctionUserPoolId}`,
    STAFF_COGNITO_USER_POOL_ID: staffAuctionUserPoolId,
    STAFF_AUTH_TEST_BEARER_TOKEN: staffAuctionToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: cognitoSub,
    STAFF_AUTH_TEST_EMAIL: 'staff-auctions-token-email@example.test',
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

function auctionBody(overrides = {}) {
  return {
    title: 'API Staff Auction A',
    description: 'A draft staff auction created through the API.',
    timezone: 'America/Edmonton',
    currency: 'CAD',
    bidding_opens_at: '2026-08-01T16:00:00.000Z',
    bidding_closes_at: '2026-08-02T16:00:00.000Z',
    ...overrides,
  };
}

test('staff auction API creates, lists, reads, and audits draft auctions for the selected tenant', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffAuctionRows(client);
    const tenants = await seedStaffAuctionRows(client);
    const api = await startApi(staffAuctionApiEnv('api-staff-auctions-active-a-sub'));

    try {
      const createLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `POST /staff/tenants/${tenants.get('tenant-a')}/auctions` &&
          line.request_id === 'api-staff-auctions-create-a',
      );
      const createResponse = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-create-a',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
        auctionBody({
          tenant_id: tenants.get('tenant-b'),
          title: 'API Staff Auction Body Tenant Ignored',
          trailing_close_enabled: true,
          trailing_close_trigger_seconds: 90,
          trailing_close_extension_seconds: 60,
          trailing_close_max_extensions: 4,
        }),
      );

      assert.equal(createResponse.statusCode, 201);
      assert.equal(createResponse.body.requestId, 'api-staff-auctions-create-a');
      assert.equal(createResponse.body.auction.tenantId, tenants.get('tenant-a'));
      assert.equal(createResponse.body.auction.title, 'API Staff Auction Body Tenant Ignored');
      assert.equal(createResponse.body.auction.status, 'draft');
      assert.equal(createResponse.body.auction.currency, 'CAD');
      assert.equal(createResponse.body.auction.timezone, 'America/Edmonton');
      assert.equal(createResponse.body.auction.biddingOpensAt, '2026-08-01T16:00:00.000Z');
      assert.equal(createResponse.body.auction.effectiveCloseAt, '2026-08-02T16:00:00.000Z');
      assert.deepEqual(createResponse.body.auction.trailingClose, {
        enabled: true,
        extensionSeconds: 60,
        maxExtensions: 4,
        triggerSeconds: 90,
      });
      assert.match(createResponse.body.auction.auctionId, /^[0-9a-f-]{36}$/);
      assert.deepEqual(Object.keys(createResponse.body.auction).sort(), [
        'auctionId',
        'biddingClosesAt',
        'biddingOpensAt',
        'createdAt',
        'currency',
        'description',
        'effectiveCloseAt',
        'status',
        'tenantId',
        'timezone',
        'title',
        'trailingClose',
        'updatedAt',
      ]);
      assert.equal(JSON.stringify(createResponse.body).includes(staffAuctionToken), false);
      assert.equal(
        JSON.stringify(createResponse.body).includes('api-staff-auctions-active-a-sub'),
        false,
      );

      const createLog = await createLogPromise;
      assert.equal(createLog.result, 'ok');
      assert.equal(createLog.status_code, 201);
      assert.equal(createLog.error_code, null);
      assert.equal(JSON.stringify(createLog).includes(staffAuctionToken), false);

      const listResponse = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-list-a',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
      );

      assert.equal(listResponse.statusCode, 200);
      assert.equal(
        listResponse.body.auctions.some(
          (auction) => auction.auctionId === createResponse.body.auction.auctionId,
        ),
        true,
      );
      assert.equal(
        listResponse.body.auctions.some((auction) => auction.tenantId !== tenants.get('tenant-a')),
        false,
      );

      const readResponse = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions/${createResponse.body.auction.auctionId}`,
        'api-staff-auctions-read-a',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
      );

      assert.equal(readResponse.statusCode, 200);
      assert.deepEqual(readResponse.body.auction, createResponse.body.auction);

      await client.query('begin');

      try {
        await setTenantContext(client, tenants.get('tenant-a'), 'api-staff-auctions-audit-read');
        const auditRows = await client.query(
          `
          select action, auction_id::text as auction_id, actor_type, request_id, after_state
          from audit_events
          where tenant_id = $1
            and request_id = $2
          `,
          [tenants.get('tenant-a'), 'api-staff-auctions-create-a'],
        );

        assert.deepEqual(auditRows.rows.map((row) => row.action).sort(), [
          'auction.created',
          'auction.settlement_configuration_initialized',
        ]);
        const configurationAudit = auditRows.rows.find(
          (row) => row.action === 'auction.settlement_configuration_initialized',
        );
        assert.equal(configurationAudit.actor_type, 'staff_user');
        assert.equal(configurationAudit.auction_id, createResponse.body.auction.auctionId);
        assert.equal(configurationAudit.request_id, 'api-staff-auctions-create-a');
        assert.deepEqual(
          auditRows.rows.filter((row) => row.action === 'auction.created'),
          [
            {
              action: 'auction.created',
              actor_type: 'staff_user',
              after_state: {
                auction_id: createResponse.body.auction.auctionId,
                status: 'draft',
                title: 'API Staff Auction Body Tenant Ignored',
                trailingClose: {
                  enabled: true,
                  extensionSeconds: 60,
                  maxExtensions: 4,
                  triggerSeconds: 90,
                },
              },
              auction_id: createResponse.body.auction.auctionId,
              request_id: 'api-staff-auctions-create-a',
            },
          ],
        );

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupStaffAuctionRows(client);
    }
  });
});

test('staff auction API rejects invalid input and unsafe authorization paths', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffAuctionRows(client);
    const tenants = await seedStaffAuctionRows(client);
    const activeAApi = await startApi(staffAuctionApiEnv('api-staff-auctions-active-a-sub'));
    const disabledApi = await startApi(staffAuctionApiEnv('api-staff-auctions-disabled-sub'));
    const noMembershipApi = await startApi(staffAuctionApiEnv('api-staff-auctions-none-sub'));
    const suspendedApi = await startApi(staffAuctionApiEnv('api-staff-auctions-suspended-sub'));

    try {
      const invalidInput = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-invalid-input',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
        auctionBody({
          bidding_closes_at: '2026-08-01T15:59:59.000Z',
          currency: 'cad',
          timezone: 'Not/AZone',
          title: ' ',
        }),
      );
      const missingAuth = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-missing-auth',
        {},
        auctionBody(),
      );
      const invalidAuth = await requestJson(
        activeAApi.port,
        'GET',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-invalid-auth',
        {
          authorization: `Bearer ${invalidStaffAuctionJwt}`,
        },
      );
      const suspendedStaff = await requestJson(
        suspendedApi.port,
        'GET',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-suspended-staff',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
      );
      const disabledMembership = await requestJson(
        disabledApi.port,
        'POST',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-disabled',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
        auctionBody(),
      );
      const noMembership = await requestJson(
        noMembershipApi.port,
        'POST',
        `/staff/tenants/${tenants.get('tenant-a')}/auctions`,
        'api-staff-auctions-no-membership',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
        auctionBody(),
      );
      const crossTenant = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenants.get('tenant-b')}/auctions`,
        'api-staff-auctions-cross-tenant',
        {
          authorization: `Bearer ${staffAuctionToken}`,
        },
        auctionBody({
          tenant_id: tenants.get('tenant-a'),
        }),
      );

      assert.equal(invalidInput.statusCode, 400);
      assert.deepEqual(invalidInput.body, {
        error: 'invalid_auction_input',
        request_id: 'api-staff-auctions-invalid-input',
      });
      assert.equal(missingAuth.statusCode, 401);
      assert.deepEqual(missingAuth.body, {
        error: 'staff_auth_missing',
        request_id: 'api-staff-auctions-missing-auth',
      });
      assert.equal(invalidAuth.statusCode, 401);
      assert.deepEqual(invalidAuth.body, {
        error: 'staff_auth_invalid',
        request_id: 'api-staff-auctions-invalid-auth',
      });
      assert.equal(suspendedStaff.statusCode, 403);
      assert.deepEqual(suspendedStaff.body, {
        error: 'staff_user_suspended',
        request_id: 'api-staff-auctions-suspended-staff',
      });
      assert.equal(disabledMembership.statusCode, 403);
      assert.deepEqual(disabledMembership.body, {
        error: 'staff_tenant_membership_inactive',
        request_id: 'api-staff-auctions-disabled',
      });
      assert.equal(noMembership.statusCode, 403);
      assert.deepEqual(noMembership.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-auctions-no-membership',
      });
      assert.equal(crossTenant.statusCode, 403);
      assert.deepEqual(crossTenant.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-auctions-cross-tenant',
      });
      assert.equal(JSON.stringify(invalidInput.body).includes(staffAuctionToken), false);
      for (const tenantId of tenants.values()) {
        await client.query('begin');
        try {
          await setTenantContext(client, tenantId, 'api-staff-auctions-negative-count');
          const result = await client.query(`select
            (select count(*)::int from auctions where tenant_id = $1 and title = any($2::text[])) as auctions,
            (select count(*)::int from auction_settlement_configurations where tenant_id = $1 and auction_id in (select id from auctions where tenant_id = $1 and title = any($2::text[]))) as configurations,
            (select count(*)::int from audit_events where tenant_id = $1 and request_id like 'api-staff-auctions-%') as audits`, [tenantId, testAuctionTitles]);
          assert.deepEqual(result.rows[0], { auctions: 0, configurations: 0, audits: 0 });
          await client.query('commit');
        } catch (error) {
          await client.query('rollback');
          throw error;
        }
      }
    } finally {
      activeAApi.apiProcess.kill();
      disabledApi.apiProcess.kill();
      noMembershipApi.apiProcess.kill();
      suspendedApi.apiProcess.kill();
      await cleanupStaffAuctionRows(client);
    }
  });
});


test('draft auction creation enforces the approved staff roles before any write', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffAuctionRows(client);
    const tenants = await seedStaffAuctionRows(client);
    const tenantId = tenants.get('tenant-a');
    const api = await startApi(staffAuctionApiEnv('api-staff-auctions-active-a-sub'));
    async function setRole(role) {
      await client.query('begin');
      try {
        await setTenantContext(client, tenantId, 'api-staff-auctions-role-fixture');
        const result = await client.query(
          `update staff_memberships set role = $1 where tenant_id = $2 and user_id =
            (select id from users where email = 'api-staff-auctions-active-a@example.test')`,
          [role, tenantId],
        );
        assert.equal(result.rowCount, 1);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    }
    async function counts() {
      await client.query('begin');
      try {
        await setTenantContext(client, tenantId, 'api-staff-auctions-role-count');
        const result = await client.query(`select
          (select count(*)::int from auctions where tenant_id = $1) as auctions,
          (select count(*)::int from auction_settlement_configurations where tenant_id = $1) as configurations,
          (select count(*)::int from audit_events where tenant_id = $1) as audits`, [tenantId]);
        await client.query('commit');
        return result.rows[0];
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    }
    try {
      for (const role of ['finance_staff', 'support_operator']) {
        await setRole(role);
        const before = await counts();
        const response = await requestJson(api.port, 'POST', `/staff/tenants/${tenantId}/auctions`,
          `api-staff-auctions-denied-${role}`, { authorization: `Bearer ${staffAuctionToken}` }, auctionBody());
        assert.equal(response.statusCode, 403);
        assert.deepEqual(response.body, { error: 'staff_auction_create_forbidden', request_id: `api-staff-auctions-denied-${role}` });
        assert.deepEqual(await counts(), before);
      }
      for (const role of ['account_owner', 'auction_manager']) {
        await setRole(role);
        const before = await counts();
        const response = await requestJson(api.port, 'POST', `/staff/tenants/${tenantId}/auctions`,
          `api-staff-auctions-allowed-${role}`, { authorization: `Bearer ${staffAuctionToken}` }, auctionBody());
        assert.equal(response.statusCode, 201);
        assert.equal(response.body.auction.status, 'draft');
        assert.deepEqual(await counts(), { auctions: before.auctions + 1, configurations: before.configurations + 1, audits: before.audits + 2 });
      }
      const { createStaffAuction } = await import('../src/staff-auctions.ts');
      const user = await client.query("select id::text from users where email = 'api-staff-auctions-active-a@example.test'");
      const beforeRollback = await counts();
      const appClient = new Client({ connectionString: apiDatabaseUrl });
      await appClient.connect();
      try {
        await appClient.query('begin');
        await appClient.query(`select set_config('app.current_tenant_id', $1, true),
          set_config('app.current_actor_type', 'staff_user', true),
          set_config('app.current_actor_user_id', $2, true),
          set_config('app.current_request_id', 'api-staff-auctions-injected-failure', true)`, [tenantId, user.rows[0].id]);
        await assert.rejects(async () => {
          await createStaffAuction(appClient, { tenantId, userId: user.rows[0].id, requestId: 'api-staff-auctions-injected-failure', role: 'auction_manager' }, {
            title: 'API Staff Auction B', description: null, timezone: 'America/Edmonton', currency: 'CAD',
            biddingOpensAt: '2026-08-01T16:00:00.000Z', biddingClosesAt: '2026-08-02T16:00:00.000Z',
            trailingClose: { enabled: false, triggerSeconds: 120, extensionSeconds: 120, maxExtensions: null },
          });
          throw new Error('injected failure');
        }, /injected failure/);
        await appClient.query('rollback');
      } finally {
        await appClient.end();
      }
      assert.deepEqual(await counts(), beforeRollback);
    } finally {
      api.apiProcess.kill();
      await cleanupStaffAuctionRows(client);
    }
  });
});
