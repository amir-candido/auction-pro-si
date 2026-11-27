import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import {
  listStaffAuditEvents,
  parseStaffAuditEventFilters,
  staffAuditEventJson,
} from '../src/staff-audit-events.ts';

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
const staffAuditUserPoolId = 'api-staff-audit-pool';
const staffAuditAppClientId = 'api-staff-audit-client';
const staffAuditToken = 'api-staff-audit-token';
const staffAuditEmails = [
  'api-staff-audit-manager@example.test',
  'api-staff-audit-bidder@example.test',
];
const staffAuditAuctionTitles = ['API Staff Audit Tenant A', 'API Staff Audit Tenant B'];
const forbiddenTerms = [
  staffAuditToken,
  'Authorization',
  'Bearer',
  'api-staff-audit-manager-sub',
  'AKIA',
  'raw-payment-evidence',
  'payment_reference',
  's3_object_key',
  'private/proof-key',
  'https://private-proof.example.test',
  'postgres://',
  'local_password',
  'local_migrator_password',
];
const requiredAuditActions = [
  'bidder.approved',
  'bidder.rejected',
  'bidder.blocked',
  'bidder.unblocked',
  'limit.changed',
  'proof.uploaded',
  'proof.reviewed',
  'deposit.verified',
  'bid.accepted',
  'bid.rejected',
  'lot.sold',
  'lot.passed',
  'lot.withdrawn',
  'email.queued',
  'email.sent',
  'email.failed',
  'export.generated',
  'support.accessed',
];

test('replacement audit projection excludes unapproved fields for every staff role', async (t) => {
  const marker = 'sensitive nested value without a recognizable secret pattern';
  const actions = [
    ...new Set([
      ...requiredAuditActions,
      'auction.updated',
      'staff.access_revoked',
      'bid.replayed',
      'unknown.action',
    ]),
  ];
  const rows = actions.map((action, index) => ({
    id: `event-${index}`,
    tenant_id: 'tenant',
    auction_id: 'auction',
    lot_id: 'lot',
    auction_registration_id: 'registration',
    bidder_profile_id: 'profile',
    actor_type: 'staff_user',
    actor_user_id: null,
    action,
    before_state: { unexpected: { note: marker } },
    after_state: { unexpected: [{ description: marker }] },
    reason: marker,
    metadata: { innocuous: { detail: marker } },
    request_id: 'request',
    created_at: new Date('2026-01-01T00:00:00Z'),
  }));
  const client = { query: async () => ({ rows, rowCount: rows.length }) };
  const filters = parseStaffAuditEventFilters(new URLSearchParams());

  for (const role of ['account_owner', 'auction_manager', 'finance_staff', 'support_operator']) {
    await t.test(role, async () => {
      const result = await listStaffAuditEvents(client, { tenantId: 'tenant', role }, filters);
      const events = result.auditEvents.map(staffAuditEventJson);
      assert.deepEqual(
        events.map((event) => event.action),
        actions,
      );
      assert.equal(JSON.stringify(events).includes(marker), false);
      for (const event of events) {
        assert.equal('reason' in event && event.reason != null, false);
        assert.equal('metadata' in event && event.metadata != null, false);
      }
      const unknown = events.find((event) => event.action === 'unknown.action');
      assert.equal('bidderProfileId' in unknown && unknown.bidderProfileId != null, false);
      assert.equal(
        'auctionRegistrationId' in unknown && unknown.auctionRegistrationId != null,
        false,
      );
      if (role === 'support_operator') {
        assert.equal(
          events.find((event) => event.action === 'proof.uploaded').bidderProfileId ?? null,
          null,
        );
      }
    });
  }
});

test('audit projection exposes only typed fields authorized for each event and role', async () => {
  const base = {
    id: 'event',
    tenant_id: 'tenant',
    auction_id: 'auction',
    lot_id: 'lot',
    auction_registration_id: 'registration',
    bidder_profile_id: 'profile',
    actor_type: 'staff_user',
    actor_user_id: 'actor',
    before_state: null,
    after_state: null,
    metadata: null,
    request_id: 'request',
    created_at: new Date('2026-01-01T00:00:00Z'),
  };
  const rows = [
    {
      ...base,
      action: 'auction.updated',
      before_state: { status: 'draft', version: 1, note: 'private' },
      after_state: { status: 'open', version: 2, nested: { status: 'closed' } },
    },
    {
      ...base,
      action: 'proof.uploaded',
      after_state: { status: 'uploaded', version: 5, note: 'private' },
    },
    { ...base, action: 'bid.accepted', metadata: { amount: 125, freeText: 'private' } },
    {
      ...base,
      action: 'unknown.action',
      after_state: { status: 'open', version: 5 },
      metadata: { amount: 125 },
    },
  ];
  const client = { query: async () => ({ rows, rowCount: rows.length }) };
  const filters = parseStaffAuditEventFilters(new URLSearchParams());
  for (const role of ['account_owner', 'auction_manager', 'finance_staff', 'support_operator']) {
    const events = (
      await listStaffAuditEvents(client, { tenantId: 'tenant', role }, filters)
    ).auditEvents.map(staffAuditEventJson);
    assert.deepEqual(events[0].beforeState, { status: 'draft', version: 1 });
    assert.deepEqual(events[0].afterState, { status: 'open', version: 2 });
    assert.deepEqual(events[1].afterState, { status: 'uploaded' });
    assert.equal(events[1].bidderProfileId, role === 'support_operator' ? null : 'profile');
    assert.equal(events[1].auctionRegistrationId, 'registration');
    assert.deepEqual(events[2].metadata, role === 'finance_staff' ? null : { amount: 125 });
    assert.equal(events[2].bidderProfileId, null);
    assert.equal(events[3].afterState, null);
    assert.equal(events[3].metadata, null);
    assert.equal(events[3].auctionRegistrationId, null);
    assert.equal(events[3].actorUserId, 'actor');
    assert.equal(JSON.stringify(events).includes('private'), false);
  }
});

function assertNoForbiddenTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenTerms) {
    assert.equal(serialized.includes(term), false, `staff audit output leaked ${term}`);
  }
}

test('support audit requests cannot filter by a withheld bidder profile', async () => {
  let queried = false;
  const client = {
    query: async () => {
      queried = true;
      return { rows: [], rowCount: 0 };
    },
  };
  const filters = parseStaffAuditEventFilters(
    new URLSearchParams({
      bidderProfileId: '00000000-0000-4000-8000-000000000001',
    }),
  );
  await assert.rejects(
    listStaffAuditEvents(client, { tenantId: 'tenant', role: 'support_operator' }, filters),
    { code: 'staff_audit_forbidden' },
  );
  assert.equal(queried, false);
});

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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff audit API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupStaffAuditRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [staffAuditEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-audit-cleanup-${slug}`);

      const auctionResult = await client.query(
        `
        select id
        from auctions
        where tenant_id = $1
          and title = any($2::text[])
        `,
        [tenantId, staffAuditAuctionTitles],
      );
      const auctionIds = auctionResult.rows.map((row) => row.id);

      await client.query(
        "delete from audit_events where tenant_id = $1 and request_id like 'api-staff-audit-%'",
        [tenantId],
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
    'api-staff-audit-manager@example.test',
    'api-staff-audit-manager-sub',
    'staff',
  );
  const bidderUserId = await insertUserWithIdentity(
    client,
    'api-staff-audit-bidder@example.test',
    'api-staff-audit-bidder-sub',
    'bidder',
  );
  const tenantA = await seedTenantFixture(
    client,
    tenantAId,
    managerUserId,
    bidderUserId,
    'API Staff Audit Tenant A',
    'api-staff-audit-a',
  );
  const tenantB = await seedTenantFixture(
    client,
    tenantBId,
    managerUserId,
    bidderUserId,
    'API Staff Audit Tenant B',
    'api-staff-audit-b',
  );

  await insertStaffMembership(client, tenantAId, managerUserId, 'auction_manager');

  return {
    managerUserId,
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
    values ($1, 'API', 'StaffAudit', 'active')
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
    [userId, staffAuditUserPoolId, cognitoSub, identityKind, email],
  );

  return userId;
}

async function insertStaffMembership(client, tenantId, userId, role) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-audit-membership-${userId}`);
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
        created_by_user_id,
        updated_by_user_id
      )
      values ($1, $2, '1', 'Audit lot', 100.00, 10.00, now() + interval '1 day', now() + interval '1 day', 'open', $3, $3)
      returning id
      `,
      [tenantId, auctionId, managerUserId],
    );
    const lotId = lot.rows[0].id;
    const profile = await client.query(
      `
      insert into bidder_profiles (tenant_id, user_id, first_name, last_name, email, status)
      values ($1, $2, 'Audit', 'Bidder', $3, 'active')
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

    await insertAuditEvent(client, {
      action: 'email.sent',
      auctionId,
      auctionRegistrationId,
      bidderProfileId,
      createdAt: '2026-01-01T10:00:00.000Z',
      keyPrefix,
      lotId,
      metadata: { status: 'sent' },
      requestId: `${keyPrefix}-email-sent`,
      tenantId,
    });
    await insertAuditEvent(client, {
      action: 'bid.accepted',
      auctionId,
      auctionRegistrationId,
      bidderProfileId,
      createdAt: '2026-01-01T11:00:00.000Z',
      keyPrefix,
      lotId,
      metadata: { amount: 150, idempotencyKey: 'redact-this-key' },
      requestId: `${keyPrefix}-bid-accepted`,
      tenantId,
    });
    await insertAuditEvent(client, {
      action: 'proof.uploaded',
      auctionId,
      auctionRegistrationId,
      bidderProfileId,
      createdAt: '2026-01-01T12:00:00.000Z',
      keyPrefix,
      lotId,
      metadata: {
        nested: {
          proofDocumentUrl: 'https://private-proof.example.test/private/proof-key?token=secret',
          safeStatus: 'uploaded',
        },
        rawEvidence: 'raw-payment-evidence',
        s3_object_key: 'private/proof-key',
      },
      requestId: `${keyPrefix}-proof-uploaded`,
      tenantId,
    });
    let requiredActionIndex = 0;

    for (const action of requiredAuditActions) {
      const hour = String(requiredActionIndex).padStart(2, '0');

      await insertAuditEvent(client, {
        action,
        auctionId,
        auctionRegistrationId,
        bidderProfileId,
        createdAt: `2026-01-02T${hour}:00:00.000Z`,
        keyPrefix,
        lotId,
        metadata: { requiredAction: action, safeStatus: 'present' },
        requestId: `${keyPrefix}-required-${action.replaceAll('.', '-')}`,
        tenantId,
      });
      requiredActionIndex += 1;
    }

    await insertAuditEvent(client, {
      action: 'unknown.action',
      auctionId,
      auctionRegistrationId,
      bidderProfileId,
      createdAt: '2026-01-03T00:00:00.000Z',
      keyPrefix,
      lotId,
      metadata: { unrecognized: 'private unknown event content' },
      requestId: `${keyPrefix}-unknown`,
      tenantId,
    });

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

async function insertAuditEvent(client, event) {
  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      lot_id,
      bidder_profile_id,
      auction_registration_id,
      actor_type,
      actor_user_id,
      actor_label,
      action,
      before_state,
      after_state,
      reason,
      metadata,
      request_id,
      created_at
    )
    values ($1, $2, $3, $4, $5, 'staff_user', nullif($6, '')::uuid, 'API Staff Audit', $7, $8::jsonb, $9::jsonb, $10, $11::jsonb, $12, $13::timestamptz)
    `,
    [
      event.tenantId,
      event.auctionId,
      event.lotId,
      event.bidderProfileId,
      event.auctionRegistrationId,
      '',
      event.action,
      JSON.stringify({ previousStatus: 'pending' }),
      JSON.stringify({
        status: event.action,
        connectionString: 'postgres://local_password@localhost/db',
      }),
      `${event.keyPrefix}-reason`,
      JSON.stringify(event.metadata),
      event.requestId,
      event.createdAt,
    ],
  );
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
      STAFF_AUTH_TEST_BEARER_TOKEN: staffAuditToken,
      ENABLE_TEST_AUTH_BYPASS: '1',
      STAFF_AUTH_TEST_COGNITO_SUB: 'api-staff-audit-manager-sub',
      STAFF_AUTH_TEST_EMAIL: 'api-staff-audit-manager@example.test',
      STAFF_COGNITO_APP_CLIENT_ID: staffAuditAppClientId,
      STAFF_COGNITO_ISSUER: 'https://cognito-idp.ca-central-1.amazonaws.com/api-staff-audit-pool',
      STAFF_COGNITO_USER_POOL_ID: staffAuditUserPoolId,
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

test('staff audit API lists tenant events with filters, pagination, and safe JSON', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupStaffAuditRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi();

    try {
      const list = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?limit=2&date_from=2026-01-01&date_to=2026-01-01`,
        'api-staff-audit-list',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const nextPage = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?limit=2&offset=2&date_from=2026-01-01&date_to=2026-01-01`,
        'api-staff-audit-next-page',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const filtered = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?auction_id=${fixture.tenantA.auctionId}&lot_id=${fixture.tenantA.lotId}&bidder_profile_id=${fixture.tenantA.bidderProfileId}&action=proof.uploaded&date_from=2026-01-01&date_to=2026-01-01`,
        'api-staff-audit-filtered',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const crossTenantFilter = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?auction_id=${fixture.tenantB.auctionId}`,
        'api-staff-audit-cross-filter',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const selectedTenantDenied = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantBId}/audit-events?date_from=2026-01-01&date_to=2026-01-02`,
        'api-staff-audit-cross-selected',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const requiredActions = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?limit=50&date_from=2026-01-01&date_to=2026-01-02`,
        'api-staff-audit-required-actions',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const unknownAction = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?action=unknown.action`,
        'api-staff-audit-unknown-action',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const unknownBidderFilter = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?action=unknown.action&bidder_profile_id=${fixture.tenantA.bidderProfileId}`,
        'api-staff-audit-unknown-bidder-filter',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const invalidFilter = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events?auction_id=not-a-uuid`,
        'api-staff-audit-invalid-filter',
        { authorization: `Bearer ${staffAuditToken}` },
      );
      const missingStaffToken = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events`,
        'api-staff-audit-missing-token',
      );
      const bidderDenied = await requestJson(
        api.port,
        'GET',
        `/staff/tenants/${fixture.tenantAId}/audit-events`,
        'api-staff-audit-bidder-denied',
        { authorization: 'Bearer api-staff-audit-bidder-token' },
      );

      assert.equal(list.statusCode, 200);
      assert.equal(list.body.auditEvents.length, 2);
      assert.equal(list.body.auditEvents[0].action, 'proof.uploaded');
      assert.equal(list.body.auditEvents[1].action, 'bid.accepted');
      assert.deepEqual(list.body.pagination, {
        limit: 2,
        nextOffset: 2,
        offset: 0,
      });
      assert.equal(nextPage.statusCode, 200);
      assert.deepEqual(
        nextPage.body.auditEvents.map((event) => event.action),
        ['email.sent'],
      );
      assert.deepEqual(nextPage.body.pagination, {
        limit: 2,
        nextOffset: null,
        offset: 2,
      });
      assert.deepEqual(Object.keys(list.body.auditEvents[0]).sort(), [
        'action',
        'actorLabel',
        'actorType',
        'actorUserId',
        'afterState',
        'auctionId',
        'auctionRegistrationId',
        'beforeState',
        'bidderProfileId',
        'createdAt',
        'id',
        'lotId',
        'metadata',
        'reason',
        'requestId',
        'tenantId',
      ]);
      assert.equal(list.body.auditEvents[0].tenantId, fixture.tenantAId);
      assert.equal(list.body.auditEvents[0].metadata, null);
      assert.equal(list.body.auditEvents[0].afterState, null);
      assert.deepEqual(list.body.auditEvents[1].metadata, { amount: 150 });

      assert.equal(filtered.statusCode, 200);
      assert.equal(filtered.body.auditEvents.length, 1);
      assert.equal(filtered.body.auditEvents[0].action, 'proof.uploaded');
      assert.equal(crossTenantFilter.statusCode, 200);
      assert.deepEqual(crossTenantFilter.body.auditEvents, []);
      assert.equal(selectedTenantDenied.statusCode, 403);
      assert.equal(selectedTenantDenied.body.error, 'staff_tenant_membership_not_found');
      assert.equal(requiredActions.statusCode, 200);
      assert.deepEqual(
        requiredAuditActions.filter(
          (action) =>
            !new Set(requiredActions.body.auditEvents.map((event) => event.action)).has(action),
        ),
        [],
      );
      assert.equal(unknownAction.statusCode, 200);
      assert.equal(unknownAction.body.auditEvents.length, 1);
      assert.equal(unknownAction.body.auditEvents[0].bidderProfileId, null);
      assert.equal(unknownAction.body.auditEvents[0].auctionRegistrationId, null);
      assert.equal(unknownAction.body.auditEvents[0].metadata, null);
      assert.equal(unknownBidderFilter.statusCode, 200);
      assert.deepEqual(unknownBidderFilter.body.auditEvents, []);
      assert.equal(invalidFilter.statusCode, 400);
      assert.equal(invalidFilter.body.error, 'invalid_staff_audit_filter');
      assert.equal(missingStaffToken.statusCode, 401);
      assert.equal(missingStaffToken.body.error, 'staff_auth_missing');
      assert.equal(bidderDenied.statusCode, 401);
      assertNoForbiddenTerms([
        list.body,
        nextPage.body,
        filtered.body,
        crossTenantFilter.body,
        selectedTenantDenied.body,
        requiredActions.body,
        unknownAction.body,
        unknownBidderFilter.body,
        invalidFilter.body,
      ]);
    } finally {
      api.apiProcess.kill();
      await cleanupStaffAuditRows(client);
    }
  });
});
