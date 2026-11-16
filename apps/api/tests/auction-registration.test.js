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
const bidderRegistrationUserPoolId = 'api-auction-registration-pool';
const bidderRegistrationAppClientId = 'api-auction-registration-client';
const bidderRegistrationToken = 'api-auction-registration-token';
const bidderRegistrationEmails = [
  'api-auction-registration-active@example.test',
  'api-auction-registration-other@example.test',
  'api-auction-registration-no-profile@example.test',
];
const testAuctionTitles = [
  'API Bidder Registration Published A',
  'API Bidder Registration Open A',
  'API Bidder Registration Draft A',
  'API Bidder Registration Published B',
  'API Bidder Readiness Matrix A',
];
const forbiddenAuctionRegistrationLogTerms = [
  bidderRegistrationToken,
  'Authorization',
  'Bearer',
  'api-auction-registration-active-sub',
  'raw-proof-text',
  'deposit-secret',
  'postgres://',
  'local_password',
  'local_migrator_password',
];

function assertNoForbiddenRegistrationLogTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenAuctionRegistrationLogTerms) {
    assert.equal(serialized.includes(term), false, `auction registration log leaked ${term}`);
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before auction registration API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupAuctionRegistrationRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [bidderRegistrationEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-auction-registration-cleanup-${slug}`);
      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and request_id like 'api-auction-registration-%'
        `,
        [tenantId],
      );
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
        [tenantId, testAuctionTitles],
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
    [bidderRegistrationEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [
    bidderRegistrationEmails,
  ]);
}

async function seedAuctionRegistrationRows(client) {
  const tenants = await tenantMap(client);
  const activeUserId = await insertUserAndIdentity(client, {
    cognitoSub: 'api-auction-registration-active-sub',
    email: 'api-auction-registration-active@example.test',
  });
  const otherUserId = await insertUserAndIdentity(client, {
    cognitoSub: 'api-auction-registration-other-sub',
    email: 'api-auction-registration-other@example.test',
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'api-auction-registration-no-profile-sub',
    email: 'api-auction-registration-no-profile@example.test',
  });

  const activeProfileAId = await insertBidderProfile(
    client,
    tenants.get('tenant-a'),
    activeUserId,
    {
      email: 'api-auction-registration-active@example.test',
      firstName: 'Active',
    },
  );
  const activeProfileBId = await insertBidderProfile(
    client,
    tenants.get('tenant-b'),
    activeUserId,
    {
      email: 'api-auction-registration-active@example.test',
      firstName: 'ActiveB',
    },
  );
  const otherProfileAId = await insertBidderProfile(client, tenants.get('tenant-a'), otherUserId, {
    email: 'api-auction-registration-other@example.test',
    firstName: 'Other',
  });
  const publishedAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-auction-registration-seed-published-a',
    status: 'published',
    title: 'API Bidder Registration Published A',
  });
  const openAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-auction-registration-seed-open-a',
    status: 'open',
    title: 'API Bidder Registration Open A',
  });
  const draftAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-auction-registration-seed-draft-a',
    status: 'draft',
    title: 'API Bidder Registration Draft A',
  });
  const publishedBId = await insertAuction(client, tenants.get('tenant-b'), {
    requestId: 'api-auction-registration-seed-published-b',
    status: 'published',
    title: 'API Bidder Registration Published B',
  });

  return {
    activeProfileAId,
    activeProfileBId,
    activeUserId,
    draftAId,
    openAId,
    otherProfileAId,
    otherUserId,
    publishedAId,
    publishedBId,
    tenants,
  };
}

async function insertUserAndIdentity(client, fixture) {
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
    values ($1, 'cognito', $2, $3, 'bidder', $4)
    `,
    [userResult.rows[0].id, bidderRegistrationUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return userResult.rows[0].id;
}

async function insertBidderProfile(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-auction-registration-profile-${userId}`, userId);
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
      values ($1, $2, $3, 'Bidder', $4, '+1 555 0140', 'CA')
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
        published_at
      )
      values ($1, $2, $3, 'America/Edmonton', 'CAD', $4, $5, $6, $7)
      returning id::text
      `,
      [
        tenantId,
        fixture.title,
        `${fixture.title} description`,
        '2026-08-01T16:00:00.000Z',
        '2026-08-02T16:00:00.000Z',
        fixture.status,
        fixture.status === 'draft' ? null : '2026-07-01T12:00:00.000Z',
      ],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertAuctionRegistration(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(
      client,
      tenantId,
      fixture.requestId || 'api-auction-registration-readiness-seed',
      fixture.userId,
    );
    const result = await client.query(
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
        is_limit_unlimited,
        current_leading_lot_count,
        sold_lot_count,
        total_winning_lot_count,
        readiness_status,
        readiness_blockers
      )
      values (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8,
        $9,
        $10,
        $11,
        $12,
        $13,
        $14,
        $15,
        'awaiting_review',
        '{}'
      )
      returning id::text
      `,
      [
        tenantId,
        fixture.auctionId,
        fixture.bidderProfileId,
        fixture.userId,
        fixture.registrationStatus || 'approved',
        fixture.acceptedTermsAt === undefined
          ? '2026-07-09T12:00:00.000Z'
          : fixture.acceptedTermsAt,
        fixture.proofStatus || 'not_required',
        fixture.depositStatus || 'not_required',
        fixture.verifiedDepositAmount === undefined ? null : fixture.verifiedDepositAmount,
        fixture.verifiedDepositCurrency === undefined ? null : fixture.verifiedDepositCurrency,
        fixture.maxWinningLotLimit === undefined ? 2 : fixture.maxWinningLotLimit,
        fixture.isLimitUnlimited || false,
        fixture.currentLeadingLotCount || 0,
        fixture.soldLotCount || 0,
        fixture.totalWinningLotCount || 0,
      ],
    );

    await client.query('select * from recalculate_registration_readiness($1)', [result.rows[0].id]);
    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function updateRegistrationReadinessState(client, tenantId, registrationId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(
      client,
      tenantId,
      fixture.requestId || 'api-auction-registration-readiness-update',
      fixture.actorUserId || '',
    );
    await client.query(
      `
      update auction_registrations
      set
        registration_status = $3,
        accepted_terms_at = $4,
        proof_status = $5,
        deposit_status = $6,
        verified_deposit_amount = $7,
        verified_deposit_currency = $8,
        max_winning_lot_limit = $9,
        is_limit_unlimited = $10,
        current_leading_lot_count = $11,
        sold_lot_count = $12,
        total_winning_lot_count = $13,
        manual_blocked = $14,
        manual_block_reason = case when $14 then 'manual review' else null end,
        manual_blocked_at = case when $14 then now() else null end,
        manual_blocked_by_user_id = null
      where tenant_id = $1
        and id = $2
      `,
      [
        tenantId,
        registrationId,
        fixture.registrationStatus || 'approved',
        fixture.acceptedTermsAt === undefined
          ? '2026-07-09T12:00:00.000Z'
          : fixture.acceptedTermsAt,
        fixture.proofStatus || 'not_required',
        fixture.depositStatus || 'not_required',
        fixture.verifiedDepositAmount === undefined ? null : fixture.verifiedDepositAmount,
        fixture.verifiedDepositCurrency === undefined ? null : fixture.verifiedDepositCurrency,
        fixture.maxWinningLotLimit === undefined ? 2 : fixture.maxWinningLotLimit,
        fixture.isLimitUnlimited || false,
        fixture.currentLeadingLotCount || 0,
        fixture.soldLotCount || 0,
        fixture.totalWinningLotCount || 0,
        fixture.manualBlocked || false,
      ],
    );
    await client.query('select * from recalculate_registration_readiness($1)', [registrationId]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function updateBidderProfileStatus(client, tenantId, bidderProfileId, status, requestId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, requestId);
    await client.query(
      `
      update bidder_profiles
      set status = $3
      where tenant_id = $1
        and id = $2
      `,
      [tenantId, bidderProfileId, status],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function bidderRegistrationApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    BIDDER_COGNITO_APP_CLIENT_ID: bidderRegistrationAppClientId,
    BIDDER_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${bidderRegistrationUserPoolId}`,
    BIDDER_COGNITO_USER_POOL_ID: bidderRegistrationUserPoolId,
    BIDDER_AUTH_TEST_BEARER_TOKEN: bidderRegistrationToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    BIDDER_AUTH_TEST_COGNITO_SUB: cognitoSub,
    BIDDER_AUTH_TEST_EMAIL: 'auction-registration-token-email@example.test',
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

test('auction registration API creates, reads, accepts terms, audits, and handles duplicates', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupAuctionRegistrationRows(client);
    const fixtures = await seedAuctionRegistrationRows(client);
    const api = await startApi(bidderRegistrationApiEnv('api-auction-registration-active-sub'));

    try {
      const createLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `POST /auctions/${fixtures.publishedAId}/registration` &&
          line.request_id === 'api-auction-registration-create',
      );
      const createResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.publishedAId}/registration`,
        'api-auction-registration-create',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(createResponse.statusCode, 201);
      assert.equal(createResponse.headers['cache-control'], 'no-store');
      assert.equal(createResponse.body.requestId, 'api-auction-registration-create');
      assert.deepEqual(Object.keys(createResponse.body.registration).sort(), [
        'acceptedTermsAt',
        'auctionId',
        'auctionRegistrationId',
        'bidderProfileId',
        'createdAt',
        'depositStatus',
        'proofStatus',
        'readinessStatus',
        'registrationStatus',
        'tenantId',
        'updatedAt',
      ]);
      assert.equal(createResponse.body.registration.auctionId, fixtures.publishedAId);
      assert.equal(createResponse.body.registration.bidderProfileId, fixtures.activeProfileAId);
      assert.equal(createResponse.body.registration.tenantId, fixtures.tenants.get('tenant-a'));
      assert.equal(createResponse.body.registration.registrationStatus, 'pending');
      assert.equal(createResponse.body.registration.acceptedTermsAt, null);
      assert.equal(createResponse.body.registration.proofStatus, 'not_required');
      assert.equal(createResponse.body.registration.depositStatus, 'not_required');
      assert.equal(createResponse.body.registration.readinessStatus, 'awaiting_review');
      assert.match(createResponse.body.registration.auctionRegistrationId, /^[0-9a-f-]{36}$/);
      assert.equal(JSON.stringify(createResponse.body).includes(bidderRegistrationToken), false);
      assert.equal(
        JSON.stringify(createResponse.body).includes('api-auction-registration-active-sub'),
        false,
      );

      const createLog = await createLogPromise;
      assert.equal(createLog.result, 'ok');
      assert.equal(createLog.status_code, 201);
      assert.equal(createLog.tenant_id, fixtures.tenants.get('tenant-a'));
      assert.equal(createLog.error_code, null);
      assert.equal(JSON.stringify(createLog).includes(bidderRegistrationToken), false);
      assertNoForbiddenRegistrationLogTerms(createLog);

      const duplicateResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.publishedAId}/registration`,
        'api-auction-registration-duplicate',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(duplicateResponse.statusCode, 201);
      assert.equal(
        duplicateResponse.body.registration.auctionRegistrationId,
        createResponse.body.registration.auctionRegistrationId,
      );

      const readResponse = await requestJson(
        api.port,
        'GET',
        `/auctions/${fixtures.publishedAId}/registration`,
        'api-auction-registration-read',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(readResponse.statusCode, 200);
      assert.equal(readResponse.headers['cache-control'], 'no-store');
      assert.deepEqual(readResponse.body.registration, createResponse.body.registration);

      const termsLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `POST /auctions/${fixtures.publishedAId}/registration/accept-terms` &&
          line.request_id === 'api-auction-registration-terms',
      );
      const termsResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.publishedAId}/registration/accept-terms`,
        'api-auction-registration-terms',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(termsResponse.statusCode, 200);
      assert.equal(termsResponse.headers['cache-control'], 'no-store');
      assert.equal(
        termsResponse.body.registration.auctionRegistrationId,
        createResponse.body.registration.auctionRegistrationId,
      );
      assert.match(termsResponse.body.registration.acceptedTermsAt, /^\d{4}-\d{2}-\d{2}T/);
      assertNoForbiddenRegistrationLogTerms(await termsLogPromise);

      await client.query('begin');

      try {
        await setTenantContext(
          client,
          fixtures.tenants.get('tenant-a'),
          'api-auction-registration-audit-read',
        );
        const registrationCount = await client.query(
          `
          select count(*)::int as count
          from auction_registrations
          where tenant_id = $1
            and auction_id = $2
            and bidder_profile_id = $3
          `,
          [fixtures.tenants.get('tenant-a'), fixtures.publishedAId, fixtures.activeProfileAId],
        );
        const auditRows = await client.query(
          `
          select
            action,
            auction_id::text as auction_id,
            bidder_profile_id::text as bidder_profile_id,
            auction_registration_id::text as auction_registration_id,
            actor_type,
            request_id,
            after_state
          from audit_events
          where tenant_id = $1
            and request_id = any($2::text[])
          order by created_at, action
          `,
          [
            fixtures.tenants.get('tenant-a'),
            ['api-auction-registration-create', 'api-auction-registration-terms'],
          ],
        );

        assert.equal(registrationCount.rows[0].count, 1);
        assert.equal(auditRows.rowCount, 2);
        assert.deepEqual(
          auditRows.rows.map((row) => row.action),
          ['bidder.registered', 'bidder.terms_accepted'],
        );
        for (const row of auditRows.rows) {
          assert.equal(row.auction_id, fixtures.publishedAId);
          assert.equal(row.bidder_profile_id, fixtures.activeProfileAId);
          assert.equal(
            row.auction_registration_id,
            createResponse.body.registration.auctionRegistrationId,
          );
          assert.equal(row.actor_type, 'bidder');
        }
        assert.equal(
          auditRows.rows[0].after_state.auction_registration_id,
          createResponse.body.registration.auctionRegistrationId,
        );
        assert.equal(
          auditRows.rows[1].after_state.auction_registration_id,
          createResponse.body.registration.auctionRegistrationId,
        );

        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupAuctionRegistrationRows(client);
    }
  });
});

test('auction registration API records one terms-acceptance audit event for concurrent requests', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupAuctionRegistrationRows(client);
    const fixtures = await seedAuctionRegistrationRows(client);
    const registrationId = await insertAuctionRegistration(
      client,
      fixtures.tenants.get('tenant-a'),
      {
        auctionId: fixtures.publishedAId,
        bidderProfileId: fixtures.activeProfileAId,
        acceptedTermsAt: null,
        requestId: 'api-auction-registration-terms-race-registration',
        userId: fixtures.activeUserId,
      },
    );
    const api = await startApi(bidderRegistrationApiEnv('api-auction-registration-active-sub'));

    try {
      const requests = await Promise.all(
        ['api-auction-registration-terms-race-a', 'api-auction-registration-terms-race-b'].map(
          (requestId) =>
            requestJson(
              api.port,
              'POST',
              `/auctions/${fixtures.publishedAId}/registration/accept-terms`,
              requestId,
              {
                authorization: `Bearer ${bidderRegistrationToken}`,
                host: 'tenant-a.auction-pro.test',
              },
            ),
        ),
      );

      for (const response of requests) {
        assert.equal(response.statusCode, 200, JSON.stringify(response.body));
        assert.equal(response.body.registration.auctionRegistrationId, registrationId);
        assert.match(response.body.registration.acceptedTermsAt, /^\d{4}-\d{2}-\d{2}T/);
      }

      await client.query('begin');

      try {
        await setTenantContext(
          client,
          fixtures.tenants.get('tenant-a'),
          'api-auction-registration-terms-race-audit-read',
        );
        const auditRows = await client.query(
          `
          select request_id
          from audit_events
          where tenant_id = $1
            and auction_registration_id = $2
            and action = 'bidder.terms_accepted'
          order by created_at
          `,
          [fixtures.tenants.get('tenant-a'), registrationId],
        );

        assert.equal(auditRows.rowCount, 1);
        assert.equal(
          [
            'api-auction-registration-terms-race-a',
            'api-auction-registration-terms-race-b',
          ].includes(auditRows.rows[0].request_id),
          true,
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    } finally {
      api.apiProcess.kill();
      await cleanupAuctionRegistrationRows(client);
    }
  });
});

test('auction registration API allows open auctions and hides draft, missing, and cross-tenant auctions', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupAuctionRegistrationRows(client);
    const fixtures = await seedAuctionRegistrationRows(client);
    const api = await startApi(bidderRegistrationApiEnv('api-auction-registration-active-sub'));

    try {
      const openResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.openAId}/registration`,
        'api-auction-registration-open',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const draftResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.draftAId}/registration`,
        'api-auction-registration-draft',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const crossTenantResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.publishedBId}/registration`,
        'api-auction-registration-cross-tenant',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const missingResponse = await requestJson(
        api.port,
        'GET',
        '/auctions/00000000-0000-4000-8000-000000000001/registration',
        'api-auction-registration-missing',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(openResponse.statusCode, 201);
      assert.equal(openResponse.body.registration.auctionId, fixtures.openAId);
      assert.equal(draftResponse.statusCode, 404);
      assert.deepEqual(draftResponse.body, {
        error: 'auction_not_found',
        request_id: 'api-auction-registration-draft',
      });
      assert.equal(crossTenantResponse.statusCode, 404);
      assert.deepEqual(crossTenantResponse.body, {
        error: 'auction_not_found',
        request_id: 'api-auction-registration-cross-tenant',
      });
      assert.equal(missingResponse.statusCode, 404);
      assert.deepEqual(missingResponse.body, {
        error: 'auction_not_found',
        request_id: 'api-auction-registration-missing',
      });
    } finally {
      api.apiProcess.kill();
      await cleanupAuctionRegistrationRows(client);
    }
  });
});

test('auction registration API requires auth/profile and hides another bidder registration', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupAuctionRegistrationRows(client);
    const fixtures = await seedAuctionRegistrationRows(client);
    const activeApi = await startApi(
      bidderRegistrationApiEnv('api-auction-registration-active-sub'),
    );
    const otherApi = await startApi(bidderRegistrationApiEnv('api-auction-registration-other-sub'));
    const noProfileApi = await startApi(
      bidderRegistrationApiEnv('api-auction-registration-no-profile-sub'),
    );

    try {
      const createResponse = await requestJson(
        activeApi.port,
        'POST',
        `/auctions/${fixtures.publishedAId}/registration`,
        'api-auction-registration-owner-create',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const otherReadResponse = await requestJson(
        otherApi.port,
        'GET',
        `/auctions/${fixtures.publishedAId}/registration`,
        'api-auction-registration-other-read',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const noProfileResponse = await requestJson(
        noProfileApi.port,
        'POST',
        `/auctions/${fixtures.publishedAId}/registration`,
        'api-auction-registration-no-profile',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const missingAuthResponse = await requestJson(
        activeApi.port,
        'POST',
        `/auctions/${fixtures.publishedAId}/registration`,
        'api-auction-registration-missing-auth',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(createResponse.statusCode, 201);
      assert.equal(createResponse.body.registration.bidderProfileId, fixtures.activeProfileAId);
      assert.equal(otherReadResponse.statusCode, 404);
      assert.deepEqual(otherReadResponse.body, {
        error: 'auction_registration_not_found',
        request_id: 'api-auction-registration-other-read',
      });
      assert.equal(noProfileResponse.statusCode, 404);
      assert.deepEqual(noProfileResponse.body, {
        error: 'bidder_profile_not_found',
        request_id: 'api-auction-registration-no-profile',
      });
      assert.equal(missingAuthResponse.statusCode, 401);
      assert.deepEqual(missingAuthResponse.body, {
        error: 'bidder_auth_missing',
        request_id: 'api-auction-registration-missing-auth',
      });
    } finally {
      activeApi.apiProcess.kill();
      otherApi.apiProcess.kill();
      noProfileApi.apiProcess.kill();
      await cleanupAuctionRegistrationRows(client);
    }
  });
});

test('auction registration API rejects client-supplied tenant and registration context', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupAuctionRegistrationRows(client);
    const fixtures = await seedAuctionRegistrationRows(client);
    const api = await startApi(bidderRegistrationApiEnv('api-auction-registration-active-sub'));

    try {
      const queryContextResponse = await requestJson(
        api.port,
        'GET',
        `/auctions/${fixtures.publishedAId}/registration?tenant_id=${fixtures.tenants.get('tenant-b')}`,
        'api-auction-registration-query-context',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const bodyContextLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `POST /auctions/${fixtures.publishedAId}/registration/accept-terms` &&
          line.request_id === 'api-auction-registration-body-context',
      );
      const bodyContextResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixtures.publishedAId}/registration/accept-terms`,
        'api-auction-registration-body-context',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          auction_registration_id: '00000000-0000-4000-8000-000000000001',
          bidder_profile_id: fixtures.otherProfileAId,
          deposit_secret: 'deposit-secret',
          proof_document_text: 'raw-proof-text',
          tenantId: fixtures.tenants.get('tenant-b'),
        },
      );
      const bodyContextLog = await bodyContextLogPromise;

      assert.equal(queryContextResponse.statusCode, 400);
      assert.deepEqual(queryContextResponse.body, {
        error: 'invalid_request',
        request_id: 'api-auction-registration-query-context',
      });
      assert.equal(bodyContextResponse.statusCode, 400);
      assert.deepEqual(bodyContextResponse.body, {
        error: 'invalid_request',
        request_id: 'api-auction-registration-body-context',
      });
      assert.equal(bodyContextLog.status_code, 400);
      assert.equal(bodyContextLog.error_code, 'invalid_bidder_context');
      assertNoForbiddenRegistrationLogTerms(bodyContextLog);
    } finally {
      api.apiProcess.kill();
      await cleanupAuctionRegistrationRows(client);
    }
  });
});

test('bidder readiness API returns safe summaries for ready and non-ready registration states', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupAuctionRegistrationRows(client);
    const fixtures = await seedAuctionRegistrationRows(client);
    const readinessAuctionId = await insertAuction(client, fixtures.tenants.get('tenant-a'), {
      requestId: 'api-auction-registration-readiness-auction',
      status: 'published',
      title: 'API Bidder Readiness Matrix A',
    });
    const registrationId = await insertAuctionRegistration(
      client,
      fixtures.tenants.get('tenant-a'),
      {
        auctionId: readinessAuctionId,
        bidderProfileId: fixtures.activeProfileAId,
        depositStatus: 'verified',
        proofStatus: 'verified',
        requestId: 'api-auction-registration-readiness-registration',
        userId: fixtures.activeUserId,
        verifiedDepositAmount: 1250,
        verifiedDepositCurrency: 'CAD',
      },
    );
    const api = await startApi(bidderRegistrationApiEnv('api-auction-registration-active-sub'));

    try {
      const readyResponse = await requestJson(
        api.port,
        'GET',
        `/auctions/${readinessAuctionId}/registration/readiness`,
        'api-auction-registration-readiness-ready',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(readyResponse.statusCode, 200, JSON.stringify(readyResponse.body));
      assert.equal(readyResponse.headers['cache-control'], 'no-store');
      assert.equal(readyResponse.body.requestId, 'api-auction-registration-readiness-ready');
      assert.deepEqual(Object.keys(readyResponse.body.readiness).sort(), [
        'auctionId',
        'auctionRegistrationId',
        'bidderProfileId',
        'blockers',
        'counts',
        'deposit',
        'limit',
        'proof',
        'readinessStatus',
        'registrationStatus',
        'tenantId',
        'terms',
      ]);
      assert.equal(readyResponse.body.readiness.auctionRegistrationId, registrationId);
      assert.equal(readyResponse.body.readiness.auctionId, readinessAuctionId);
      assert.equal(readyResponse.body.readiness.bidderProfileId, fixtures.activeProfileAId);
      assert.equal(readyResponse.body.readiness.registrationStatus, 'approved');
      assert.equal(readyResponse.body.readiness.readinessStatus, 'ready');
      assert.deepEqual(readyResponse.body.readiness.blockers, []);
      assert.deepEqual(readyResponse.body.readiness.deposit, {
        status: 'verified',
        verifiedAmount: '1250.00',
        verifiedCurrency: 'CAD',
      });
      assert.deepEqual(readyResponse.body.readiness.limit, {
        isUnlimited: false,
        maxWinningLotLimit: 2,
      });
      assert.deepEqual(readyResponse.body.readiness.counts, {
        currentLeadingLotCount: 0,
        soldLotCount: 0,
        totalWinningLotCount: 0,
      });
      assert.equal(JSON.stringify(readyResponse.body).includes('canBid'), false);
      assert.equal(JSON.stringify(readyResponse.body).includes('bidUrl'), false);
      assertNoForbiddenRegistrationLogTerms(readyResponse.body);

      const scenarios = [
        {
          blockers: ['registration_pending', 'terms_not_accepted', 'limit_zero'],
          expectedStatus: 'awaiting_review',
          requestId: 'api-auction-registration-readiness-pending',
          update: {
            acceptedTermsAt: null,
            maxWinningLotLimit: null,
            registrationStatus: 'pending',
          },
        },
        {
          blockers: ['deposit_missing'],
          expectedStatus: 'awaiting_deposit',
          requestId: 'api-auction-registration-readiness-deposit',
          update: { depositStatus: 'missing' },
        },
        {
          blockers: ['proof_awaiting_review', 'deposit_awaiting_review'],
          expectedStatus: 'awaiting_review',
          requestId: 'api-auction-registration-readiness-review',
          update: { depositStatus: 'pending_review', proofStatus: 'pending_review' },
        },
        {
          blockers: ['registration_rejected'],
          expectedStatus: 'rejected',
          requestId: 'api-auction-registration-readiness-rejected',
          update: { registrationStatus: 'rejected' },
        },
        {
          blockers: ['manual_blocked'],
          expectedStatus: 'blocked',
          requestId: 'api-auction-registration-readiness-blocked',
          update: { manualBlocked: true },
        },
        {
          blockers: ['account_issue'],
          expectedStatus: 'account_issue',
          profileStatus: 'suspended',
          requestId: 'api-auction-registration-readiness-account-issue',
          update: {},
        },
        {
          blockers: ['limit_zero'],
          expectedStatus: 'awaiting_review',
          requestId: 'api-auction-registration-readiness-limit-zero',
          update: { maxWinningLotLimit: 0 },
        },
        {
          blockers: ['limit_reached'],
          expectedStatus: 'limit_reached',
          requestId: 'api-auction-registration-readiness-limit-reached',
          update: {
            currentLeadingLotCount: 2,
            maxWinningLotLimit: 2,
            totalWinningLotCount: 2,
          },
        },
        {
          blockers: [],
          expectedStatus: 'ready',
          requestId: 'api-auction-registration-readiness-unlimited',
          update: {
            currentLeadingLotCount: 4,
            isLimitUnlimited: true,
            maxWinningLotLimit: null,
            totalWinningLotCount: 4,
          },
        },
      ];

      for (const scenario of scenarios) {
        if (scenario.profileStatus) {
          await updateBidderProfileStatus(
            client,
            fixtures.tenants.get('tenant-a'),
            fixtures.activeProfileAId,
            scenario.profileStatus,
            scenario.requestId,
          );
        }

        await updateRegistrationReadinessState(
          client,
          fixtures.tenants.get('tenant-a'),
          registrationId,
          scenario.update,
        );

        const response = await requestJson(
          api.port,
          'GET',
          `/auctions/${readinessAuctionId}/registration/readiness`,
          scenario.requestId,
          {
            authorization: `Bearer ${bidderRegistrationToken}`,
            host: 'tenant-a.auction-pro.test',
          },
        );

        assert.equal(response.statusCode, 200, JSON.stringify(response.body));
        assert.equal(response.body.readiness.readinessStatus, scenario.expectedStatus);
        assert.deepEqual(
          response.body.readiness.blockers.map((blocker) => blocker.code),
          scenario.blockers,
        );
        assert.equal(
          response.body.readiness.blockers.every((blocker) => blocker.message.length > 0),
          true,
        );
        assert.equal(JSON.stringify(response.body).includes('staff_notes'), false);
        assert.equal(JSON.stringify(response.body).includes('s3ObjectKey'), false);
        assert.equal(JSON.stringify(response.body).includes('viewUrl'), false);
        assert.equal(JSON.stringify(response.body).includes('placeBid'), false);
        assertNoForbiddenRegistrationLogTerms(response.body);

        if (scenario.profileStatus) {
          await updateBidderProfileStatus(
            client,
            fixtures.tenants.get('tenant-a'),
            fixtures.activeProfileAId,
            'active',
            `${scenario.requestId}-reset`,
          );
        }
      }
    } finally {
      api.apiProcess.kill();
      await cleanupAuctionRegistrationRows(client);
    }
  });
});

test('bidder readiness API denies missing, cross-tenant, cross-bidder, and client-supplied context', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupAuctionRegistrationRows(client);
    const fixtures = await seedAuctionRegistrationRows(client);
    await insertAuctionRegistration(client, fixtures.tenants.get('tenant-a'), {
      auctionId: fixtures.publishedAId,
      bidderProfileId: fixtures.activeProfileAId,
      requestId: 'api-auction-registration-readiness-owner-seed',
      userId: fixtures.activeUserId,
    });
    const activeApi = await startApi(
      bidderRegistrationApiEnv('api-auction-registration-active-sub'),
    );
    const otherApi = await startApi(bidderRegistrationApiEnv('api-auction-registration-other-sub'));
    const noProfileApi = await startApi(
      bidderRegistrationApiEnv('api-auction-registration-no-profile-sub'),
    );

    try {
      const queryContextResponse = await requestJson(
        activeApi.port,
        'GET',
        `/auctions/${fixtures.publishedAId}/registration/readiness?auction_registration_id=00000000-0000-4000-8000-000000000001&tenant_id=${fixtures.tenants.get('tenant-b')}`,
        'api-auction-registration-readiness-query-context',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const otherBidderResponse = await requestJson(
        otherApi.port,
        'GET',
        `/auctions/${fixtures.publishedAId}/registration/readiness`,
        'api-auction-registration-readiness-other-bidder',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const crossTenantResponse = await requestJson(
        activeApi.port,
        'GET',
        `/auctions/${fixtures.publishedBId}/registration/readiness`,
        'api-auction-registration-readiness-cross-tenant',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const missingRegistrationResponse = await requestJson(
        activeApi.port,
        'GET',
        `/auctions/${fixtures.openAId}/registration/readiness`,
        'api-auction-registration-readiness-missing-registration',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const noProfileResponse = await requestJson(
        noProfileApi.port,
        'GET',
        `/auctions/${fixtures.publishedAId}/registration/readiness`,
        'api-auction-registration-readiness-no-profile',
        {
          authorization: `Bearer ${bidderRegistrationToken}`,
          host: 'tenant-a.auction-pro.test',
        },
      );
      const missingAuthResponse = await requestJson(
        activeApi.port,
        'GET',
        `/auctions/${fixtures.publishedAId}/registration/readiness`,
        'api-auction-registration-readiness-missing-auth',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(queryContextResponse.statusCode, 400);
      assert.deepEqual(queryContextResponse.body, {
        error: 'invalid_request',
        request_id: 'api-auction-registration-readiness-query-context',
      });
      assert.equal(otherBidderResponse.statusCode, 404);
      assert.deepEqual(otherBidderResponse.body, {
        error: 'auction_registration_not_found',
        request_id: 'api-auction-registration-readiness-other-bidder',
      });
      assert.equal(crossTenantResponse.statusCode, 404);
      assert.deepEqual(crossTenantResponse.body, {
        error: 'auction_not_found',
        request_id: 'api-auction-registration-readiness-cross-tenant',
      });
      assert.equal(missingRegistrationResponse.statusCode, 404);
      assert.deepEqual(missingRegistrationResponse.body, {
        error: 'auction_registration_not_found',
        request_id: 'api-auction-registration-readiness-missing-registration',
      });
      assert.equal(noProfileResponse.statusCode, 404);
      assert.deepEqual(noProfileResponse.body, {
        error: 'bidder_profile_not_found',
        request_id: 'api-auction-registration-readiness-no-profile',
      });
      assert.equal(missingAuthResponse.statusCode, 401);
      assert.deepEqual(missingAuthResponse.body, {
        error: 'bidder_auth_missing',
        request_id: 'api-auction-registration-readiness-missing-auth',
      });
      assertNoForbiddenRegistrationLogTerms([
        queryContextResponse.body,
        otherBidderResponse.body,
        crossTenantResponse.body,
        missingRegistrationResponse.body,
        noProfileResponse.body,
        missingAuthResponse.body,
      ]);
    } finally {
      activeApi.apiProcess.kill();
      otherApi.apiProcess.kill();
      noProfileApi.apiProcess.kill();
      await cleanupAuctionRegistrationRows(client);
    }
  });
});
