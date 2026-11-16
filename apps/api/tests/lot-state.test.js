import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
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
const bidderUserPoolId = 'api-lot-state-pool';
const bidderAppClientId = 'api-lot-state-client';
const bidderToken = 'api-lot-state-token';
const bidderEmail = 'api-lot-state-bidder@example.test';
const bidderSub = 'api-lot-state-bidder-sub';
const secondBidderEmail = 'api-lot-state-second-bidder@example.test';
const secondBidderSub = 'api-lot-state-second-bidder-sub';
const auctionTitles = [
  'API Lot State Public A',
  'API Lot State Closing A',
  'API Lot State Finalizing A',
  'API Lot State Sold A',
  'API Lot State Winning A',
  'API Lot State Outbid A',
  'API Lot State Limit A',
  'API Lot State Blocked A',
  'API Lot State Tenant B',
];
const forbiddenPayloadTerms = [
  bidderEmail,
  bidderSub,
  secondBidderEmail,
  secondBidderSub,
  'bidderProfileId',
  'bidder_profile_id',
  'auctionRegistrationId',
  'auction_registration_id',
  'current_leading_auction_registration_id',
  'current_leading_bidder_profile_id',
];
const forbiddenLogTerms = [
  bidderToken,
  bidderEmail,
  bidderSub,
  secondBidderEmail,
  secondBidderSub,
  'Authorization',
  'Bearer',
  'postgres://',
  'local_password',
  'local_migrator_password',
];

function assertNoForbiddenTerms(value, terms) {
  const serialized = JSON.stringify(value);

  for (const term of terms) {
    assert.equal(serialized.includes(term), false, `lot state output leaked ${term}`);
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

function requestJson(port, requestPath, requestId, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        headers: {
          'x-request-id': requestId,
          ...headers,
        },
        hostname: '127.0.0.1',
        method: 'GET',
        path: requestPath,
        port,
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
              body: JSON.parse(body),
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before lot state API tests.');
  return new Map(result.rows.map((tenant) => [tenant.slug, tenant.id]));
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

async function cleanupRows(client) {
  const tenants = await tenantMap(client);
  const userResult = await client.query('select id from users where email = any($1::citext[])', [
    [bidderEmail, secondBidderEmail],
  ]);
  const userIds = userResult.rows.map((row) => row.id);

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-lot-state-cleanup-${slug}`);
      await client.query(
        `
        update lots
        set
          current_leading_auction_registration_id = null,
          current_leading_bidder_profile_id = null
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
        delete from audit_events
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
        delete from auction_increment_tiers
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

async function seedFixture(client) {
  const tenants = await tenantMap(client);
  const tenantAId = tenants.get('tenant-a');
  const tenantBId = tenants.get('tenant-b');
  const userId = await insertUserAndIdentity(client);
  const secondUserId = await insertUserAndIdentity(client, {
    cognitoSub: secondBidderSub,
    email: secondBidderEmail,
  });
  const profileAId = await insertBidderProfile(client, tenantAId, userId, bidderEmail);
  const secondProfileAId = await insertBidderProfile(
    client,
    tenantAId,
    secondUserId,
    secondBidderEmail,
  );

  const publicAuctionId = await insertAuction(client, tenantAId, 'API Lot State Public A');
  await enableGlobalTrailingClose(client, tenantAId, publicAuctionId);
  const publicLotId = await insertLot(client, tenantAId, publicAuctionId, '1', {
    useAuctionClose: true,
  });
  const closingAuctionId = await insertAuction(client, tenantAId, 'API Lot State Closing A', {
    status: 'closing',
  });
  const closingLotId = await insertLot(client, tenantAId, closingAuctionId, '1');
  const finalizingAuctionId = await insertAuction(client, tenantAId, 'API Lot State Finalizing A');
  const finalizingLotId = await insertLot(client, tenantAId, finalizingAuctionId, '1', {
    effectiveCloseExpression: "now() - interval '1 minute'",
    scheduledCloseExpression: "now() - interval '1 minute'",
  });
  const soldAuctionId = await insertAuction(client, tenantAId, 'API Lot State Sold A', {
    status: 'closed',
  });
  const soldLotId = await insertLot(client, tenantAId, soldAuctionId, '1', {
    effectiveCloseExpression: "now() - interval '1 hour'",
    scheduledCloseExpression: "now() - interval '1 hour'",
    status: 'sold',
  });
  const winningAuctionId = await insertAuction(client, tenantAId, 'API Lot State Winning A');
  const winningLotId = await insertLot(client, tenantAId, winningAuctionId, '1', {
    minimumBidIncrement: 0.2,
  });
  const winningRegistrationId = await insertRegistration(client, tenantAId, {
    auctionId: winningAuctionId,
    bidderProfileId: profileAId,
    userId,
  });
  const outbidAuctionId = await insertAuction(client, tenantAId, 'API Lot State Outbid A');
  const outbidLotId = await insertLot(client, tenantAId, outbidAuctionId, '1');
  await insertRegistration(client, tenantAId, {
    auctionId: outbidAuctionId,
    bidderProfileId: profileAId,
    userId,
  });
  const outbidLeaderRegistrationId = await insertRegistration(client, tenantAId, {
    auctionId: outbidAuctionId,
    bidderProfileId: secondProfileAId,
    userId: secondUserId,
  });
  const limitAuctionId = await insertAuction(client, tenantAId, 'API Lot State Limit A');
  const limitLotId = await insertLot(client, tenantAId, limitAuctionId, '1');
  await insertRegistration(client, tenantAId, {
    auctionId: limitAuctionId,
    bidderProfileId: profileAId,
    currentLeadingLotCount: 1,
    maxWinningLotLimit: 1,
    readinessStatus: 'limit_reached',
    userId,
  });
  const limitLeaderRegistrationId = await insertRegistration(client, tenantAId, {
    auctionId: limitAuctionId,
    bidderProfileId: secondProfileAId,
    userId: secondUserId,
  });
  const blockedAuctionId = await insertAuction(client, tenantAId, 'API Lot State Blocked A');
  const blockedLotId = await insertLot(client, tenantAId, blockedAuctionId, '1');
  await insertRegistration(client, tenantAId, {
    auctionId: blockedAuctionId,
    bidderProfileId: profileAId,
    readinessStatus: 'blocked',
    registrationStatus: 'blocked',
    userId,
  });
  const tenantBAuctionId = await insertAuction(client, tenantBId, 'API Lot State Tenant B');
  const tenantBLotId = await insertLot(client, tenantBId, tenantBAuctionId, '1');

  await setCurrentLeader(client, tenantAId, {
    auctionId: winningAuctionId,
    bidderProfileId: profileAId,
    currentBidAmount: 100.1,
    lotId: winningLotId,
    registrationId: winningRegistrationId,
  });
  await setCurrentLeader(client, tenantAId, {
    auctionId: outbidAuctionId,
    bidderProfileId: secondProfileAId,
    lotId: outbidLotId,
    registrationId: outbidLeaderRegistrationId,
  });
  await setCurrentLeader(client, tenantAId, {
    auctionId: limitAuctionId,
    bidderProfileId: secondProfileAId,
    lotId: limitLotId,
    registrationId: limitLeaderRegistrationId,
  });

  return {
    blockedAuctionId,
    blockedLotId,
    closingAuctionId,
    closingLotId,
    finalizingAuctionId,
    finalizingLotId,
    limitAuctionId,
    limitLotId,
    outbidAuctionId,
    outbidLotId,
    publicAuctionId,
    publicLotId,
    soldAuctionId,
    soldLotId,
    tenantAId,
    tenantBAuctionId,
    tenantBId,
    tenantBLotId,
    winningAuctionId,
    winningLotId,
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

async function insertBidderProfile(client, tenantId, userId, email) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-lot-state-profile', userId);
    const result = await client.query(
      `
      insert into bidder_profiles (
        tenant_id,
        user_id,
        first_name,
        last_name,
        email
      )
      values ($1, $2, 'API', 'Lot State', $3)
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

async function insertAuction(client, tenantId, title, options = {}) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-lot-state-auction-${title}`);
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
      values ($1, $2, 'America/Edmonton', 'CAD', now() - interval '1 hour', now() + interval '1 day', $3, now() - interval '1 hour')
      returning id::text
      `,
      [tenantId, title, options.status || 'open'],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertLot(client, tenantId, auctionId, lotNumber, options = {}) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-lot-state-lot-${lotNumber}`);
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
      values (
        $1,
        $2,
        $3,
        $4,
        $6,
        $7,
        ${
          options.scheduledCloseExpression ||
          (options.useAuctionClose
            ? '(select bidding_closes_at from auctions where id = $2)'
            : "now() + interval '1 day'")
        },
        ${
          options.effectiveCloseExpression ||
          (options.useAuctionClose
            ? '(select effective_close_at from auctions where id = $2)'
            : "now() + interval '1 day'")
        },
        $5
      )
      returning id::text
      `,
      [
        tenantId,
        auctionId,
        lotNumber,
        `API lot state lot ${lotNumber}`,
        options.status || 'open',
        options.openingBidAmount ?? 100,
        options.minimumBidIncrement ?? 10,
      ],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function enableGlobalTrailingClose(client, tenantId, auctionId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-lot-state-enable-global-trailing-close');
    await client.query(
      `
      update auctions
      set
        soft_close_enabled = false,
        trailing_close_enabled = true,
        trailing_close_extension_count = 1,
        effective_close_at = bidding_closes_at + interval '2 minutes'
      where tenant_id = $1
        and id = $2
      `,
      [tenantId, auctionId],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertAuctionIncrementTier(
  client,
  tenantId,
  auctionId,
  startsAtAmount,
  incrementAmount,
) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-lot-state-tier-${startsAtAmount}`);
    await client.query(
      `
      insert into auction_increment_tiers (
        tenant_id,
        auction_id,
        starts_at_amount,
        increment_amount
      )
      values ($1, $2, $3::numeric, $4::numeric)
      `,
      [tenantId, auctionId, startsAtAmount, incrementAmount],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertRegistration(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-lot-state-registration', fixture.userId);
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
        current_leading_lot_count,
        sold_lot_count,
        total_winning_lot_count,
        readiness_status
      )
      values ($1, $2, $3, $4, $5, now(), $6, $7, 0, $7, $8)
      returning id::text
      `,
      [
        tenantId,
        fixture.auctionId,
        fixture.bidderProfileId,
        fixture.userId,
        fixture.registrationStatus || 'approved',
        fixture.maxWinningLotLimit ?? 3,
        fixture.currentLeadingLotCount ?? 0,
        fixture.readinessStatus || 'ready',
      ],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function setCurrentLeader(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-lot-state-leader-${fixture.lotId}`);
    await client.query(
      `
      update lots
      set
        current_bid_amount = $6,
        current_leading_bidder_profile_id = $4,
        current_leading_auction_registration_id = $5,
        bid_count = 1,
        updated_at = now()
      where tenant_id = $1
        and auction_id = $2
        and id = $3
      `,
      [
        tenantId,
        fixture.auctionId,
        fixture.lotId,
        fixture.bidderProfileId,
        fixture.registrationId,
        fixture.currentBidAmount ?? 100,
      ],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function lotStorageState(client, tenantId, lotId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, 'api-lot-state-storage-check');
    const result = await client.query(
      `
      select
        current_bid_amount::text,
        current_leading_auction_registration_id::text,
        bid_count
      from lots
      where tenant_id = $1
        and id = $2
      `,
      [tenantId, lotId],
    );

    await client.query('commit');
    return result.rows[0];
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function apiEnv() {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    BIDDER_AUTH_TEST_BEARER_TOKEN: bidderToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    BIDDER_AUTH_TEST_COGNITO_SUB: bidderSub,
    BIDDER_AUTH_TEST_EMAIL: bidderEmail,
    BIDDER_COGNITO_APP_CLIENT_ID: bidderAppClientId,
    BIDDER_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${bidderUserPoolId}`,
    BIDDER_COGNITO_USER_POOL_ID: bidderUserPoolId,
  };
}

async function startApi() {
  const apiProcess = spawn(process.execPath, ['--experimental-strip-types', apiEntrypoint], {
    cwd: repoRoot,
    env: {
      ...process.env,
      APP_ENV: 'test',
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      PORT: '0',
      ...apiEnv(),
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

test('lot state API returns safe public state for open, finalizing, and finalized lots', async () => {
  // Covers: AE21.9
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    await insertAuctionIncrementTier(
      client,
      fixture.tenantAId,
      fixture.publicAuctionId,
      '0.00',
      '10.00',
    );
    await insertAuctionIncrementTier(
      client,
      fixture.tenantAId,
      fixture.publicAuctionId,
      '100.00',
      '25.00',
    );
    const api = await startApi();

    try {
      const openLogPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action ===
            `GET /auctions/${fixture.publicAuctionId}/lots/${fixture.publicLotId}/state` &&
          line.request_id === 'api-lot-state-public-open',
      );
      const openResponse = await requestJson(
        api.port,
        `/auctions/${fixture.publicAuctionId}/lots/${fixture.publicLotId}/state`,
        'api-lot-state-public-open',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(openResponse.statusCode, 200);
      assert.equal(openResponse.headers['cache-control'], 'no-store');
      assert.equal(openResponse.headers.pragma, 'no-cache');
      assert.equal(openResponse.body.lotState.storedStatus, 'open');
      assert.equal(openResponse.body.lotState.displayStatus, 'open');
      assert.equal(openResponse.body.lotState.canAcceptBids, true);
      assert.equal(openResponse.body.lotState.currentBidAmount, null);
      assert.equal(openResponse.body.lotState.currentBidIncrement, '25.00');
      assert.equal(openResponse.body.lotState.currentLeader.isPresent, false);
      assert.equal(openResponse.body.lotState.nextRequiredBid, '100.00');
      assert.equal(openResponse.body.lotState.bidderState, undefined);
      assert.deepEqual(openResponse.body.lotState.trailingClose, {
        enabled: true,
        extensionCount: 1,
        reason: 'accepted_bid_in_trailing_window',
      });
      assert.equal(typeof openResponse.body.lotState.serverTime, 'string');
      assertNoForbiddenTerms(openResponse.body, forbiddenPayloadTerms);

      const openLog = await openLogPromise;
      assert.equal(openLog.status_code, 200);
      assert.equal(openLog.tenant_id, fixture.tenantAId);
      assertNoForbiddenTerms(openLog, forbiddenLogTerms);

      const closingResponse = await requestJson(
        api.port,
        `/auctions/${fixture.closingAuctionId}/lots/${fixture.closingLotId}/state`,
        'api-lot-state-closing-open',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(closingResponse.statusCode, 200);
      assert.equal(closingResponse.body.lotState.storedStatus, 'open');
      assert.equal(closingResponse.body.lotState.displayStatus, 'open');
      assert.equal(closingResponse.body.lotState.canAcceptBids, true);

      const finalizingResponse = await requestJson(
        api.port,
        `/auctions/${fixture.finalizingAuctionId}/lots/${fixture.finalizingLotId}/state`,
        'api-lot-state-finalizing',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(finalizingResponse.statusCode, 200);
      assert.equal(finalizingResponse.headers['cache-control'], 'no-store');
      assert.equal(finalizingResponse.headers.pragma, 'no-cache');
      assert.equal(
        /(?:^|,)\s*(public|max-age|s-maxage)\b/i.test(finalizingResponse.headers['cache-control']),
        false,
      );
      assert.equal(finalizingResponse.body.lotState.storedStatus, 'open');
      assert.equal(finalizingResponse.body.lotState.displayStatus, 'finalizing');
      assert.equal(finalizingResponse.body.lotState.canAcceptBids, false);
      assert.equal(
        finalizingResponse.body.lotState.message,
        'This lot is closing. Final result is being confirmed.',
      );

      const soldResponse = await requestJson(
        api.port,
        `/auctions/${fixture.soldAuctionId}/lots/${fixture.soldLotId}/state`,
        'api-lot-state-sold',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(soldResponse.statusCode, 200);
      assert.equal(soldResponse.headers['cache-control'], 'no-store');
      assert.equal(soldResponse.headers.pragma, 'no-cache');
      assert.equal(soldResponse.body.lotState.storedStatus, 'sold');
      assert.equal(soldResponse.body.lotState.displayStatus, 'sold');
      assert.equal(soldResponse.body.lotState.canAcceptBids, false);
      assert.equal(soldResponse.body.lotState.message, 'This lot has sold.');
    } finally {
      api.apiProcess.kill();
    }
  });
});

test('lot state API derives authenticated bidder state without exposing bidder identity', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi();

    try {
      const authHeaders = {
        authorization: `Bearer ${bidderToken}`,
        host: 'tenant-a.auction-pro.test',
      };
      const winningResponse = await requestJson(
        api.port,
        `/auctions/${fixture.winningAuctionId}/lots/${fixture.winningLotId}/state`,
        'api-lot-state-winning',
        authHeaders,
      );

      assert.equal(winningResponse.statusCode, 200);
      assert.equal(winningResponse.body.lotState.currentBidAmount, '100.10');
      assert.equal(winningResponse.body.lotState.currentLeader.isPresent, true);
      assert.equal(winningResponse.body.lotState.currentLeader.isAuthenticatedBidder, true);
      assert.equal(winningResponse.body.lotState.nextRequiredBid, '100.30');
      assert.equal(winningResponse.body.lotState.bidderState.status, 'winning');
      assert.equal(winningResponse.body.lotState.bidderState.isCurrentLeader, true);
      assertNoForbiddenTerms(winningResponse.body, forbiddenPayloadTerms);

      const beforeOutbidState = await lotStorageState(
        client,
        fixture.tenantAId,
        fixture.outbidLotId,
      );
      const outbidResponse = await requestJson(
        api.port,
        `/auctions/${fixture.outbidAuctionId}/lots/${fixture.outbidLotId}/state`,
        'api-lot-state-outbid',
        authHeaders,
      );
      const afterOutbidState = await lotStorageState(
        client,
        fixture.tenantAId,
        fixture.outbidLotId,
      );

      assert.equal(outbidResponse.statusCode, 200);
      assert.equal(outbidResponse.body.lotState.currentLeader.isAuthenticatedBidder, false);
      assert.equal(outbidResponse.body.lotState.bidderState.status, 'outbid');
      assert.deepEqual(afterOutbidState, beforeOutbidState);

      const limitResponse = await requestJson(
        api.port,
        `/auctions/${fixture.limitAuctionId}/lots/${fixture.limitLotId}/state`,
        'api-lot-state-limit',
        authHeaders,
      );

      assert.equal(limitResponse.statusCode, 200);
      assert.equal(limitResponse.body.lotState.bidderState.status, 'limit_reached');
      assert.equal(limitResponse.body.lotState.bidderState.limit.isLimitReached, true);
      assert.equal(limitResponse.body.lotState.bidderState.winningLotCount.totalWinningLotCount, 1);

      const blockedResponse = await requestJson(
        api.port,
        `/auctions/${fixture.blockedAuctionId}/lots/${fixture.blockedLotId}/state`,
        'api-lot-state-blocked',
        authHeaders,
      );

      assert.equal(blockedResponse.statusCode, 200);
      assert.equal(blockedResponse.body.lotState.bidderState.status, 'not_eligible');
      assert.equal(blockedResponse.body.lotState.bidderState.readinessStatus, 'blocked');
    } finally {
      api.apiProcess.kill();
    }
  });
});

test('lot state API denies cross-tenant and missing tenant context without leaking data', async () => {
  // Covers: AE21.12
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi();

    try {
      const crossTenantResponse = await requestJson(
        api.port,
        `/auctions/${fixture.tenantBAuctionId}/lots/${fixture.tenantBLotId}/state`,
        'api-lot-state-cross-tenant',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(crossTenantResponse.statusCode, 404);
      assert.equal(crossTenantResponse.body.error, 'not_found');
      assertNoForbiddenTerms(crossTenantResponse.body, forbiddenPayloadTerms);

      const missingTenantResponse = await requestJson(
        api.port,
        `/auctions/${fixture.publicAuctionId}/lots/${fixture.publicLotId}/state`,
        'api-lot-state-missing-tenant',
      );

      assert.equal(missingTenantResponse.statusCode, 404);
      assert.equal(missingTenantResponse.body.error, 'not_found');

      const clientTenantResponse = await requestJson(
        api.port,
        `/auctions/${fixture.publicAuctionId}/lots/${fixture.publicLotId}/state?tenant_id=${fixture.tenantBId}`,
        'api-lot-state-client-tenant',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(clientTenantResponse.statusCode, 400);
      assert.equal(clientTenantResponse.body.error, 'invalid_request');

      const clientTenantCamelCaseResponse = await requestJson(
        api.port,
        `/auctions/${fixture.publicAuctionId}/lots/${fixture.publicLotId}/state?tenantId=${fixture.tenantBId}`,
        'api-lot-state-client-tenant-camel',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(clientTenantCamelCaseResponse.statusCode, 400);
      assert.equal(clientTenantCamelCaseResponse.body.error, 'invalid_request');
    } finally {
      api.apiProcess.kill();
    }
  });
});
