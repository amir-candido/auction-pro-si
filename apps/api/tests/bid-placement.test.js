import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { authorizeWebSocketSubscription } from '../src/websocket-subscription-auth.ts';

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
const bidderUserPoolId = 'api-bid-placement-pool';
const bidderAppClientId = 'api-bid-placement-client';
const bidderToken = 'api-bid-placement-token';
const bidderEmail = 'api-bid-placement-bidder@example.test';
const bidderSub = 'api-bid-placement-bidder-sub';
const secondBidderToken = 'api-bid-placement-second-token';
const secondBidderEmail = 'api-bid-placement-second-bidder@example.test';
const secondBidderSub = 'api-bid-placement-second-bidder-sub';
const auctionTitles = [
  'API Bid Placement Auction A',
  'API Bid Placement Auction B',
  'API Bid Placement Competitive A',
  'API Bid Placement Duplicate A',
  'API Bid Placement Reject A',
  'API Bid Placement Reuse A',
  'API Bid Placement Eligibility A',
  'API Bid Placement Limit A',
  'API Bid Placement Proxy A',
  'API Bid Placement Rollback A',
  'API Bid Placement Soft Close A',
];
const forbiddenLogTerms = [
  bidderToken,
  bidderSub,
  secondBidderToken,
  secondBidderSub,
  'Authorization',
  'Bearer',
  'payment_reference',
  'postgres://',
  'private/proof-key',
  'raw-payment-evidence',
  's3_object_key',
  'local_password',
  'local_migrator_password',
];

function assertNoForbiddenLogTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenLogTerms) {
    assert.equal(serialized.includes(term), false, `bid placement log leaked ${term}`);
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
        hostname: '127.0.0.1',
        method,
        path: requestPath,
        port,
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before bid placement API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
}

async function cleanupRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query('select id from users where email = any($1::citext[])', [
    [bidderEmail, secondBidderEmail],
  ]);
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-bid-placement-cleanup-${slug}`);
      await client.query(
        `
        delete from proxy_bid_maximums
        where tenant_id = $1
          and lot_id in (
            select l.id
            from lots l
            join auctions a on a.tenant_id = l.tenant_id and a.id = l.auction_id
            where l.tenant_id = $1
              and a.title = any($2::text[])
          )
        `,
        [tenantId, auctionTitles],
      );
      await client.query(
        `
        delete from bid_idempotency_keys
        where tenant_id = $1
          and lot_id in (
            select l.id
            from lots l
            join auctions a on a.tenant_id = l.tenant_id and a.id = l.auction_id
            where l.tenant_id = $1
              and a.title = any($2::text[])
          )
        `,
        [tenantId, auctionTitles],
      );
      await client.query(
        `
        delete from bid_attempts
        where tenant_id = $1
          and lot_id in (
            select l.id
            from lots l
            join auctions a on a.tenant_id = l.tenant_id and a.id = l.auction_id
            where l.tenant_id = $1
              and a.title = any($2::text[])
          )
        `,
        [tenantId, auctionTitles],
      );
      await client.query(
        `
        delete from bids
        where tenant_id = $1
          and lot_id in (
            select l.id
            from lots l
            join auctions a on a.tenant_id = l.tenant_id and a.id = l.auction_id
            where l.tenant_id = $1
              and a.title = any($2::text[])
          )
        `,
        [tenantId, auctionTitles],
      );
      await client.query(
        `
        delete from email_outbox
        where tenant_id = $1
          and auction_id in (
            select id
            from auctions
            where tenant_id = $1
              and title = any($2::text[])
          )
        `,
        [tenantId, auctionTitles],
      );
      await client.query(
        `
        delete from broadcast_outbox
        where tenant_id = $1
          and auction_id in (
            select id
            from auctions
            where tenant_id = $1
              and title = any($2::text[])
          )
        `,
        [tenantId, auctionTitles],
      );
      await client.query(
        `
        delete from audit_events
        where tenant_id = $1
          and (
            request_id like 'api-bid-placement-%'
            or auction_id in (
              select id
              from auctions
              where tenant_id = $1
                and title = any($2::text[])
            )
          )
        `,
        [tenantId, auctionTitles],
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
        [tenantId, auctionTitles],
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
        [tenantId, auctionTitles],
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
    [[bidderEmail, secondBidderEmail]],
  );
  await client.query('delete from users where email = any($1::citext[])', [
    [bidderEmail, secondBidderEmail],
  ]);
}

async function seedFixture(client, title = 'API Bid Placement Auction A') {
  const tenants = await tenantMap(client);
  const userId = await insertUserAndIdentity(client);
  const secondUserId = await insertUserAndIdentity(client, {
    cognitoSub: secondBidderSub,
    email: secondBidderEmail,
  });
  const tenantAId = tenants.get('tenant-a');
  const tenantBId = tenants.get('tenant-b');
  const profileAId = await insertBidderProfile(client, tenantAId, userId);
  const secondProfileAId = await insertBidderProfile(
    client,
    tenantAId,
    secondUserId,
    secondBidderEmail,
  );
  const auctionAId = await insertAuction(client, tenantAId, title);
  const lotAId = await insertLot(client, tenantAId, auctionAId, '1');
  const closedLotAId = await insertClosedLot(client, tenantAId, auctionAId, '2');
  const secondLotAId = await insertLot(client, tenantAId, auctionAId, '3');
  const registrationAId = await insertRegistration(client, tenantAId, {
    auctionId: auctionAId,
    bidderProfileId: profileAId,
    userId,
  });
  const secondRegistrationAId = await insertRegistration(client, tenantAId, {
    auctionId: auctionAId,
    bidderProfileId: secondProfileAId,
    userId: secondUserId,
  });
  const auctionBId = await insertAuction(client, tenantBId, 'API Bid Placement Auction B');
  const lotBId = await insertLot(client, tenantBId, auctionBId, '1');

  return {
    auctionAId,
    auctionBId,
    closedLotAId,
    lotAId,
    lotBId,
    profileAId,
    registrationAId,
    secondProfileAId,
    secondLotAId,
    secondRegistrationAId,
    secondUserId,
    tenantAId,
    tenantBId,
    tenants,
    userId,
  };
}

async function insertUserAndIdentity(client, options = {}) {
  const email = options.email || bidderEmail;
  const cognitoSub = options.cognitoSub || bidderSub;
  const result = await client.query(
    `
    insert into users (email, status)
    values ($1, 'active')
    returning id
    `,
    [email],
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
    [result.rows[0].id, bidderUserPoolId, cognitoSub, email],
  );

  return result.rows[0].id;
}

async function insertBidderProfile(client, tenantId, userId, email = bidderEmail) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-bid-placement-profile', userId);
    const result = await client.query(
      `
      insert into bidder_profiles (
        tenant_id,
        user_id,
        first_name,
        last_name,
        email
      )
      values ($1, $2, 'API', 'Bidder', $3)
      returning id::text
      `,
      [tenantId, userId, email],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertAuction(client, tenantId, title) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-bid-placement-auction-${title}`);
    const result = await client.query(
      `
      insert into auctions (
        tenant_id,
        title,
        timezone,
        currency,
        bidding_opens_at,
        bidding_closes_at,
        status,
        published_at
      )
      values ($1, $2, 'America/Edmonton', 'CAD', now() - interval '1 hour', now() + interval '1 day', 'open', now() - interval '1 hour')
      returning id::text
      `,
      [tenantId, title],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertLot(client, tenantId, auctionId, lotNumber) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-bid-placement-lot-${lotNumber}`);
    const result = await client.query(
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
        status
      )
      values ($1, $2, $3, $4, 100, 10, now() + interval '1 day', now() + interval '1 day', 'open')
      returning id::text
      `,
      [tenantId, auctionId, lotNumber, `API bid placement lot ${lotNumber}`],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertClosedLot(client, tenantId, auctionId, lotNumber) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-bid-placement-closed-lot-${lotNumber}`);
    const result = await client.query(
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
        status
      )
      values ($1, $2, $3, $4, 100, 10, now() - interval '1 hour', now() - interval '1 hour', 'open')
      returning id::text
      `,
      [tenantId, auctionId, lotNumber, `API bid placement closed lot ${lotNumber}`],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function updateAuctionForBidTest(client, tenantId, auctionId, assignments) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-bid-placement-auction-update-${auctionId}`);
    await client.query(
      `
      update auctions
      set
        status = coalesce($2::text, status),
        soft_close_enabled = coalesce($4::boolean, soft_close_enabled),
        soft_close_trigger_seconds = coalesce($5::integer, soft_close_trigger_seconds),
        soft_close_extension_seconds = coalesce($6::integer, soft_close_extension_seconds),
        soft_close_max_extensions = case
          when $7::boolean then $8::integer
          else soft_close_max_extensions
        end,
        updated_at = now()
      where tenant_id = $1
        and id = $3
      `,
      [
        tenantId,
        assignments.status ?? null,
        auctionId,
        assignments.soft_close_enabled ?? null,
        assignments.soft_close_trigger_seconds ?? null,
        assignments.soft_close_extension_seconds ?? null,
        Object.prototype.hasOwnProperty.call(assignments, 'soft_close_max_extensions'),
        assignments.soft_close_max_extensions ?? null,
      ],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function updateLotForBidTest(client, tenantId, lotId, assignments) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-bid-placement-lot-update-${lotId}`);
    const result = await client.query(
      `
      update lots
      set
        status = coalesce($2::text, status),
        scheduled_close_at = case
          when $4::integer is null then scheduled_close_at
          else now() + ($4::integer * interval '1 second')
        end,
        effective_close_at = case
          when $5::integer is null then effective_close_at
          else now() + ($5::integer * interval '1 second')
        end,
        soft_close_extension_count = coalesce($6::integer, soft_close_extension_count),
        updated_at = now()
      where tenant_id = $1
        and id = $3
      returning effective_close_at
      `,
      [
        tenantId,
        assignments.status ?? null,
        lotId,
        assignments.scheduled_close_in_seconds ?? null,
        assignments.effective_close_in_seconds ?? null,
        assignments.soft_close_extension_count ?? null,
      ],
    );
    await client.query('commit');
    return result.rows[0] || null;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertRegistration(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-bid-placement-registration', fixture.userId);
    const result = await client.query(
      `
      insert into auction_registrations (
        tenant_id,
        auction_id,
        bidder_profile_id,
        user_id,
        registration_status,
        accepted_terms_at,
        max_winning_lot_limit,
        readiness_status
      )
      values ($1, $2, $3, $4, 'approved', now(), 3, 'ready')
      returning id::text
      `,
      [tenantId, fixture.auctionId, fixture.bidderProfileId, fixture.userId],
    );

    await client.query('select * from recalculate_registration_readiness($1)', [result.rows[0].id]);
    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function updateRegistrationForBidTest(client, tenantId, registrationId, assignments) {
  await client.query('begin');

  try {
    await setTenantContext(
      client,
      tenantId,
      `api-bid-placement-registration-update-${registrationId}`,
    );
    await client.query(
      `
      update auction_registrations
      set
        registration_status = coalesce($2::text, registration_status),
        proof_status = coalesce($3::text, proof_status),
        deposit_status = coalesce($4::text, deposit_status),
        manual_blocked = coalesce($5::boolean, manual_blocked),
        max_winning_lot_limit = coalesce($6::integer, max_winning_lot_limit),
        current_leading_lot_count = coalesce($7::integer, current_leading_lot_count),
        total_winning_lot_count = coalesce($8::integer, total_winning_lot_count),
        updated_at = now()
      where tenant_id = $1
        and id = $9
      `,
      [
        tenantId,
        assignments.registration_status ?? null,
        assignments.proof_status ?? null,
        assignments.deposit_status ?? null,
        assignments.manual_blocked ?? null,
        assignments.max_winning_lot_limit ?? null,
        assignments.current_leading_lot_count ?? null,
        assignments.total_winning_lot_count ?? null,
        registrationId,
      ],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function bidState(client, tenantId, lotId, registrationId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-bid-placement-state');
    const result = await client.query(
      `
      select
        (select count(*)::int from bids where tenant_id = $1 and lot_id = $2) as bid_count,
        (select count(*)::int from email_outbox where tenant_id = $1 and lot_id = $2) as email_count,
        (select count(*)::int from broadcast_outbox where tenant_id = $1 and lot_id = $2) as broadcast_count,
        (select count(*)::int from audit_events where tenant_id = $1 and lot_id = $2) as total_audit_count,
        (select response_payload from bid_idempotency_keys where tenant_id = $1 and lot_id = $2 order by created_at limit 1) as retained_response,
        (
          select count(*)::int
          from audit_events
          where tenant_id = $1
            and lot_id = $2
            and action in ('bid.accepted', 'bidder.became_leading_bidder')
        ) as audit_count,
        (
          select count(*)::int
          from bid_attempts
          where tenant_id = $1
            and lot_id = $2
        ) as bid_attempt_count,
        (
          select count(*)::int
          from bid_idempotency_keys
          where tenant_id = $1
            and lot_id = $2
        ) as idempotency_count,
        b.idempotency_key,
        b.request_id as bid_request_id,
        l.current_bid_amount::text,
        l.bid_count as lot_bid_count,
        l.effective_close_at,
        l.soft_close_extension_count,
        (
          select count(*)::int
          from audit_events
          where tenant_id = $1
            and lot_id = $2
            and action = 'lot.close_extended'
        ) as close_extended_audit_count,
        l.current_leading_bidder_profile_id::text,
        l.current_leading_auction_registration_id::text,
        ar.manual_blocked,
        ar.max_winning_lot_limit,
        ar.current_leading_lot_count,
        ar.total_winning_lot_count
      from lots l
      left join lateral (
        select idempotency_key, request_id
        from bids
        where tenant_id = l.tenant_id
          and lot_id = l.id
        order by created_at desc
        limit 1
      ) b on true
      join auction_registrations ar
        on ar.tenant_id = l.tenant_id
        and ar.id = $3
      where l.tenant_id = $1
        and l.id = $2
      `,
      [tenantId, lotId, registrationId],
    );
    await client.query('commit');
    return result.rows[0];
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function secondsBetween(later, earlier) {
  return Math.round((new Date(later).getTime() - new Date(earlier).getTime()) / 1000);
}

function apiEnv(overrides = {}) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    BIDDER_AUTH_TEST_BEARER_TOKEN: bidderToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    BIDDER_AUTH_TEST_COGNITO_SUB: bidderSub,
    BIDDER_AUTH_TEST_EMAIL: bidderEmail,
    BIDDER_COGNITO_APP_CLIENT_ID: bidderAppClientId,
    BIDDER_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${bidderUserPoolId}`,
    BIDDER_COGNITO_USER_POOL_ID: bidderUserPoolId,
    ...overrides,
  };
}

function secondBidderApiEnv() {
  return apiEnv({
    BIDDER_AUTH_TEST_BEARER_TOKEN: secondBidderToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    BIDDER_AUTH_TEST_COGNITO_SUB: secondBidderSub,
    BIDDER_AUTH_TEST_EMAIL: secondBidderEmail,
  });
}

async function startApi(envOverrides = {}) {
  const apiProcess = spawn(process.execPath, ['--experimental-strip-types', apiEntrypoint], {
    cwd: repoRoot,
    env: {
      ...process.env,
      APP_ENV: 'test',
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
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

test('bid placement API accepts an opening bid through the database function', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi(apiEnv());

    try {
      const logPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `POST /auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids` &&
          line.request_id === 'api-bid-placement-accepted',
      );
      const response = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-accepted',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-accepted',
        },
      );

      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.equal(response.body.status, 'accepted');
      assert.equal(response.body.acceptedAmount, '100.00');
      assert.equal(response.body.bidMode, 'manual');
      assert.equal(response.body.currentBidAmount, '100.00');
      assert.equal(response.body.nextRequiredBidAmount, '110.00');
      assert.deepEqual(response.body.winningLotCount, {
        currentLeadingLotCount: 1,
        isLimitReached: false,
        isLimitUnlimited: false,
        maxWinningLotLimit: 3,
        soldLotCount: 0,
        totalWinningLotCount: 1,
      });
      assert.equal(response.body.requestId, 'api-bid-placement-accepted');

      const log = await logPromise;
      assert.equal(log.status_code, 200);
      assert.equal(log.tenant_id, fixture.tenantAId);
      assertNoForbiddenLogTerms(log);

      const state = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      assert.equal(state.bid_count, 1);
      assert.equal(state.bid_attempt_count, 0);
      assert.equal(state.idempotency_count, 1);
      assert.equal(state.idempotency_key, 'api-bid-placement-accepted');
      assert.equal(state.bid_request_id, 'api-bid-placement-accepted');
      assert.equal(state.audit_count, 2);
      assert.equal(state.current_bid_amount, '100.00');
      assert.equal(state.lot_bid_count, 1);
      assert.equal(state.current_leading_bidder_profile_id, fixture.profileAId);
      assert.equal(state.current_leading_auction_registration_id, fixture.registrationAId);
      assert.equal(state.current_leading_lot_count, 1);
      assert.equal(state.total_winning_lot_count, 1);
      assert.equal(state.current_leading_lot_count >= 0, true);
      assert.equal(state.total_winning_lot_count >= 0, true);
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API passes through competitive bidding responses', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Competitive A');
    const firstBidderApi = await startApi(apiEnv());
    const secondBidderApi = await startApi(secondBidderApiEnv());

    try {
      const opening = await requestJson(
        firstBidderApi.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-competitive-opening',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-competitive-opening',
        },
      );
      const sameAmount = await requestJson(
        secondBidderApi.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-competitive-same-amount',
        {
          authorization: `Bearer ${secondBidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-competitive-same-amount',
        },
      );
      const selfRaise = await requestJson(
        firstBidderApi.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-competitive-self-raise',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '120.00',
          idempotencyKey: 'api-bid-placement-competitive-self-raise',
        },
      );
      const outbid = await requestJson(
        secondBidderApi.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-competitive-outbid',
        {
          authorization: `Bearer ${secondBidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '140.00',
          idempotencyKey: 'api-bid-placement-competitive-outbid',
        },
      );
      const crossTenantOutbid = await requestJson(
        secondBidderApi.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-competitive-cross-tenant',
        {
          authorization: `Bearer ${secondBidderToken}`,
          host: 'tenant-b.auction-pro.test',
        },
        {
          amount: '160.00',
          idempotencyKey: 'api-bid-placement-competitive-cross-tenant',
        },
      );

      assert.equal(opening.statusCode, 200);
      assert.equal(opening.body.status, 'accepted');
      assert.equal(opening.body.isCurrentLeader, true);
      assert.equal(opening.body.previousLeadingRegistrationChanged, false);
      assert.equal(opening.body.winningLotCount.currentLeadingLotCount, 1);
      assert.equal(opening.body.winningLotCount.totalWinningLotCount, 1);
      assert.equal(opening.body.requestId, 'api-bid-placement-competitive-opening');

      assert.equal(sameAmount.statusCode, 422);
      assert.equal(sameAmount.body.status, 'rejected');
      assert.equal(sameAmount.body.reason, 'BID_TOO_LOW');
      assert.equal(sameAmount.body.currentBidAmount, '100.00');
      assert.equal(sameAmount.body.nextRequiredBidAmount, '110.00');
      assertNoForbiddenLogTerms(sameAmount.body);

      assert.equal(selfRaise.statusCode, 200);
      assert.equal(selfRaise.body.status, 'accepted');
      assert.equal(selfRaise.body.isCurrentLeader, true);
      assert.equal(selfRaise.body.previousLeadingRegistrationChanged, false);
      assert.equal(selfRaise.body.currentBidAmount, '120.00');
      assert.equal(selfRaise.body.nextRequiredBidAmount, '130.00');
      assert.equal(selfRaise.body.winningLotCount.currentLeadingLotCount, 1);
      assert.equal(selfRaise.body.winningLotCount.totalWinningLotCount, 1);

      assert.equal(outbid.statusCode, 200);
      assert.equal(outbid.body.status, 'accepted');
      assert.equal(outbid.body.isCurrentLeader, true);
      assert.equal(outbid.body.previousLeadingRegistrationChanged, true);
      assert.equal(outbid.body.currentBidAmount, '140.00');
      assert.equal(outbid.body.nextRequiredBidAmount, '150.00');
      assert.equal(outbid.body.winningLotCount.currentLeadingLotCount, 1);
      assert.equal(outbid.body.winningLotCount.totalWinningLotCount, 1);
      assert.equal(outbid.body.requestId, 'api-bid-placement-competitive-outbid');

      assert.equal(crossTenantOutbid.statusCode, 404);
      assert.equal(crossTenantOutbid.body.status, 'rejected');
      assert.equal(crossTenantOutbid.body.reason, 'BIDDER_NOT_REGISTERED');

      const firstBidderState = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      const secondBidderState = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.secondRegistrationAId,
      );

      assert.equal(firstBidderState.bid_count, 3);
      assert.equal(firstBidderState.bid_attempt_count, 1);
      assert.equal(firstBidderState.idempotency_count, 4);
      assert.equal(firstBidderState.current_bid_amount, '140.00');
      assert.equal(firstBidderState.lot_bid_count, 3);
      assert.equal(firstBidderState.current_leading_bidder_profile_id, fixture.secondProfileAId);
      assert.equal(
        firstBidderState.current_leading_auction_registration_id,
        fixture.secondRegistrationAId,
      );
      assert.equal(firstBidderState.current_leading_lot_count, 0);
      assert.equal(firstBidderState.total_winning_lot_count, 0);
      assert.equal(secondBidderState.current_leading_lot_count, 1);
      assert.equal(secondBidderState.total_winning_lot_count, 1);
    } finally {
      firstBidderApi.apiProcess.kill();
      secondBidderApi.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API passes through limit count summaries and allows self-raise at limit', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Limit A');
    const api = await startApi(apiEnv());

    try {
      await updateRegistrationForBidTest(client, fixture.tenantAId, fixture.registrationAId, {
        max_winning_lot_limit: 1,
      });

      const opening = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-limit-opening',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-limit-opening',
        },
      );
      const secondLot = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.secondLotAId}/bids`,
        'api-bid-placement-limit-second-lot',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-limit-second-lot',
        },
      );
      const selfRaise = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-limit-self-raise',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '120.00',
          idempotencyKey: 'api-bid-placement-limit-self-raise',
        },
      );
      const crossTenant = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.secondLotAId}/bids`,
        'api-bid-placement-limit-cross-tenant',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-b.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-limit-cross-tenant',
        },
      );

      assert.equal(opening.statusCode, 200);
      assert.equal(opening.body.status, 'accepted');
      assert.deepEqual(opening.body.winningLotCount, {
        currentLeadingLotCount: 1,
        isLimitReached: true,
        isLimitUnlimited: false,
        maxWinningLotLimit: 1,
        soldLotCount: 0,
        totalWinningLotCount: 1,
      });

      assert.equal(secondLot.statusCode, 422);
      assert.equal(secondLot.body.status, 'rejected');
      assert.equal(secondLot.body.reason, 'LIMIT_REACHED');
      assert.equal(
        secondLot.body.message,
        'You have reached your approved winning-lot limit for this auction.',
      );
      assert.deepEqual(secondLot.body.winningLotCount, {
        currentLeadingLotCount: 1,
        isLimitReached: true,
        isLimitUnlimited: false,
        maxWinningLotLimit: 1,
        soldLotCount: 0,
        totalWinningLotCount: 1,
      });

      assert.equal(selfRaise.statusCode, 200);
      assert.equal(selfRaise.body.status, 'accepted');
      assert.equal(selfRaise.body.previousLeadingRegistrationChanged, false);
      assert.deepEqual(selfRaise.body.winningLotCount, {
        currentLeadingLotCount: 1,
        isLimitReached: true,
        isLimitUnlimited: false,
        maxWinningLotLimit: 1,
        soldLotCount: 0,
        totalWinningLotCount: 1,
      });

      assert.equal(crossTenant.statusCode, 404);
      assert.equal(crossTenant.body.status, 'rejected');
      assert.equal(crossTenant.body.reason, 'BIDDER_NOT_REGISTERED');
      assert.equal(crossTenant.body.winningLotCount, undefined);

      const firstLotState = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      const secondLotState = await bidState(
        client,
        fixture.tenantAId,
        fixture.secondLotAId,
        fixture.registrationAId,
      );

      assert.equal(firstLotState.bid_count, 2);
      assert.equal(firstLotState.current_bid_amount, '120.00');
      assert.equal(firstLotState.current_leading_lot_count, 1);
      assert.equal(firstLotState.total_winning_lot_count, 1);
      assert.equal(secondLotState.bid_count, 0);
      assert.equal(secondLotState.current_bid_amount, null);
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('legacy bidder subscription rechecks user suspension and profile ownership', async () => {
  await withMigratorDatabaseClient(async (migrator) => {
    await cleanupRows(migrator);
    const fixture = await seedFixture(migrator);
    const app = new Client({ connectionString: apiDatabaseUrl });
    await app.connect();
    const connection = {
      actorType: 'bidder',
      actorUserId: fixture.userId,
      auctionId: fixture.auctionAId,
      tenantId: fixture.tenantAId,
    };
    const check = async (actorUserId = fixture.userId) => {
      await app.query('begin');
      try {
        await app.query(
          `select set_config('app.current_tenant_id', $1, true),
          set_config('app.current_actor_type', 'bidder', true),
          set_config('app.current_actor_user_id', $2, true)`,
          [fixture.tenantAId, actorUserId],
        );
        const result = await authorizeWebSocketSubscription(app, { ...connection, actorUserId });
        await app.query('commit');
        return result;
      } catch (error) {
        await app.query('rollback');
        throw error;
      }
    };
    try {
      assert.equal(await check(), true);
      await migrator.query("update users set status = 'suspended' where id = $1", [fixture.userId]);
      assert.equal(await check(), false);
      await migrator.query('begin');
      try {
        await setTenantContext(migrator, fixture.tenantAId, 'subscription-inconsistent-fixture');
        await migrator.query('delete from auction_registrations where tenant_id = $1 and id = $2', [
          fixture.tenantAId,
          fixture.secondRegistrationAId,
        ]);
        await migrator.query(
          'update auction_registrations set user_id = $1 where tenant_id = $2 and id = $3',
          [fixture.secondUserId, fixture.tenantAId, fixture.registrationAId],
        );
        await migrator.query('commit');
      } catch (error) {
        await migrator.query('rollback');
        throw error;
      }
      assert.equal(await check(fixture.secondUserId), false);
    } finally {
      await app.end();
      await cleanupRows(migrator);
    }
  });
});

test('bid placement API replays duplicate bid requests without mutating state', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Duplicate A');
    const api = await startApi(apiEnv());

    try {
      const first = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-duplicate-first',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-duplicate',
        },
      );
      const afterFirst = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      const duplicate = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-duplicate-second',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-duplicate',
        },
      );

      assert.equal(first.statusCode, 200);
      assert.equal(first.body.status, 'accepted');
      assert.equal(first.body.bidMode, 'manual');
      assert.equal(duplicate.statusCode, 200);
      assert.equal(duplicate.body.status, 'duplicate');
      assert.equal(duplicate.body.bidMode, 'manual');
      assert.equal(duplicate.body.originalStatus, 'accepted');
      assert.equal(duplicate.body.acceptedAmount, '100.00');
      assert.equal(duplicate.body.requestId, 'api-bid-placement-duplicate-second');

      const state = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      assert.equal(state.bid_count, 1);
      assert.equal(state.bid_attempt_count, 0);
      assert.equal(state.idempotency_count, 1);
      assert.equal(state.idempotency_key, 'api-bid-placement-duplicate');
      assert.equal(state.bid_request_id, 'api-bid-placement-duplicate-first');
      assert.equal(state.audit_count, 2);
      assert.equal(state.current_bid_amount, '100.00');
      assert.equal(state.lot_bid_count, 1);
      assert.equal(state.current_leading_lot_count, 1);
      assert.equal(state.total_winning_lot_count, 1);
      assert.deepEqual(state, afterFirst, 'replay must not change bid, audit, outbox or lot state');

      await client.query("update users set status = 'suspended' where id = $1", [fixture.userId]);
      const revokedReplay = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-duplicate-revoked',
        { authorization: `Bearer ${bidderToken}`, host: 'tenant-a.auction-pro.test' },
        { amount: '100.00', idempotencyKey: 'api-bid-placement-duplicate' },
      );
      assert.equal(revokedReplay.statusCode, 403);
      assert.equal(revokedReplay.body.error, 'bidder_user_suspended');
      assert.equal('acceptedAmount' in revokedReplay.body, false);
      assert.deepEqual(
        await bidState(client, fixture.tenantAId, fixture.lotAId, fixture.registrationAId),
        afterFirst,
        'denied replay must not change the retained result or business side effects',
      );
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API passes through soft-close response data without recomputing it', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Soft Close A');
    const extendedLot = await updateLotForBidTest(client, fixture.tenantAId, fixture.lotAId, {
      effective_close_in_seconds: 90,
      scheduled_close_in_seconds: 90,
      soft_close_extension_count: 0,
    });
    const notExtendedLot = await updateLotForBidTest(
      client,
      fixture.tenantAId,
      fixture.secondLotAId,
      {
        effective_close_in_seconds: 600,
        scheduled_close_in_seconds: 600,
        soft_close_extension_count: 0,
      },
    );

    await updateAuctionForBidTest(client, fixture.tenantAId, fixture.auctionAId, {
      soft_close_enabled: true,
      soft_close_extension_seconds: 120,
      soft_close_max_extensions: 3,
      soft_close_trigger_seconds: 120,
    });

    const api = await startApi(apiEnv());

    try {
      const extended = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-soft-close-extended',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-soft-close-extended',
        },
      );
      const duplicate = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-soft-close-duplicate',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-soft-close-extended',
        },
      );
      const notExtended = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.secondLotAId}/bids`,
        'api-bid-placement-soft-close-not-extended',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-soft-close-not-extended',
        },
      );
      const rejected = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.secondLotAId}/bids`,
        'api-bid-placement-soft-close-rejected',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '90.00',
          idempotencyKey: 'api-bid-placement-soft-close-rejected',
        },
      );
      const crossTenant = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-soft-close-cross-tenant',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-b.auction-pro.test',
        },
        {
          amount: '120.00',
          idempotencyKey: 'api-bid-placement-soft-close-cross-tenant',
        },
      );

      assert.equal(extended.statusCode, 200);
      assert.equal(extended.body.status, 'accepted');
      assert.equal(extended.body.softClose.extended, true);
      assert.equal(extended.body.softClose.extensionCount, 1);
      assert.equal(
        secondsBetween(
          extended.body.softClose.previousEffectiveCloseAt,
          extendedLot.effective_close_at,
        ),
        0,
      );
      assert.equal(
        secondsBetween(extended.body.softClose.effectiveCloseAt, extendedLot.effective_close_at),
        120,
      );
      assert.equal(extended.body.requestId, 'api-bid-placement-soft-close-extended');

      assert.equal(duplicate.statusCode, 200);
      assert.equal(duplicate.body.status, 'duplicate');
      assert.equal(duplicate.body.originalStatus, 'accepted');
      assert.deepEqual(duplicate.body.softClose, extended.body.softClose);
      assert.equal(duplicate.body.requestId, 'api-bid-placement-soft-close-duplicate');

      assert.equal(notExtended.statusCode, 200);
      assert.equal(notExtended.body.status, 'accepted');
      assert.equal(notExtended.body.softClose.extended, false);
      assert.equal(notExtended.body.softClose.extensionCount, 0);
      assert.equal(
        secondsBetween(
          notExtended.body.softClose.effectiveCloseAt,
          notExtendedLot.effective_close_at,
        ),
        0,
      );

      assert.equal(rejected.statusCode, 422);
      assert.equal(rejected.body.status, 'rejected');
      assert.equal(rejected.body.reason, 'BID_TOO_LOW');
      assert.equal(rejected.body.softClose, undefined);

      assert.equal(crossTenant.statusCode, 404);
      assert.equal(crossTenant.body.status, 'rejected');
      assert.equal(crossTenant.body.reason, 'BIDDER_NOT_REGISTERED');
      assert.equal(crossTenant.body.softClose, undefined);

      const extendedState = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      const notExtendedState = await bidState(
        client,
        fixture.tenantAId,
        fixture.secondLotAId,
        fixture.registrationAId,
      );

      assert.equal(extendedState.bid_count, 1);
      assert.equal(extendedState.idempotency_count, 1);
      assert.equal(extendedState.soft_close_extension_count, 1);
      assert.equal(extendedState.close_extended_audit_count, 1);
      assert.equal(
        secondsBetween(extendedState.effective_close_at, extendedLot.effective_close_at),
        120,
      );
      assert.equal(notExtendedState.bid_count, 1);
      assert.equal(notExtendedState.bid_attempt_count, 1);
      assert.equal(notExtendedState.soft_close_extension_count, 0);
      assert.equal(notExtendedState.close_extended_audit_count, 0);
      assert.equal(
        secondsBetween(notExtendedState.effective_close_at, notExtendedLot.effective_close_at),
        0,
      );
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API rejects same idempotency key with a different amount', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Reuse A');
    const api = await startApi(apiEnv());

    try {
      const first = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-reuse-first',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-reuse',
        },
      );
      const reused = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-reuse-second',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '110.00',
          idempotencyKey: 'api-bid-placement-reuse',
        },
      );

      assert.equal(first.statusCode, 200);
      assert.equal(first.body.status, 'accepted');
      assert.equal(first.body.bidMode, 'manual');
      assert.equal(reused.statusCode, 409);
      assert.equal(reused.body.status, 'rejected');
      assert.equal(reused.body.bidMode, 'manual');
      assert.equal(reused.body.reason, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');

      const state = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      assert.equal(state.bid_count, 1);
      assert.equal(state.bid_attempt_count, 1);
      assert.equal(state.idempotency_count, 1);
      assert.equal(state.idempotency_key, 'api-bid-placement-reuse');
      assert.equal(state.bid_request_id, 'api-bid-placement-reuse-first');
      assert.equal(state.audit_count, 2);
      assert.equal(state.current_bid_amount, '100.00');
      assert.equal(state.lot_bid_count, 1);
      assert.equal(state.current_leading_lot_count, 1);
      assert.equal(state.total_winning_lot_count, 1);
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API rejects missing auth, malformed input, and client-supplied context', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Reject A');
    const api = await startApi(apiEnv());

    try {
      const missingAuth = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-missing-auth',
        {
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-missing-auth',
        },
      );
      const malformed = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-malformed',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.001',
          idempotencyKey: 'api-bid-placement-malformed',
        },
      );
      const missingIdempotencyKey = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-missing-idempotency-key',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
        },
      );
      const invalidIdempotencyKey = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-invalid-idempotency-key',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'x'.repeat(129),
        },
      );
      const contextInjection = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-context',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          auctionId: fixture.auctionBId,
          idempotencyKey: 'api-bid-placement-context',
          tenantId: fixture.tenantBId,
        },
      );

      const invalidBidMode = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-invalid-bid-mode',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          bidMode: 'automatic',
          idempotencyKey: 'api-bid-placement-invalid-bid-mode',
        },
      );

      assert.equal(missingAuth.statusCode, 401);
      assert.deepEqual(missingAuth.body, {
        error: 'bidder_auth_missing',
        request_id: 'api-bid-placement-missing-auth',
      });
      assert.equal(malformed.statusCode, 400);
      assert.deepEqual(malformed.body, {
        error: 'INVALID_AMOUNT',
        request_id: 'api-bid-placement-malformed',
      });
      assert.equal(missingIdempotencyKey.statusCode, 400);
      assert.deepEqual(missingIdempotencyKey.body, {
        error: 'MISSING_IDEMPOTENCY_KEY',
        request_id: 'api-bid-placement-missing-idempotency-key',
      });
      assert.equal(invalidIdempotencyKey.statusCode, 400);
      assert.deepEqual(invalidIdempotencyKey.body, {
        error: 'INVALID_IDEMPOTENCY_KEY',
        request_id: 'api-bid-placement-invalid-idempotency-key',
      });
      assert.equal(invalidBidMode.statusCode, 400);
      assert.deepEqual(invalidBidMode.body, {
        error: 'INVALID_BID_MODE',
        request_id: 'api-bid-placement-invalid-bid-mode',
      });
      assert.equal(contextInjection.statusCode, 400);
      assert.deepEqual(contextInjection.body, {
        error: 'invalid_request',
        request_id: 'api-bid-placement-context',
      });

      const state = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      assert.equal(state.bid_count, 0);
      assert.equal(state.bid_attempt_count, 0);
      assert.equal(state.idempotency_count, 0);
      assert.equal(state.idempotency_key, null);
      assert.equal(state.bid_request_id, null);
      assert.equal(state.audit_count, 0);
      assert.equal(state.current_bid_amount, null);
      assert.equal(state.lot_bid_count, 0);
      assert.equal(state.current_leading_lot_count, 0);
      assert.equal(state.total_winning_lot_count, 0);
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API exposes proxy bid mode without leaking private maximums in response fields', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Proxy A');
    const api = await startApi(apiEnv());

    try {
      const opening = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-proxy-opening',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '275.00',
          bidMode: 'proxy',
          idempotencyKey: 'api-bid-placement-proxy-opening',
        },
      );
      const duplicate = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-proxy-duplicate',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '275.00',
          bidMode: 'proxy',
          idempotencyKey: 'api-bid-placement-proxy-opening',
        },
      );
      const conflictingMode = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-proxy-conflict',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '275.00',
          idempotencyKey: 'api-bid-placement-proxy-opening',
        },
      );

      assert.equal(opening.statusCode, 200);
      assert.equal(opening.body.status, 'accepted');
      assert.equal(opening.body.bidMode, 'proxy');
      assert.equal(opening.body.acceptedAmount, '275.00');
      assert.equal(opening.body.currentBidAmount, '100.00');
      assert.equal(opening.body.nextRequiredBidAmount, '110.00');
      assert.equal(opening.body.isCurrentLeader, true);
      assert.equal(Object.prototype.hasOwnProperty.call(opening.body, 'maximumAmount'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(opening.body, 'proxyMaximumAmount'), false);
      assertNoForbiddenLogTerms(opening.body);

      assert.equal(duplicate.statusCode, 200);
      assert.equal(duplicate.body.status, 'duplicate');
      assert.equal(duplicate.body.bidMode, 'proxy');
      assert.equal(duplicate.body.originalStatus, 'accepted');
      assert.equal(duplicate.body.currentBidAmount, '100.00');

      assert.equal(conflictingMode.statusCode, 409);
      assert.equal(conflictingMode.body.status, 'rejected');
      assert.equal(conflictingMode.body.bidMode, 'manual');
      assert.equal(conflictingMode.body.reason, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');

      const state = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      assert.equal(state.bid_count, 1);
      assert.equal(state.current_bid_amount, '100.00');
      assert.equal(state.lot_bid_count, 1);
      assert.equal(state.current_leading_auction_registration_id, fixture.registrationAId);
      assert.equal(state.idempotency_count, 1);
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API returns rejection JSON without mutating state', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Reject A');
    const api = await startApi(apiEnv());

    try {
      const response = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-too-low',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '90.00',
          idempotencyKey: 'api-bid-placement-too-low',
        },
      );

      assert.equal(response.statusCode, 422);
      assert.equal(response.body.status, 'rejected');
      assert.equal(response.body.reason, 'BID_TOO_LOW');
      assert.equal(response.body.nextRequiredBidAmount, '100.00');
      assertNoForbiddenLogTerms(response.body);

      const closedResponse = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.closedLotAId}/bids`,
        'api-bid-placement-lot-closed',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-lot-closed',
        },
      );

      assert.equal(closedResponse.statusCode, 422);
      assert.equal(closedResponse.body.status, 'rejected');
      assert.equal(closedResponse.body.reason, 'LOT_CLOSED');
      assertNoForbiddenLogTerms(closedResponse.body);

      const state = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      assert.equal(state.bid_count, 0);
      assert.equal(state.bid_attempt_count, 1);
      assert.equal(state.idempotency_count, 1);
      assert.equal(state.idempotency_key, null);
      assert.equal(state.bid_request_id, null);
      assert.equal(state.audit_count, 0);
      assert.equal(state.current_bid_amount, null);
      assert.equal(state.lot_bid_count, 0);
      assert.equal(state.current_leading_lot_count, 0);
      assert.equal(state.total_winning_lot_count, 0);
      assert.equal(state.current_leading_lot_count >= 0, true);
      assert.equal(state.total_winning_lot_count >= 0, true);

      const closedState = await bidState(
        client,
        fixture.tenantAId,
        fixture.closedLotAId,
        fixture.registrationAId,
      );
      assert.equal(closedState.bid_count, 0);
      assert.equal(closedState.bid_attempt_count, 1);
      assert.equal(closedState.idempotency_count, 1);
      assert.equal(closedState.idempotency_key, null);
      assert.equal(closedState.bid_request_id, null);
      assert.equal(closedState.audit_count, 0);
      assert.equal(closedState.current_bid_amount, null);
      assert.equal(closedState.lot_bid_count, 0);
      assert.equal(closedState.current_leading_lot_count, 0);
      assert.equal(closedState.total_winning_lot_count, 0);
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API maps eligibility and limit rejections to stable statuses', async () => {
  const cases = [
    {
      expectedStatus: 403,
      idempotencyKey: 'api-bid-placement-blocked',
      reason: 'BIDDER_BLOCKED',
      update: { manual_blocked: true },
    },
    {
      expectedStatus: 403,
      idempotencyKey: 'api-bid-placement-proof-pending',
      reason: 'PROOF_PENDING_REVIEW',
      update: { proof_status: 'pending_review' },
    },
    {
      expectedStatus: 403,
      idempotencyKey: 'api-bid-placement-proof-rejected',
      reason: 'PROOF_REJECTED',
      update: { proof_status: 'rejected' },
    },
    {
      expectedStatus: 403,
      idempotencyKey: 'api-bid-placement-deposit-pending',
      reason: 'DEPOSIT_NOT_VERIFIED',
      update: { deposit_status: 'pending_review' },
    },
    {
      expectedStatus: 422,
      idempotencyKey: 'api-bid-placement-limit-zero',
      reason: 'LIMIT_ZERO',
      update: { max_winning_lot_limit: 0 },
    },
    {
      expectedStatus: 422,
      idempotencyKey: 'api-bid-placement-limit-reached',
      reason: 'LIMIT_REACHED',
      update: {
        current_leading_lot_count: 3,
        max_winning_lot_limit: 3,
        total_winning_lot_count: 3,
      },
    },
    {
      expectedStatus: 422,
      idempotencyKey: 'api-bid-placement-lot-not-open',
      lotUpdate: { status: 'published' },
      retained: false,
      reason: 'LOT_NOT_OPEN',
    },
    {
      auctionUpdate: { status: 'published' },
      expectedStatus: 422,
      idempotencyKey: 'api-bid-placement-auction-not-open',
      retained: false,
      reason: 'AUCTION_NOT_OPEN',
    },
  ];

  await withMigratorDatabaseClient(async (client) => {
    const api = await startApi(apiEnv());

    try {
      for (const testCase of cases) {
        await cleanupRows(client);
        const fixture = await seedFixture(client, 'API Bid Placement Eligibility A');
        if (testCase.update) {
          await updateRegistrationForBidTest(
            client,
            fixture.tenantAId,
            fixture.registrationAId,
            testCase.update,
          );
        }
        if (testCase.lotUpdate) {
          await updateLotForBidTest(client, fixture.tenantAId, fixture.lotAId, testCase.lotUpdate);
        }
        if (testCase.auctionUpdate) {
          await updateAuctionForBidTest(
            client,
            fixture.tenantAId,
            fixture.auctionAId,
            testCase.auctionUpdate,
          );
        }

        const response = await requestJson(
          api.port,
          'POST',
          `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
          testCase.idempotencyKey,
          {
            authorization: `Bearer ${bidderToken}`,
            host: 'tenant-a.auction-pro.test',
          },
          {
            amount: '100.00',
            idempotencyKey: testCase.idempotencyKey,
          },
        );

        assert.equal(response.statusCode, testCase.expectedStatus, testCase.reason);
        assert.equal(response.body.status, 'rejected');
        assert.equal(response.body.reason, testCase.reason);
        assert.equal(typeof response.body.message, 'string');
        if (testCase.reason === 'LIMIT_ZERO') {
          assert.equal(response.body.message, 'Your bidding limit has not been approved yet.');
          assert.deepEqual(response.body.winningLotCount, {
            currentLeadingLotCount: 0,
            isLimitReached: false,
            isLimitUnlimited: false,
            maxWinningLotLimit: 0,
            soldLotCount: 0,
            totalWinningLotCount: 0,
          });
        }
        if (testCase.reason === 'LIMIT_REACHED') {
          assert.equal(
            response.body.message,
            'You have reached your approved winning-lot limit for this auction.',
          );
          assert.deepEqual(response.body.winningLotCount, {
            currentLeadingLotCount: 3,
            isLimitReached: true,
            isLimitUnlimited: false,
            maxWinningLotLimit: 3,
            soldLotCount: 0,
            totalWinningLotCount: 3,
          });
        }
        assertNoForbiddenLogTerms(response.body);

        const state = await bidState(
          client,
          fixture.tenantAId,
          fixture.lotAId,
          fixture.registrationAId,
        );
        assert.equal(state.bid_count, 0, testCase.reason);
        assert.equal(state.bid_attempt_count, testCase.retained === false ? 0 : 1, testCase.reason);
        assert.equal(state.idempotency_count, 1, testCase.reason);
        assert.equal(state.audit_count, 0, testCase.reason);
        assert.equal(state.current_bid_amount, null, testCase.reason);
        assert.equal(state.lot_bid_count, 0, testCase.reason);
        assert.equal(
          state.current_leading_lot_count,
          testCase.reason === 'LIMIT_REACHED' ? 3 : 0,
          testCase.reason,
        );
        assert.equal(
          state.total_winning_lot_count,
          testCase.reason === 'LIMIT_REACHED' ? 3 : 0,
          testCase.reason,
        );
        if (testCase.reason === 'BIDDER_BLOCKED') {
          assert.equal(state.manual_blocked, true);
        }
      }
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});

test('bid placement API fails cross-tenant bids and rolls back unexpected errors', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client, 'API Bid Placement Rollback A');
    const api = await startApi(apiEnv());

    try {
      const crossTenant = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionBId}/lots/${fixture.lotBId}/bids`,
        'api-bid-placement-cross-tenant',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-cross-tenant',
        },
      );
      const rollback = await requestJson(
        api.port,
        'POST',
        `/auctions/${fixture.auctionAId}/lots/${fixture.lotAId}/bids`,
        'api-bid-placement-forced-rollback',
        {
          authorization: `Bearer ${bidderToken}`,
          host: 'tenant-a.auction-pro.test',
          'x-auctionpro-test-force-bid-rollback': 'true',
        },
        {
          amount: '100.00',
          idempotencyKey: 'api-bid-placement-forced-rollback',
        },
      );

      assert.equal(crossTenant.statusCode, 404);
      assert.equal(crossTenant.body.status, 'rejected');
      assert.equal(crossTenant.body.reason, 'BIDDER_NOT_REGISTERED');
      assert.equal(rollback.statusCode, 500);
      assert.deepEqual(rollback.body, {
        message: 'We could not safely place your bid. Please refresh and try again.',
        request_id: 'api-bid-placement-forced-rollback',
        reason: 'SYSTEM_ERROR',
        status: 'rejected',
      });

      const state = await bidState(
        client,
        fixture.tenantAId,
        fixture.lotAId,
        fixture.registrationAId,
      );
      assert.equal(state.bid_count, 0);
      assert.equal(state.bid_attempt_count, 0);
      assert.equal(state.idempotency_count, 0);
      assert.equal(state.idempotency_key, null);
      assert.equal(state.bid_request_id, null);
      assert.equal(state.audit_count, 0);
      assert.equal(state.current_bid_amount, null);
      assert.equal(state.lot_bid_count, 0);
      assert.equal(state.current_leading_lot_count, 0);
      assert.equal(state.total_winning_lot_count, 0);
    } finally {
      api.apiProcess.kill();
      await cleanupRows(client);
    }
  });
});
