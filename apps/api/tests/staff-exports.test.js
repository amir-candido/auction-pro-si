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
const staffExportUserPoolId = 'api-staff-export-pool';
const staffExportAppClientId = 'api-staff-export-client';
const staffExportToken = 'api-staff-export-token';
const staffExportEmails = [
  'api-staff-export-manager@example.test',
  'api-staff-export-finance@example.test',
  'api-staff-export-support@example.test',
  'api-staff-export-bidder@example.test',
];
const staffExportAuctionTitles = ['API Staff Export Tenant A', 'API Staff Export Tenant B'];
const forbiddenTerms = [
  staffExportToken,
  'Authorization',
  'Bearer',
  'api-staff-export-manager-sub',
  'raw-payment-evidence',
  'secret-payment-reference',
  'review_notes',
  'payment_reference',
  's3_object_key',
  'private/proof-key',
  'postgres://',
  'local_password',
  'local_migrator_password',
];

const auctionResultsHeader = [
  'tenant_id',
  'auction_id',
  'auction_title',
  'lot_id',
  'lot_number',
  'lot_title',
  'lot_status',
  'outcome',
  'final_winner_bidder_profile_id',
  'final_winner_bidder_label',
  'final_winner_auction_registration_id',
  'final_sale_amount',
  'current_bid_amount',
  'bid_count',
  'effective_close_at',
  'finalized_at',
];
const bidderRegistrationsHeader = [
  'tenant_id',
  'auction_id',
  'auction_title',
  'auction_registration_id',
  'bidder_profile_id',
  'bidder_label',
  'registration_status',
  'readiness_status',
  'manual_blocked',
  'manual_block_reason',
  'max_winning_lot_limit',
  'is_limit_unlimited',
  'current_leading_lot_count',
  'sold_lot_count',
  'total_winning_lot_count',
  'proof_status',
  'proof_upload_count',
  'latest_proof_status',
  'deposit_status',
  'verified_deposit_amount',
  'verified_deposit_currency',
  'latest_deposit_review_decision',
  'accepted_terms_at',
  'reviewed_at',
];
const lotResultsHeader = [
  'tenant_id',
  'auction_id',
  'auction_title',
  'lot_id',
  'lot_number',
  'lot_title',
  'lot_status',
  'outcome',
  'current_leading_auction_registration_id',
  'current_leading_bidder_label',
  'final_winner_auction_registration_id',
  'final_winner_bidder_label',
  'current_bid_amount',
  'final_sale_amount',
  'scheduled_close_at',
  'effective_close_at',
  'finalized_at',
  'withdrawn_reason',
  'passed_reason',
];

function assertNoForbiddenTerms(value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);

  for (const term of forbiddenTerms) {
    assert.equal(serialized.includes(term), false, `staff export output leaked ${term}`);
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

function request(port, method, requestPath, requestId, headers = {}) {
  return new Promise((resolve, reject) => {
    const requestHandle = http.request(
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
          resolve({
            body: responseBody,
            headers: response.headers,
            statusCode: response.statusCode,
          });
        });
      },
    );

    requestHandle.on('error', reject);
    requestHandle.end();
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff export API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffExportRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffExportEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-export-cleanup-${slug}`);

      const auctionResult = await client.query(
        `
        select id
        from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, staffExportAuctionTitles],
      );
      const auctionIds = auctionResult.rows.map((row) => row.id);

      await client.query(
        "delete from audit_events where tenant_id = $1 and request_id like 'api-staff-export-%'",
        [tenantId],
      );
      await client.query(
        'delete from deposit_reviews where tenant_id = $1 and auction_id = any($2::uuid[])',
        [tenantId, auctionIds],
      );
      await client.query(
        'delete from proof_uploads where tenant_id = $1 and auction_id = any($2::uuid[])',
        [tenantId, auctionIds],
      );
      await client.query('delete from lots where tenant_id = $1 and auction_id = any($2::uuid[])', [
        tenantId,
        auctionIds,
      ]);
      await client.query(
        'delete from auction_registrations where tenant_id = $1 and auction_id = any($2::uuid[])',
        [tenantId, auctionIds],
      );
      await client.query(
        'delete from bidder_profiles where tenant_id = $1 and user_id = any($2::uuid[])',
        [tenantId, userIds],
      );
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
    'api-staff-export-manager@example.test',
    'api-staff-export-manager-sub',
    'staff',
  );
  const financeUserId = await insertUserWithIdentity(
    client,
    'api-staff-export-finance@example.test',
    'api-staff-export-finance-sub',
    'staff',
  );
  const supportUserId = await insertUserWithIdentity(
    client,
    'api-staff-export-support@example.test',
    'api-staff-export-support-sub',
    'staff',
  );
  const bidderUserId = await insertUserWithIdentity(
    client,
    'api-staff-export-bidder@example.test',
    'api-staff-export-bidder-sub',
    'bidder',
  );
  const tenantA = await seedTenantFixture(
    client,
    tenantAId,
    managerUserId,
    bidderUserId,
    'API Staff Export Tenant A',
    'api-staff-export-a',
  );
  const tenantB = await seedTenantFixture(
    client,
    tenantBId,
    managerUserId,
    bidderUserId,
    'API Staff Export Tenant B',
    'api-staff-export-b',
  );

  await insertStaffMembership(client, tenantAId, managerUserId, 'auction_manager');
  await insertStaffMembership(client, tenantAId, financeUserId, 'finance_staff');
  await insertStaffMembership(client, tenantAId, supportUserId, 'support_operator');

  return {
    financeUserId,
    managerUserId,
    supportUserId,
    tenantA,
    tenantAId,
    tenantB,
    tenantBId,
  };
}

async function insertUserWithIdentity(client, email, cognitoSub, identityKind) {
  const result = await client.query(
    `
    insert into users (email, first_name, last_name, status)
    values ($1, 'API', 'StaffExport', 'active')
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
    [userId, staffExportUserPoolId, cognitoSub, identityKind, email],
  );

  return userId;
}

async function insertStaffMembership(client, tenantId, userId, role) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-export-membership-${userId}`);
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
        timezone,
        currency,
        bidding_opens_at,
        bidding_closes_at,
        status,
        created_by_user_id,
        updated_by_user_id
      )
      values ($1, $2, 'America/Edmonton', 'CAD', now() - interval '1 hour', now() + interval '1 day', 'open', $3, $3)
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
        current_bid_amount,
        bid_count,
        finalized_at,
        created_by_user_id,
        updated_by_user_id
      )
      values ($1, $2, '1', 'Export lot', 100.00, 10.00, now() + interval '1 day', now() + interval '1 day', 'sold', 150.00, 1, now(), $3, $3)
      returning id
      `,
      [tenantId, auctionId, managerUserId],
    );
    const lotId = lot.rows[0].id;
    const profile = await client.query(
      `
      insert into bidder_profiles (tenant_id, user_id, first_name, last_name, email, status)
      values ($1, $2, 'Export', 'Bidder', $3, 'active')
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
        accepted_terms_at,
        proof_status,
        deposit_status,
        verified_deposit_amount,
        verified_deposit_currency,
        max_winning_lot_limit,
        current_leading_lot_count,
        sold_lot_count,
        total_winning_lot_count,
        readiness_status,
        reviewed_by_user_id,
        reviewed_at
      )
      values ($1, $2, $3, $4, 'approved', now(), 'verified', 'verified', 5000.00, 'CAD', 3, 0, 1, 1, 'ready', $5, now())
      returning id
      `,
      [tenantId, auctionId, bidderProfileId, bidderUserId, managerUserId],
    );
    const auctionRegistrationId = registration.rows[0].id;

    await client.query(
      `
      update lots
      set
        current_leading_bidder_profile_id = $3,
        current_leading_auction_registration_id = $4,
        final_winner_bidder_profile_id = $3,
        final_winner_auction_registration_id = $4,
        final_sale_amount = 150.00
      where tenant_id = $1
        and id = $2
      `,
      [tenantId, lotId, bidderProfileId, auctionRegistrationId],
    );

    const proof = await client.query(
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
        status,
        uploaded_by_user_id
      )
      values ($1, $2, $3, $4, 'proof-bucket', 'private/proof-key', 'proof.pdf', 'application/pdf', 12345, 'verified', $5)
      returning id
      `,
      [tenantId, auctionId, auctionRegistrationId, bidderProfileId, bidderUserId],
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
      values ($1, $2, $3, $4, $5, 'verified', 5000.00, 'CAD', 'secret-payment-reference', current_date, 'raw-payment-evidence', $6)
      `,
      [
        tenantId,
        auctionId,
        auctionRegistrationId,
        bidderProfileId,
        proof.rows[0].id,
        managerUserId,
      ],
    );

    await client.query('commit');

    return {
      auctionId,
      auctionRegistrationId,
      bidderProfileId,
      lotId,
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertLotsForExportLimit(client, tenantId, auctionId, userId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-staff-export-row-limit-seed', userId);
    await client.query(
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
      select
        $1,
        $2,
        series::text,
        'Export limit lot ' || series::text,
        100.00,
        10.00,
        now() + interval '1 day',
        now() + interval '1 day',
        'open',
        $3,
        $3
      from generate_series(2, 10001) as series
      `,
      [tenantId, auctionId, userId],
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
      STAFF_AUTH_TEST_BEARER_TOKEN: staffExportToken,
      ENABLE_TEST_AUTH_BYPASS: '1',
      STAFF_AUTH_TEST_COGNITO_SUB: 'api-staff-export-manager-sub',
      STAFF_AUTH_TEST_EMAIL: 'api-staff-export-manager@example.test',
      STAFF_COGNITO_APP_CLIENT_ID: staffExportAppClientId,
      STAFF_COGNITO_ISSUER: 'https://cognito-idp.ca-central-1.amazonaws.com/api-staff-export-pool',
      STAFF_COGNITO_USER_POOL_ID: staffExportUserPoolId,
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

function parseCsv(csv) {
  return csv
    .trimEnd()
    .split('\r\n')
    .map((line) => {
      const cells = [];
      let current = '';
      let quoted = false;

      for (let index = 0; index < line.length; index += 1) {
        const char = line[index];

        if (quoted && char === '"' && line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else if (char === '"') {
          quoted = !quoted;
        } else if (!quoted && char === ',') {
          cells.push(current);
          current = '';
        } else {
          current += char;
        }
      }

      cells.push(current);
      return cells;
    });
}

async function exportAuditEvent(client, tenantId, requestId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `${requestId}-audit-check`);
    const result = await client.query(
      `
      select action, metadata
        , actor_type
        , actor_user_id::text
        , auction_id::text
        , request_id
      from audit_events
      where tenant_id = $1
        and request_id = $2
        and action = 'export.generated'
      `,
      [tenantId, requestId],
    );
    await client.query('commit');

    return result.rows[0];
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

test('staff export API streams tenant-scoped CSV and audits successful exports', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffExportRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi();

    try {
      const authHeaders = { authorization: `Bearer ${staffExportToken}` };
      const auctionResults = await request(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/auction-results?auction_id=${fixture.tenantA.auctionId}`,
        'api-staff-export-auction-results',
        authHeaders,
      );
      const bidderRegistrations = await request(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/bidder-registrations?auction_id=${fixture.tenantA.auctionId}`,
        'api-staff-export-bidder-registrations',
        authHeaders,
      );
      const lotResults = await request(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/lot-results?auction_id=${fixture.tenantA.auctionId}`,
        'api-staff-export-lot-results',
        authHeaders,
      );
      const crossTenantFilter = await request(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/auction-results?auction_id=${fixture.tenantB.auctionId}`,
        'api-staff-export-cross-filter',
        authHeaders,
      );
      const selectedTenantDenied = await request(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantBId}/exports/auction-results`,
        'api-staff-export-cross-selected',
        authHeaders,
      );
      const bidderDenied = await request(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/auction-results`,
        'api-staff-export-bidder-denied',
        { authorization: 'Bearer api-staff-export-bidder-token' },
      );
      const financeDeniedApi = await startApi({
        STAFF_AUTH_TEST_COGNITO_SUB: 'api-staff-export-finance-sub',
        STAFF_AUTH_TEST_EMAIL: 'api-staff-export-finance@example.test',
      });
      const financeDenied = await request(
        financeDeniedApi.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/auction-results`,
        'api-staff-export-finance-denied',
        authHeaders,
      );
      financeDeniedApi.apiProcess.kill();
      const supportDeniedApi = await startApi({
        STAFF_AUTH_TEST_COGNITO_SUB: 'api-staff-export-support-sub',
        STAFF_AUTH_TEST_EMAIL: 'api-staff-export-support@example.test',
      });
      const supportDenied = await request(
        supportDeniedApi.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/auction-results`,
        'api-staff-export-support-denied',
        authHeaders,
      );
      supportDeniedApi.apiProcess.kill();

      assert.equal(auctionResults.statusCode, 200);
      assert.equal(auctionResults.headers['content-type'], 'text/csv; charset=utf-8');
      assert.match(auctionResults.headers['content-disposition'], /auction-results\.csv/);
      assert.equal(auctionResults.headers['x-auctionpro-export-truncated'], 'false');
      assert.deepEqual(parseCsv(auctionResults.body)[0], auctionResultsHeader);
      assert.equal(parseCsv(auctionResults.body).length, 2);
      assert.equal(parseCsv(auctionResults.body)[1][0], fixture.tenantAId);
      assert.equal(parseCsv(auctionResults.body)[1][1], fixture.tenantA.auctionId);
      assert.equal(parseCsv(auctionResults.body)[1][6], 'sold');
      assert.equal(parseCsv(auctionResults.body)[1][7], 'sold');

      assert.equal(bidderRegistrations.statusCode, 200);
      assert.deepEqual(parseCsv(bidderRegistrations.body)[0], bidderRegistrationsHeader);
      assert.equal(parseCsv(bidderRegistrations.body)[1][3], fixture.tenantA.auctionRegistrationId);
      assert.equal(parseCsv(bidderRegistrations.body)[1][16], '1');
      assert.equal(parseCsv(bidderRegistrations.body)[1][17], 'verified');
      assert.equal(parseCsv(bidderRegistrations.body)[1][21], 'verified');

      assert.equal(lotResults.statusCode, 200);
      assert.deepEqual(parseCsv(lotResults.body)[0], lotResultsHeader);
      assert.equal(parseCsv(lotResults.body)[1][3], fixture.tenantA.lotId);
      assert.equal(parseCsv(lotResults.body)[1][7], 'sold');

      assert.equal(crossTenantFilter.statusCode, 200);
      assert.deepEqual(parseCsv(crossTenantFilter.body), [auctionResultsHeader]);
      assert.equal(selectedTenantDenied.statusCode, 403);
      assert.equal(
        JSON.parse(selectedTenantDenied.body).error,
        'staff_tenant_membership_not_found',
      );
      assert.equal(bidderDenied.statusCode, 401);
      assert.equal(financeDenied.statusCode, 403);
      assert.equal(JSON.parse(financeDenied.body).error, 'staff_export_forbidden');
      assert.equal(supportDenied.statusCode, 403);
      assert.equal(JSON.parse(supportDenied.body).error, 'staff_export_forbidden');

      const auditEvent = await exportAuditEvent(
        client,
        fixture.tenantAId,
        'api-staff-export-auction-results',
      );
      assert.equal(auditEvent.action, 'export.generated');
      assert.equal(auditEvent.actor_type, 'staff_user');
      assert.equal(auditEvent.actor_user_id, fixture.managerUserId);
      assert.equal(auditEvent.auction_id, fixture.tenantA.auctionId);
      assert.equal(auditEvent.request_id, 'api-staff-export-auction-results');
      assert.deepEqual(auditEvent.metadata, {
        auctionId: fixture.tenantA.auctionId,
        exportType: 'auction-results',
        rowCount: 1,
        truncated: false,
      });
      assertNoForbiddenTerms([
        auctionResults.body,
        bidderRegistrations.body,
        lotResults.body,
        crossTenantFilter.body,
        selectedTenantDenied.body,
        financeDenied.body,
        supportDenied.body,
        auditEvent,
      ]);
    } finally {
      api.apiProcess.kill();
      await cleanupStaffExportRows(client);
    }
  });
});

test('staff export API bounds CSV rows and marks a truncated export', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffExportRows(client);
    const fixture = await seedFixture(client);
    await insertLotsForExportLimit(
      client,
      fixture.tenantAId,
      fixture.tenantA.auctionId,
      fixture.managerUserId,
    );
    const api = await startApi();

    try {
      const response = await request(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/exports/auction-results?auction_id=${fixture.tenantA.auctionId}`,
        'api-staff-export-row-limit',
        { authorization: `Bearer ${staffExportToken}` },
      );

      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['x-auctionpro-export-truncated'], 'true');
      assert.equal(parseCsv(response.body).length, 10_001);

      const auditEvent = await exportAuditEvent(
        client,
        fixture.tenantAId,
        'api-staff-export-row-limit',
      );
      assert.deepEqual(auditEvent.metadata, {
        auctionId: fixture.tenantA.auctionId,
        exportType: 'auction-results',
        rowCount: 10_000,
        truncated: true,
      });
    } finally {
      api.apiProcess.kill();
      await cleanupStaffExportRows(client);
    }
  });
});
