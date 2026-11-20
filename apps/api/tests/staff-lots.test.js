import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { createStaffLot, parseCreateStaffLotInput } from '../src/staff-lots.ts';
import { importStaffBulkLots } from '../src/staff-lot-import.ts';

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
const staffLotUserPoolId = 'api-staff-lots-pool';
const staffLotAppClientId = 'api-staff-lots-client';
const staffLotToken = 'api-staff-lots-token';
const staffLotEmails = ['api-staff-lots-active-a@example.test', 'api-staff-lots-none@example.test'];
const testAuctionTitles = ['API Staff Lot Auction A', 'API Staff Lot Auction B'];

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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff lot API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffLotRows(client) {
  const tenants = await tenantMap(client);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-lots-cleanup-${slug}`);
      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and request_id like 'api-staff-lots-%'
        `,
        [tenantId],
      );
      await client.query(
        `
        delete from lots
        where tenant_id = $1
          and auction_id in (
            select id
            from auctions
            where tenant_id = $1
              and title = any($2::text[])
          )
        `,
        [tenantId, testAuctionTitles],
      );
      await client.query(
        `
        delete from auctions
        where tenant_id = $1
          and title = any($2::text[])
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
    [staffLotEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  if (userIds.length > 0) {
    for (const [slug, tenantId] of tenants) {
      await client.query('begin');

      try {
        await setTenantContext(client, tenantId, `api-staff-lots-membership-cleanup-${slug}`);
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
    [staffLotEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [staffLotEmails]);
}

async function seedStaffLotRows(client) {
  const tenants = await tenantMap(client);
  const activeAUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-lots-active-a-sub',
    email: 'api-staff-lots-active-a@example.test',
  });

  await insertStaffUser(client, {
    cognitoSub: 'api-staff-lots-none-sub',
    email: 'api-staff-lots-none@example.test',
  });
  await insertStaffMembership(client, tenants.get('tenant-a'), activeAUserId, {
    role: 'auction_manager',
    status: 'active',
  });

  const auctionAId = await insertAuction(client, tenants.get('tenant-a'), activeAUserId, {
    title: 'API Staff Lot Auction A',
  });
  const auctionBId = await insertAuction(client, tenants.get('tenant-b'), activeAUserId, {
    title: 'API Staff Lot Auction B',
  });

  return {
    auctionAId,
    auctionBId,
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
    [userResult.rows[0].id, staffLotUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return userResult.rows[0].id;
}

async function insertStaffMembership(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-lots-membership-${userId}`);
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

async function insertAuction(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-lots-auction-${fixture.title}`, userId);
    const result = await client.query(
      `
      insert into auctions (
        tenant_id,
        title,
        timezone,
        currency,
        bidding_opens_at,
        bidding_closes_at,
        created_by_user_id,
        updated_by_user_id
      )
      values ($1, $2, 'America/Edmonton', 'CAD', $3, $4, $5, $5)
      returning id::text
      `,
      [tenantId, fixture.title, '2026-08-01T16:00:00.000Z', '2026-08-02T16:00:00.000Z', userId],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function staffLotApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    STAFF_COGNITO_APP_CLIENT_ID: staffLotAppClientId,
    STAFF_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${staffLotUserPoolId}`,
    STAFF_COGNITO_USER_POOL_ID: staffLotUserPoolId,
    STAFF_AUTH_TEST_BEARER_TOKEN: staffLotToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: cognitoSub,
    STAFF_AUTH_TEST_EMAIL: 'staff-lots-token-email@example.test',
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

function lotBody(overrides = {}) {
  return {
    lot_number: '1',
    title: 'Compact Tractor',
    description: 'A clean compact tractor.',
    category: 'Equipment',
    opening_bid_amount: '100.00',
    minimum_bid_increment: '10.00',
    scheduled_close_at: '2026-08-02T16:00:00.000Z',
    effective_close_at: '2026-08-02T16:00:00.000Z',
    ...overrides,
  };
}

function bulkLotCsv(rows) {
  return [
    'lot_number,title,opening_bid_amount,minimum_bid_increment,scheduled_close_at,effective_close_at,description,category',
    ...rows,
  ].join('\n');
}

test('staff lot API creates, lists, and audits draft lots under a selected-tenant auction', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenantAId = fixtures.tenants.get('tenant-a');
    const tenantBId = fixtures.tenants.get('tenant-b');
    const api = await startApi(staffLotApiEnv('api-staff-lots-active-a-sub'));

    try {
      const createLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `POST /staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots` &&
          line.request_id === 'api-staff-lots-create-a',
      );
      const createResponse = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-create-a',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
        lotBody({
          auction_id: fixtures.auctionBId,
          tenant_id: tenantBId,
        }),
      );

      assert.equal(createResponse.statusCode, 201);
      assert.equal(createResponse.body.requestId, 'api-staff-lots-create-a');
      assert.equal(createResponse.body.lot.tenantId, tenantAId);
      assert.equal(createResponse.body.lot.auctionId, fixtures.auctionAId);
      assert.equal(createResponse.body.lot.lotNumber, '1');
      assert.equal(createResponse.body.lot.title, 'Compact Tractor');
      assert.equal(createResponse.body.lot.openingBidAmount, '100.00');
      assert.equal(createResponse.body.lot.minimumBidIncrement, '10.00');
      assert.equal(createResponse.body.lot.status, 'draft');
      assert.match(createResponse.body.lot.lotId, /^[0-9a-f-]{36}$/);
      assert.deepEqual(Object.keys(createResponse.body.lot).sort(), [
        'auctionId',
        'category',
        'createdAt',
        'description',
        'editVersion',
        'effectiveCloseAt',
        'lotId',
        'lotNumber',
        'minimumBidIncrement',
        'openingBidAmount',
        'scheduledCloseAt',
        'status',
        'tenantId',
        'title',
        'updatedAt',
      ]);
      assert.equal(JSON.stringify(createResponse.body).includes(staffLotToken), false);
      assert.equal(
        JSON.stringify(createResponse.body).includes('api-staff-lots-active-a-sub'),
        false,
      );

      const createLog = await createLogPromise;
      assert.equal(createLog.result, 'ok');
      assert.equal(createLog.status_code, 201);
      assert.equal(createLog.error_code, null);
      assert.equal(JSON.stringify(createLog).includes(staffLotToken), false);

      const listResponse = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-list-a',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
      );

      assert.equal(listResponse.statusCode, 200);
      assert.deepEqual(listResponse.body.lots, [createResponse.body.lot]);

      const lotPath = `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots/${createResponse.body.lot.lotId}`;
      const editResponse = await requestJson(api.port, 'PUT', lotPath, 'api-staff-lots-edit', { authorization: `Bearer ${staffLotToken}` }, lotBody({ title: 'Edited tractor', expectedVersion: createResponse.body.lot.editVersion }));
      assert.equal(editResponse.statusCode, 200);
      const staleResponse = await requestJson(api.port, 'PUT', lotPath, 'api-staff-lots-stale', { authorization: `Bearer ${staffLotToken}` }, lotBody({ title: 'Stale change', expectedVersion: createResponse.body.lot.editVersion }));
      assert.equal(staleResponse.statusCode, 409);
      const auctionPath = `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}`;
      const auctionRead = await requestJson(api.port, 'GET', auctionPath, 'api-auction-read', { authorization: `Bearer ${staffLotToken}` });
      const auctionEdit = await requestJson(api.port, 'PUT', auctionPath, 'api-staff-lots-auction-edit', { authorization: `Bearer ${staffLotToken}` }, { expectedVersion: auctionRead.body.auction.editVersion, title: 'API Staff Lot Auction A', description: 'Edited description', currency: 'CAD', timezone: 'UTC', bidding_opens_at: '2027-01-01T12:00:00Z', bidding_closes_at: '2027-01-02T12:00:00Z' });
      assert.equal(auctionEdit.statusCode, 200);

      await client.query('begin');

      try {
        await setTenantContext(client, tenantAId, 'api-staff-lots-audit-read');
        const auditRows = await client.query(
          `
          select action, auction_id::text as auction_id, lot_id::text as lot_id, actor_type, request_id, after_state
          from audit_events
          where tenant_id = $1
            and request_id = $2
          `,
          [tenantAId, 'api-staff-lots-create-a'],
        );

        assert.deepEqual(auditRows.rows, [
          {
            action: 'lot.created',
            actor_type: 'staff_user',
            after_state: {
              auction_id: fixtures.auctionAId,
              lot_id: createResponse.body.lot.lotId,
              lot_number: '1',
              status: 'draft',
              title: 'Compact Tractor',
            },
            auction_id: fixtures.auctionAId,
            lot_id: createResponse.body.lot.lotId,
            request_id: 'api-staff-lots-create-a',
          },
        ]);

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupStaffLotRows(client);
    }
  });
});

test('staff lot API rejects invalid input, duplicate numbers, missing auth, and unsafe tenant paths', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenantAId = fixtures.tenants.get('tenant-a');
    const tenantBId = fixtures.tenants.get('tenant-b');
    const activeAApi = await startApi(staffLotApiEnv('api-staff-lots-active-a-sub'));
    const noMembershipApi = await startApi(staffLotApiEnv('api-staff-lots-none-sub'));

    try {
      const first = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-duplicate-seed',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
        lotBody(),
      );
      const duplicate = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-duplicate',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
        lotBody({
          title: 'Duplicate Compact Tractor',
        }),
      );
      const invalidInput = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-invalid-input',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
        lotBody({
          effective_close_at: '2026-08-02T15:59:59.000Z',
          lot_number: ' ',
          minimum_bid_increment: '0.00',
          opening_bid_amount: '-1.00',
          title: '',
        }),
      );
      const numericAmountInput = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-numeric-amount',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
        lotBody({
          opening_bid_amount: 100,
          minimum_bid_increment: 10,
        }),
      );
      const missingAuth = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-missing-auth',
        {},
        lotBody({
          lot_number: '2',
        }),
      );
      const noMembership = await requestJson(
        noMembershipApi.port,
        'GET',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots`,
        'api-staff-lots-no-membership',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
      );
      const crossTenantAuction = await requestJson(
        activeAApi.port,
        'POST',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionBId}/lots`,
        'api-staff-lots-cross-tenant-auction',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
        lotBody({
          lot_number: '3',
          tenant_id: tenantAId,
        }),
      );
      const crossTenantAuctionList = await requestJson(
        activeAApi.port,
        'GET',
        `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionBId}/lots`,
        'api-staff-lots-cross-tenant-auction-list',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
      );
      const crossTenantSelection = await requestJson(
        activeAApi.port,
        'GET',
        `/staff/tenants/${tenantBId}/auctions/${fixtures.auctionBId}/lots`,
        'api-staff-lots-cross-tenant-selection',
        {
          authorization: `Bearer ${staffLotToken}`,
        },
      );

      assert.equal(first.statusCode, 201);
      assert.equal(duplicate.statusCode, 409);
      assert.deepEqual(duplicate.body, {
        error: 'duplicate_lot_number',
        request_id: 'api-staff-lots-duplicate',
      });
      assert.equal(invalidInput.statusCode, 400);
      assert.deepEqual(invalidInput.body, {
        error: 'invalid_lot_input',
        request_id: 'api-staff-lots-invalid-input',
      });
      assert.equal(numericAmountInput.statusCode, 400);
      assert.deepEqual(numericAmountInput.body, {
        error: 'invalid_lot_input',
        request_id: 'api-staff-lots-numeric-amount',
      });
      assert.equal(missingAuth.statusCode, 401);
      assert.deepEqual(missingAuth.body, {
        error: 'staff_auth_missing',
        request_id: 'api-staff-lots-missing-auth',
      });
      assert.equal(noMembership.statusCode, 403);
      assert.deepEqual(noMembership.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-lots-no-membership',
      });
      assert.equal(crossTenantAuction.statusCode, 404);
      assert.deepEqual(crossTenantAuction.body, {
        error: 'auction_not_found',
        request_id: 'api-staff-lots-cross-tenant-auction',
      });
      assert.equal(crossTenantAuctionList.statusCode, 404);
      assert.deepEqual(crossTenantAuctionList.body, {
        error: 'auction_not_found',
        request_id: 'api-staff-lots-cross-tenant-auction-list',
      });
      assert.equal(crossTenantSelection.statusCode, 403);
      assert.deepEqual(crossTenantSelection.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-lots-cross-tenant-selection',
      });
      assert.equal(JSON.stringify(invalidInput.body).includes(staffLotToken), false);
    } finally {
      activeAApi.apiProcess.kill();
      noMembershipApi.apiProcess.kill();
      await cleanupStaffLotRows(client);
    }
  });
});

test('staff bulk lot import validates and atomically creates selected-tenant draft lots', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenantAId = fixtures.tenants.get('tenant-a');
    const tenantBId = fixtures.tenants.get('tenant-b');
    const api = await startApi(staffLotApiEnv('api-staff-lots-active-a-sub'));
    const path = `/staff/tenants/${tenantAId}/auctions/${fixtures.auctionAId}/lots/bulk-import`;
    const csv = bulkLotCsv([
      '101,Import one,100.00,5.00,2026-08-02T16:00:00.000Z,2026-08-02T16:00:00.000Z,,Equipment',
      '102,Import two,200.00,10.00,2026-08-02T16:00:00.000Z,2026-08-02T16:00:00.000Z,Second lot,',
    ]);

    try {
      const validation = await requestJson(
        api.port,
        'POST',
        path,
        'api-staff-lots-bulk-validate',
        { authorization: `Bearer ${staffLotToken}` },
        { csv, mode: 'validate' },
      );
      assert.equal(validation.statusCode, 200);
      assert.deepEqual(validation.body.import, {
        errors: [],
        mode: 'validate',
        rowCount: 2,
      });

      const importResponse = await requestJson(
        api.port,
        'POST',
        path,
        'api-staff-lots-bulk-import',
        { authorization: `Bearer ${staffLotToken}` },
        { csv, mode: 'import' },
      );
      assert.equal(importResponse.statusCode, 201);
      assert.deepEqual(importResponse.body.import, {
        errors: [],
        mode: 'import',
        rowCount: 2,
      });

      const invalid = await requestJson(
        api.port,
        'POST',
        path,
        'api-staff-lots-bulk-existing-duplicate',
        { authorization: `Bearer ${staffLotToken}` },
        {
          csv: bulkLotCsv([
            '101,Existing lot,1.00,1.00,2026-08-02T16:00:00.000Z,2026-08-02T16:00:00.000Z,,',
            '103,Should not import,1.00,1.00,2026-08-02T16:00:00.000Z,2026-08-02T16:00:00.000Z,,',
          ]),
          mode: 'import',
        },
      );
      assert.equal(invalid.statusCode, 422);
      assert.deepEqual(invalid.body.import, {
        errors: [{ code: 'duplicate_lot_number', fields: ['lot_number'], line: 2 }],
        mode: 'import',
        rowCount: 2,
      });

      const crossTenant = await requestJson(
        api.port,
        'POST',
        `/staff/tenants/${tenantBId}/auctions/${fixtures.auctionBId}/lots/bulk-import`,
        'api-staff-lots-bulk-cross-tenant',
        { authorization: `Bearer ${staffLotToken}` },
        { csv, mode: 'import' },
      );
      assert.equal(crossTenant.statusCode, 403);
      assert.deepEqual(crossTenant.body, {
        error: 'staff_tenant_membership_not_found',
        request_id: 'api-staff-lots-bulk-cross-tenant',
      });

      await client.query('begin');

      try {
        await setTenantContext(client, tenantAId, 'api-staff-lots-bulk-read');
        const lots = await client.query(
          'select lot_number, status from lots where tenant_id = $1 and auction_id = $2 order by lot_number',
          [tenantAId, fixtures.auctionAId],
        );
        assert.deepEqual(lots.rows, [
          { lot_number: '101', status: 'draft' },
          { lot_number: '102', status: 'draft' },
        ]);
        const auditRows = await client.query(
          `
          select action, metadata
          from audit_events
          where tenant_id = $1 and request_id = $2
          order by action
          `,
          [tenantAId, 'api-staff-lots-bulk-import'],
        );
        assert.deepEqual(auditRows.rows, [
          {
            action: 'lot.bulk_import_completed',
            metadata: { created_count: 2, error_code_counts: {}, row_count: 2 },
          },
          {
            action: 'lot.bulk_import_requested',
            metadata: { created_count: 0, error_code_counts: {}, row_count: 2 },
          },
          { action: 'lot.created', metadata: null },
          { action: 'lot.created', metadata: null },
        ]);
        const rejectedAuditRows = await client.query(
          `
          select action, metadata
          from audit_events
          where tenant_id = $1 and request_id = $2
          order by action
          `,
          [tenantAId, 'api-staff-lots-bulk-existing-duplicate'],
        );
        assert.deepEqual(rejectedAuditRows.rows, [
          {
            action: 'lot.bulk_import_failed',
            metadata: {
              created_count: 0,
              error_code_counts: { duplicate_lot_number: 1 },
              row_count: 2,
            },
          },
          {
            action: 'lot.bulk_import_requested',
            metadata: {
              created_count: 0,
              error_code_counts: { duplicate_lot_number: 1 },
              row_count: 2,
            },
          },
        ]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupStaffLotRows(client);
    }
  });
});

test('lot creation and bulk import enforce role and auction state without denied writes', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenant = fixtures.tenants.get('tenant-a');
    const path = `/staff/tenants/${tenant}/auctions/${fixtures.auctionAId}/lots`;
    const headers = { authorization: `Bearer ${staffLotToken}` };
    const csv = bulkLotCsv(['200,Test,100,5,2026-08-02T16:00:00Z,2026-08-02T16:00:00Z,,']);
    const api = await startApi(staffLotApiEnv('api-staff-lots-active-a-sub'));
    try {
      for (const role of ['finance_staff', 'support_operator', 'account_owner', 'auction_manager']) {
        await client.query('begin');
        await setTenantContext(client, tenant, 'api-staff-lots-role-update');
        await client.query(`update staff_memberships set role = $1 where tenant_id = $2 and user_id =
          (select id from users where email = $3)`, [role, tenant, staffLotEmails[0]]);
        await client.query('commit');
        const allowed = role === 'account_owner' || role === 'auction_manager';
        const one = await requestJson(api.port, 'POST', path, `api-staff-lots-role-${role}`,
          headers, lotBody({ lot_number: `single-${role}` }));
        assert.equal(one.statusCode, allowed ? 201 : 403);
        const bulk = await requestJson(api.port, 'POST', `${path}/bulk-import`,
          `api-staff-lots-import-role-${role}`, headers,
          { mode: 'import', csv: csv.replace('200,', `bulk-${role},`) });
        assert.equal(bulk.statusCode, allowed ? 201 : 403);
      }
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-status-update');
      await client.query("update auctions set status = 'published' where id = $1", [fixtures.auctionAId]);
      await client.query('commit');
      for (const [suffix, body] of [['', lotBody({ lot_number: 'not-draft' })],
        ['/bulk-import', { mode: 'import', csv }]]) {
        const response = await requestJson(api.port, 'POST', `${path}${suffix}`,
          `api-staff-lots-not-draft${suffix ? '-bulk' : ''}`, headers, body);
        assert.equal(response.statusCode, 409);
        assert.equal(response.body.error, 'auction_not_draft');
      }
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-denied-read');
      const denied = await client.query(`select count(*)::int as count from audit_events
        where tenant_id = $1 and (request_id like 'api-staff-lots-role-finance%'
          or request_id like 'api-staff-lots-role-support%'
          or request_id like 'api-staff-lots-import-role-finance%'
          or request_id like 'api-staff-lots-import-role-support%'
          or request_id like 'api-staff-lots-not-draft%')`, [tenant]);
      assert.equal(denied.rows[0].count, 0);
      await client.query('commit');
    } finally {
      api.apiProcess.kill();
      await cleanupStaffLotRows(client);
    }
  });
});

test('lot creation serializes with auction state changes in both lock orders', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenant = fixtures.tenants.get('tenant-a');
    const actor = (await client.query('select id from users where email = $1', [staffLotEmails[0]])).rows[0].id;
    const app = new Client({ connectionString: apiDatabaseUrl });
    await app.connect();
    try {
      const privileges = await client.query(`select
        has_function_privilege('auctionpro_app', 'lock_staff_draft_auction_for_lot_creation(uuid)', 'execute') as app,
        has_function_privilege('auctionpro_worker', 'lock_staff_draft_auction_for_lot_creation(uuid)', 'execute') as worker,
        has_table_privilege('auctionpro_app', 'auctions', 'update') as auction_update`);
      assert.deepEqual(privileges.rows[0], { app: true, worker: false, auction_update: false });
      const missing = await app.query('select lock_staff_draft_auction_for_lot_creation($1) as result', [fixtures.auctionAId]);
      assert.equal(missing.rows[0].result, 'forbidden');
      await app.query('begin');
      await setTenantContext(app, tenant, 'api-staff-lots-lock-test', actor);
      await app.query("select set_config('app.current_actor_type', 'staff_user', true)");
      const otherTenant = await app.query('select lock_staff_draft_auction_for_lot_creation($1) as result', [fixtures.auctionBId]);
      assert.equal(otherTenant.rows[0].result, 'not_found');
      const result = await app.query('select lock_staff_draft_auction_for_lot_creation($1) as result', [fixtures.auctionAId]);
      assert.equal(result.rows[0].result, 'ready');
      await createStaffLot(app, { tenantId: tenant, userId: actor, requestId: 'api-staff-lots-rollback' },
        fixtures.auctionAId, parseCreateStaffLotInput(lotBody({ lot_number: 'rollback-check' })));
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-lock-update');
      await client.query("set local lock_timeout = '200ms'");
      await assert.rejects(client.query("update auctions set status = 'published' where id = $1", [fixtures.auctionAId]), { code: '55P03' });
      await client.query('rollback');
      await app.query('rollback');
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-rollback-check');
      const rollback = await client.query(`select
        (select count(*)::int from lots where tenant_id = $1 and lot_number = 'rollback-check') as lots,
        (select count(*)::int from audit_events where tenant_id = $1 and request_id = 'api-staff-lots-rollback') as audits`, [tenant]);
      assert.deepEqual(rollback.rows[0], { lots: 0, audits: 0 });
      await client.query('commit');

      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-lock-update');
      await client.query("update auctions set status = 'published' where id = $1", [fixtures.auctionAId]);
      await app.query('begin');
      await setTenantContext(app, tenant, 'api-staff-lots-lock-test', actor);
      await app.query("select set_config('app.current_actor_type', 'staff_user', true)");
      await app.query("set local lock_timeout = '200ms'");
      await assert.rejects(app.query('select lock_staff_draft_auction_for_lot_creation($1)', [fixtures.auctionAId]), { code: '55P03' });
      await app.query('rollback');
      await client.query('commit');
      await app.query('begin');
      await setTenantContext(app, tenant, 'api-staff-lots-lock-test', actor);
      await app.query("select set_config('app.current_actor_type', 'staff_user', true)");
      const after = await app.query('select lock_staff_draft_auction_for_lot_creation($1) as result', [fixtures.auctionAId]);
      assert.equal(after.rows[0].result, 'not_draft');
      await app.query('rollback');
    } finally {
      await app.query('rollback').catch(() => {});
      await client.query('rollback').catch(() => {});
      await app.end();
      await cleanupStaffLotRows(client);
    }
  });
});

test('lot creation and actual publication serialize in both lock orders', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenant = fixtures.tenants.get('tenant-a');
    const actor = (await client.query('select id from users where email = $1', [staffLotEmails[0]])).rows[0].id;
    const first = new Client({ connectionString: apiDatabaseUrl });
    const second = new Client({ connectionString: apiDatabaseUrl });
    await first.connect();
    await second.connect();
    async function beginStaff(db) {
      await db.query('begin');
      await setTenantContext(db, tenant, 'api-staff-lots-publication-race', actor);
      await db.query("select set_config('app.current_actor_type', 'staff_user', true)");
    }
    try {
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-config', actor);
      await client.query(`insert into auction_settlement_configurations
        (tenant_id, auction_id, buyer_premium_rate, tax_rate, tax_base, invoice_approval_mode,
         payment_terms, created_by_user_id, updated_by_user_id)
        values ($1, $2, 15, 5, 'hammer_plus_premium', 'approval_required', 'Pay within 14 days', $3, $3)`,
        [tenant, fixtures.auctionAId, actor]);
      await client.query('commit');

      await beginStaff(first);
      await createStaffLot(first, { tenantId: tenant, userId: actor, requestId: 'api-staff-lots-publish-race' },
        fixtures.auctionAId, parseCreateStaffLotInput(lotBody()));
      await beginStaff(second);
      await second.query("set local lock_timeout = '200ms'");
      await assert.rejects(second.query('select publish_auction_with_settlement_configuration($1, 1)', [fixtures.auctionAId]), { code: '55P03' });
      await second.query('rollback');
      await first.query('commit');

      await beginStaff(first);
      const priorVersion = (await first.query('select edit_version from auctions where id = $1', [fixtures.auctionAId])).rows[0].edit_version;
      await first.query('rollback');
      await beginStaff(second);
      const publication = await second.query('select publish_auction_with_settlement_configuration($1, 1) as result', [fixtures.auctionAId]);
      assert.equal(publication.rows[0].result.status, 'published');
      await beginStaff(first);
      await first.query("set local lock_timeout = '200ms'");
      await assert.rejects(first.query('select lock_staff_draft_auction_for_lot_creation($1)', [fixtures.auctionAId]), { code: '55P03' });
      await first.query('rollback');
      await beginStaff(first);
      await first.query("set local lock_timeout = '200ms'");
      await assert.rejects(first.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionAId, priorVersion, { title: 'Changed', currency: 'CAD', bidding_opens_at: '2027-01-01T00:00:00Z', bidding_closes_at: '2027-01-02T00:00:00Z' }]), { code: '55P03' });
      await first.query('rollback');
      await second.query('commit');
      await beginStaff(first);
      await assert.rejects(first.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionAId, priorVersion, {}]), { code: 'P0001' });
      await first.query('rollback');
      await beginStaff(first);
      const after = await first.query('select lock_staff_draft_auction_for_lot_creation($1) as result', [fixtures.auctionAId]);
      assert.equal(after.rows[0].result, 'not_draft');
      await first.query('rollback');
    } finally {
      await first.query('rollback').catch(() => {});
      await second.query('rollback').catch(() => {});
      await first.end();
      await second.end();
      await client.query('rollback').catch(() => {});
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-config-cleanup');
      await client.query('delete from auction_settlement_configurations where tenant_id = $1 and auction_id = $2', [tenant, fixtures.auctionAId]);
      await client.query('commit');
      await cleanupStaffLotRows(client);
    }
  });
});

test('bulk import failure after the first lot rolls back all lots and audit events', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenant = fixtures.tenants.get('tenant-a');
    const actor = (await client.query('select id from users where email = $1', [staffLotEmails[0]])).rows[0].id;
    const app = new Client({ connectionString: apiDatabaseUrl });
    await app.connect();
    try {
      await app.query('begin');
      await setTenantContext(app, tenant, 'api-staff-lots-injected-failure', actor);
      await app.query("select set_config('app.current_actor_type', 'staff_user', true)");
      let inserts = 0;
      const injectingClient = { query(sql, values) {
        if (/insert\s+into\s+lots\s*\(/i.test(sql) && ++inserts === 2) throw new Error('injected second lot failure');
        return app.query(sql, values);
      } };
      const csv = bulkLotCsv([
        '301,First,100,5,2026-08-02T16:00:00Z,2026-08-02T16:00:00Z,,',
        '302,Second,100,5,2026-08-02T16:00:00Z,2026-08-02T16:00:00Z,,',
      ]);
      await assert.rejects(importStaffBulkLots(injectingClient,
        { tenantId: tenant, userId: actor, requestId: 'api-staff-lots-injected-failure' },
        fixtures.auctionAId, { mode: 'import', csv }), /injected second lot failure/);
      assert.equal(inserts, 2);
      await app.query('rollback');
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-failure-read');
      const rows = await client.query(`select
        (select count(*)::int from lots where tenant_id = $1 and auction_id = $2) as lots,
        (select count(*)::int from audit_events where tenant_id = $1 and request_id = 'api-staff-lots-injected-failure') as audits`,
        [tenant, fixtures.auctionAId]);
      assert.deepEqual(rows.rows[0], { lots: 0, audits: 0 });
      await client.query('commit');
    } finally {
      await app.query('rollback').catch(() => {});
      await app.end();
      await client.query('rollback').catch(() => {});
      await cleanupStaffLotRows(client);
    }
  });
});

test('publication API commits exactly one publication audit with the configuration freeze', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenant = fixtures.tenants.get('tenant-a');
    const actor = (await client.query('select id from users where email = $1', [staffLotEmails[0]])).rows[0].id;
    const api = await startApi(staffLotApiEnv('api-staff-lots-active-a-sub'));
    try {
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-publication-config', actor);
      await client.query(`insert into auction_settlement_configurations
        (tenant_id, auction_id, buyer_premium_rate, tax_rate, tax_base, invoice_approval_mode,
         payment_terms, created_by_user_id, updated_by_user_id)
        values ($1, $2, 15, 5, 'hammer_plus_premium', 'approval_required', 'Pay within 14 days', $3, $3)`,
        [tenant, fixtures.auctionAId, actor]);
      await client.query('commit');
      const response = await requestJson(api.port, 'POST',
        `/staff/tenants/${tenant}/auctions/${fixtures.auctionAId}/publish`, 'api-staff-lots-publish-route',
        { authorization: `Bearer ${staffLotToken}` }, { expectedRevision: 1 });
      assert.equal(response.statusCode, 200);
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-publication-read');
      const events = await client.query(`select action from audit_events where tenant_id = $1 and auction_id = $2
        and request_id = 'api-staff-lots-publish-route' order by action`, [tenant, fixtures.auctionAId]);
      assert.deepEqual(events.rows.map(row => row.action), ['auction.published', 'auction.settlement_configuration_frozen']);
      await client.query('commit');
    } finally {
      api.apiProcess.kill();
      await client.query('rollback').catch(() => {});
      await client.query('begin');
      await setTenantContext(client, tenant, 'api-staff-lots-publication-cleanup');
      await client.query('delete from auction_settlement_configurations where tenant_id = $1 and auction_id = $2', [tenant, fixtures.auctionAId]);
      await client.query('commit');
      await cleanupStaffLotRows(client);
    }
  });
});

test('draft edits enforce version, role and tenant and roll back audit with changes', async () => {
  await withMigratorDatabaseClient(async client => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenant = fixtures.tenants.get('tenant-a');
    const actor = (await client.query('select id from users where email = $1', [staffLotEmails[0]])).rows[0].id;
    const deniedActor = (await client.query('select id from users where email = $1', [staffLotEmails[1]])).rows[0].id;
    await insertStaffMembership(client, tenant, deniedActor, { role: 'finance_staff', status: 'active' });
    const app = new Client({ connectionString: apiDatabaseUrl });
    const contender = new Client({ connectionString: apiDatabaseUrl });
    await app.connect();
    await contender.connect();
    try {
      await app.query('begin');
      await setTenantContext(app, tenant, 'edit-test', actor);
      await app.query("select set_config('app.current_actor_type', 'staff_user', true)");
      const lot = await createStaffLot(app, { tenantId: tenant, userId: actor, requestId: 'edit-test' }, fixtures.auctionAId, parseCreateStaffLotInput(lotBody()));
      const auctionVersion = (await app.query('select edit_version from auctions where id = $1', [fixtures.auctionAId])).rows[0].edit_version;
      const auctionInput = { title: 'Updated auction', description: 'Changed', currency: 'CAD', bidding_opens_at: '2027-01-01T12:00:00Z', bidding_closes_at: '2027-01-02T12:00:00Z' };
      await app.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionAId, auctionVersion, auctionInput]);
      await contender.query('begin');
      await setTenantContext(contender, tenant, 'edit-lock', actor);
      await contender.query("select set_config('app.current_actor_type', 'staff_user', true)");
      await contender.query("set local lock_timeout = '200ms'");
      await assert.rejects(contender.query('select publish_auction_with_settlement_configuration($1, 1)', [fixtures.auctionAId]), { code: '55P03' });
      await contender.query('rollback');
      const lotVersion = (await app.query('select edit_version from lots where id = $1', [lot.lotId])).rows[0].edit_version;
      await app.query('select edit_staff_draft($1, $2, $3, $4)', [fixtures.auctionAId, lot.lotId, lotVersion, lotBody({ title: 'Updated lot' })]);
      const audit = await app.query("select action from audit_events where request_id = 'edit-test' and action in ('auction.updated','lot.updated') order by action");
      assert.deepEqual(audit.rows.map(row => row.action), ['auction.updated', 'lot.updated']);
      await app.query('savepoint stale');
      await assert.rejects(app.query('select edit_staff_draft($1, $2, $3, $4)', [fixtures.auctionAId, lot.lotId, lotVersion, lotBody()]), { code: 'P0001' });
      await app.query('rollback to stale');
      await app.query("select set_config('app.current_actor_user_id', $1, true)", [deniedActor]);
      await assert.rejects(app.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionAId, auctionVersion, auctionInput]), { code: '42501' });
      await app.query('rollback to stale');
      await app.query("select set_config('app.current_actor_user_id', $1, true)", [actor]);
      await assert.rejects(app.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionBId, auctionVersion, auctionInput]), { code: 'P0002' });
      await app.query('rollback to stale');
      await app.query("select set_config('app.current_actor_type', 'system', true)");
      await assert.rejects(app.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionAId, auctionVersion, auctionInput]), { code: '42501' });
      await app.query('rollback');
      await app.query('begin');
      await setTenantContext(app, tenant, 'edit-read', actor);
      const after = await app.query('select title from auctions where id = $1', [fixtures.auctionAId]);
      assert.notEqual(after.rows[0].title, 'Updated auction');
      const events = await app.query("select 1 from audit_events where request_id = 'edit-test'");
      assert.equal(events.rowCount, 0);
      await app.query('rollback');
    } finally { await contender.query('rollback').catch(() => {}); await contender.end(); await app.query('rollback').catch(() => {}); await app.end(); await cleanupStaffLotRows(client); }
  });
});

test('draft edits preserve unequal deadlines until the schedule changes and audit both values', async () => {
  await withMigratorDatabaseClient(async client => {
    await cleanupStaffLotRows(client);
    const fixtures = await seedStaffLotRows(client);
    const tenant = fixtures.tenants.get('tenant-a');
    const actor = (await client.query('select id from users where email = $1', [staffLotEmails[0]])).rows[0].id;
    const app = new Client({ connectionString: apiDatabaseUrl });
    await app.connect();
    try {
      await client.query('begin');
      await setTenantContext(client, tenant, 'deadline-fixture', actor);
      await client.query("update auctions set bidding_closes_at = bidding_closes_at + interval '0.000123 second', effective_close_at = bidding_closes_at + interval '1 hour 0.000123 second' where id = $1", [fixtures.auctionAId]);
      await client.query('commit');
      await app.query('begin');
      await setTenantContext(app, tenant, 'deadline-test', actor);
      await app.query("select set_config('app.current_actor_type', 'staff_user', true)");
      const lot = await createStaffLot(app, { tenantId: tenant, userId: actor, requestId: 'deadline-test' }, fixtures.auctionAId, parseCreateStaffLotInput(lotBody({ scheduled_close_at: '2026-08-02T16:00:00.000123Z', effective_close_at: '2026-08-02T17:00:00.000123Z' })));
      let auction = (await app.query('select edit_version, title, currency, bidding_opens_at, bidding_closes_at, effective_close_at from auctions where id = $1', [fixtures.auctionAId])).rows[0];
      const auctionInput = { title: auction.title, description: 'Changed', currency: auction.currency, bidding_opens_at: auction.bidding_opens_at.toISOString(), bidding_closes_at: auction.bidding_closes_at.toISOString() };
      await app.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionAId, auction.edit_version, auctionInput]);
      let updated = (await app.query('select edit_version, effective_close_at from auctions where id = $1', [fixtures.auctionAId])).rows[0];
      assert.equal(updated.effective_close_at.toISOString(), auction.effective_close_at.toISOString());
      assert.equal((await app.query("select extract(microseconds from bidding_closes_at)::int as us from auctions where id = $1", [fixtures.auctionAId])).rows[0].us, 123);
      const laterAuctionClose = new Date(auction.bidding_closes_at.getTime() + 7200000).toISOString();
      await app.query('select edit_staff_draft($1, null, $2, $3)', [fixtures.auctionAId, updated.edit_version, { ...auctionInput, bidding_closes_at: laterAuctionClose }]);
      updated = (await app.query('select effective_close_at from auctions where id = $1', [fixtures.auctionAId])).rows[0];
      assert.equal(updated.effective_close_at.toISOString(), laterAuctionClose);
      let lotVersion = (await app.query('select edit_version from lots where id = $1', [lot.lotId])).rows[0].edit_version;
      await app.query('select edit_staff_draft($1, $2, $3, $4)', [fixtures.auctionAId, lot.lotId, lotVersion, lotBody({ title: 'Changed' })]);
      let savedLot = (await app.query('select edit_version, effective_close_at from lots where id = $1', [lot.lotId])).rows[0];
      assert.equal(savedLot.effective_close_at.toISOString(), '2026-08-02T17:00:00.000Z');
      assert.equal((await app.query("select extract(microseconds from scheduled_close_at)::int as us from lots where id = $1", [lot.lotId])).rows[0].us, 123);
      await app.query('select edit_staff_draft($1, $2, $3, $4)', [fixtures.auctionAId, lot.lotId, savedLot.edit_version, lotBody({ scheduled_close_at: '2026-08-02T18:00:00.000Z' })]);
      savedLot = (await app.query('select effective_close_at from lots where id = $1', [lot.lotId])).rows[0];
      assert.equal(savedLot.effective_close_at.toISOString(), '2026-08-02T18:00:00.000Z');
      const audit = await app.query("select action, before_state, after_state from audit_events where request_id = 'deadline-test' and action in ('auction.updated', 'lot.updated') order by created_at, id");
      assert.equal(audit.rowCount, 4);
      for (const event of audit.rows) {
        assert.ok(Object.hasOwn(event.before_state, 'effectiveCloseAt'));
        assert.ok(Object.hasOwn(event.after_state, 'effectiveCloseAt'));
      }
      const lotEvents = audit.rows.filter(event => event.action === 'lot.updated');
      assert.equal(lotEvents.filter(event => event.before_state.effectiveCloseAt === event.after_state.effectiveCloseAt).length, 1);
      assert.equal(lotEvents.filter(event => event.before_state.effectiveCloseAt !== event.after_state.effectiveCloseAt).length, 1);
      await app.query('rollback');
      await app.query('begin');
      await setTenantContext(app, tenant, 'deadline-read', actor);
      assert.equal((await app.query("select 1 from audit_events where request_id = 'deadline-test'")).rowCount, 0);
      assert.equal((await app.query('select 1 from lots where id = $1', [lot.lotId])).rowCount, 0);
      await app.query('rollback');
    } finally { await app.query('rollback').catch(() => {}); await app.end(); await client.query('rollback').catch(() => {}); await cleanupStaffLotRows(client); }
  });
});
