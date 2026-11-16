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
const staffSummaryUserPoolId = 'api-staff-summary-pool';
const staffSummaryAppClientId = 'api-staff-summary-client';
const staffSummaryToken = 'api-staff-summary-token';
const staffSummaryEmails = [
  'api-staff-summary-active@example.test',
  'api-staff-summary-none@example.test',
  'api-staff-summary-inactive@example.test',
  'api-staff-summary-bidder@example.test',
  'api-staff-summary-finance@example.test',
  'api-staff-summary-review@example.test',
  'api-staff-summary-blocked@example.test',
  'api-staff-summary-limit@example.test',
];
const testAuctionTitles = ['API Staff Summary A', 'API Staff Summary B'];
const forbiddenOutputTerms = [
  staffSummaryToken,
  'Authorization',
  'Bearer',
  'staff_notes',
  'staffNotes',
  'proof',
  's3_object_key',
  'private',
  'postgres://',
  'local_password',
  'local_migrator_password',
  ...staffSummaryEmails,
];

function assertNoForbiddenTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of forbiddenOutputTerms) {
    assert.equal(serialized.includes(term), false, `staff summary output leaked ${term}`);
  }
}

function assertDashboardNoForbiddenTerms(value) {
  const serialized = JSON.stringify(value);

  for (const term of [
    staffSummaryToken,
    'Authorization',
    'Bearer',
    'staff_notes',
    'staffNotes',
    'idempotency',
    'request_metadata',
    'raw-payment-evidence',
    's3_object_key',
    'private/proof-key',
    'postgres://',
    'local_password',
    'local_migrator_password',
  ]) {
    assert.equal(serialized.includes(term), false, `staff dashboard output leaked ${term}`);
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
        hostname: '127.0.0.1',
        port,
        path: requestPath,
        method: 'GET',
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before staff summary API tests.');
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

  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-staff-summary-cleanup-${slug}`);
      await client.query(
        `
        delete from staff_memberships
        where tenant_id = $1
          and user_id in (
            select id
            from users
            where email = any($2::citext[])
          )
        `,
        [tenantId, staffSummaryEmails],
      );
      await client.query(
        `
        delete from bid_attempts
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
        delete from bids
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
        delete from email_outbox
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
        delete from audit_events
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
        delete from auction_registrations
        where tenant_id = $1
          and user_id in (
            select id
            from users
            where email = any($2::citext[])
          )
        `,
        [tenantId, staffSummaryEmails],
      );
      await client.query(
        `
        delete from bidder_profiles
        where tenant_id = $1
          and user_id in (
            select id
            from users
            where email = any($2::citext[])
          )
        `,
        [tenantId, staffSummaryEmails],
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

  const userResult = await client.query('select id from users where email = any($1::citext[])', [
    staffSummaryEmails,
  ]);
  const userIds = userResult.rows.map((row) => row.id);

  if (userIds.length > 0) {
    await client.query('delete from auth_identities where user_id = any($1::uuid[])', [userIds]);
    await client.query('delete from users where id = any($1::uuid[])', [userIds]);
  }
}

async function seedFixture(client) {
  const tenants = await tenantMap(client);
  const tenantAId = tenants.get('tenant-a');
  const tenantBId = tenants.get('tenant-b');
  const activeUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-summary-active-sub',
    email: staffSummaryEmails[0],
  });
  await insertStaffUser(client, {
    cognitoSub: 'api-staff-summary-none-sub',
    email: staffSummaryEmails[1],
  });
  const inactiveUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-summary-inactive-sub',
    email: staffSummaryEmails[2],
  });
  const financeUserId = await insertStaffUser(client, {
    cognitoSub: 'api-staff-summary-finance-sub',
    email: staffSummaryEmails[4],
  });
  const bidderUserId = await insertBidderUser(client, staffSummaryEmails[3]);
  const reviewUserId = await insertBidderUser(client, staffSummaryEmails[5]);
  const blockedUserId = await insertBidderUser(client, staffSummaryEmails[6]);
  const limitUserId = await insertBidderUser(client, staffSummaryEmails[7]);

  await insertMembership(client, tenantAId, activeUserId, 'active');
  await insertMembership(client, tenantAId, inactiveUserId, 'disabled');
  await insertMembership(client, tenantAId, financeUserId, 'active', 'finance_staff');

  const auctionAId = await insertAuction(client, tenantAId, 'API Staff Summary A', {
    status: 'closing',
  });
  const auctionBId = await insertAuction(client, tenantBId, 'API Staff Summary B');
  const soldBidderProfileId = await insertBidderProfile(client, tenantAId, bidderUserId, {
    email: staffSummaryEmails[3],
    firstName: 'Summary',
    lastName: 'Winner',
  });
  const reviewBidderProfileId = await insertBidderProfile(client, tenantAId, reviewUserId, {
    email: staffSummaryEmails[5],
    firstName: 'Pending',
    lastName: 'Review',
  });
  const blockedBidderProfileId = await insertBidderProfile(client, tenantAId, blockedUserId, {
    email: staffSummaryEmails[6],
    firstName: 'Manual',
    lastName: 'Block',
  });
  const limitBidderProfileId = await insertBidderProfile(client, tenantAId, limitUserId, {
    email: staffSummaryEmails[7],
    firstName: 'Limit',
    lastName: 'Reached',
  });
  const soldRegistrationId = await insertAuctionRegistration(
    client,
    tenantAId,
    auctionAId,
    soldBidderProfileId,
    bidderUserId,
  );
  const reviewRegistrationId = await insertAuctionRegistration(
    client,
    tenantAId,
    auctionAId,
    reviewBidderProfileId,
    reviewUserId,
    {
      readinessBlockers: ['registration_awaiting_review'],
      readinessStatus: 'awaiting_review',
      registrationStatus: 'awaiting_review',
    },
  );
  const blockedRegistrationId = await insertAuctionRegistration(
    client,
    tenantAId,
    auctionAId,
    blockedBidderProfileId,
    blockedUserId,
    {
      manualBlockReason: 'Payment evidence mismatch',
      manualBlocked: true,
      readinessBlockers: ['manual_blocked'],
      readinessStatus: 'blocked',
      registrationStatus: 'blocked',
    },
  );
  const limitRegistrationId = await insertAuctionRegistration(
    client,
    tenantAId,
    auctionAId,
    limitBidderProfileId,
    limitUserId,
    {
      currentLeadingLotCount: 2,
      maxWinningLotLimit: 2,
      readinessBlockers: ['limit_reached'],
      readinessStatus: 'limit_reached',
      soldLotCount: 0,
      totalWinningLotCount: 2,
    },
  );
  const openLotId = await insertLot(client, tenantAId, auctionAId, '1', 'open');
  await insertLot(client, tenantAId, auctionAId, '2', 'open', {
    currentBidAmount: 100.1,
    effectiveCloseExpression: "now() - interval '1 minute'",
    minimumBidIncrement: 0.2,
    scheduledCloseExpression: "now() - interval '1 minute'",
    softCloseExtensionCount: 3,
  });
  await insertLot(client, tenantAId, auctionAId, '6', 'open', {
    effectiveCloseExpression: "now() - interval '3 minutes'",
    scheduledCloseExpression: "now() - interval '3 minutes'",
  });
  await insertLot(client, tenantAId, auctionAId, '3', 'sold', {
    currentBidAmount: 123.45,
    effectiveCloseExpression: "now() - interval '1 hour'",
    finalSaleAmount: 123.45,
    finalWinnerAuctionRegistrationId: soldRegistrationId,
    finalWinnerBidderProfileId: soldBidderProfileId,
    finalizedAtExpression: "now() - interval '55 minutes'",
    scheduledCloseExpression: "now() - interval '1 hour'",
  });
  await insertLot(client, tenantAId, auctionAId, '4', 'passed', {
    effectiveCloseExpression: "now() - interval '1 hour'",
    finalizedAtExpression: "now() - interval '50 minutes'",
    scheduledCloseExpression: "now() - interval '1 hour'",
  });
  await insertLot(client, tenantAId, auctionAId, '5', 'withdrawn');
  const tenantBLotId = await insertLot(client, tenantBId, auctionBId, '1', 'open');
  await insertDashboardBidActivity(client, {
    auctionId: auctionAId,
    bidderProfileId: soldBidderProfileId,
    bidderUserId,
    lotId: openLotId,
    registrationId: soldRegistrationId,
    tenantId: tenantAId,
  });
  const emailFixture = await insertEmailOutboxFixture(client, {
    auctionAId,
    auctionBId,
    lotAId: openLotId,
    lotBId: tenantBLotId,
    registrationAId: soldRegistrationId,
    tenantAId,
    tenantBId,
  });

  return {
    auctionAId,
    auctionBId,
    ...emailFixture,
    blockedRegistrationId,
    limitRegistrationId,
    reviewRegistrationId,
    soldBidderProfileId,
    soldRegistrationId,
    tenantAId,
    tenantBId,
  };
}

async function insertEmailOutboxFixture(client, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, fixture.tenantAId, 'api-staff-summary-email-outbox-a');
    const tenantAEmailRows = await client.query(
      `
      insert into email_outbox (
        tenant_id,
        auction_id,
        lot_id,
        auction_registration_id,
        recipient_email,
        template_key,
        payload,
        status,
        retry_count,
        next_attempt_at,
        failed_at,
        last_error,
        dedupe_key
      )
      values
        (
          $1,
          $2,
          $3,
          $4,
          $5::citext,
          'lot_sold_winner',
          '{"secret":"raw-payment-evidence","s3_object_key":"private/proof-key"}'::jsonb,
          'failed',
          5,
          now() - interval '2 minutes',
          now() - interval '1 minute',
          'MessageRejected',
          'api-staff-email-winner'
        ),
        (
          $1,
          $2,
          $3,
          $4,
          $6::citext,
          'outbid_notification',
          '{"recipient":"api-staff-summary-bidder@example.test","Authorization":"Bearer secret"}'::jsonb,
          'failed',
          4,
          now() - interval '3 minutes',
          now() - interval '2 minutes',
          'https://ses.example.test/raw?email=api-staff-summary-bidder@example.test',
          'api-staff-email-outbid'
        ),
        (
          $1,
          $2,
          null,
          null,
          $7::citext,
          'auction_closed_summary',
          '{"staff_notes":"do-not-return"}'::jsonb,
          'retrying',
          2,
          now() - interval '30 seconds',
          null,
          'ThrottlingException',
          'api-staff-email-summary-retrying'
        ),
        (
          $1,
          $2,
          null,
          null,
          $8::citext,
          'auction_closed_summary',
          '{}',
          'retrying',
          1,
          now() + interval '1 hour',
          null,
          'ServiceUnavailable',
          'api-staff-email-summary-future'
        )
      returning id::text, template_key
      `,
      [
        fixture.tenantAId,
        fixture.auctionAId,
        fixture.lotAId,
        fixture.registrationAId,
        staffSummaryEmails[3],
        staffSummaryEmails[5],
        staffSummaryEmails[6],
        staffSummaryEmails[7],
      ],
    );

    await setTenantContext(client, fixture.tenantBId, 'api-staff-summary-email-outbox-b');
    const tenantBEmailRows = await client.query(
      `
      insert into email_outbox (
        tenant_id,
        auction_id,
        lot_id,
        recipient_email,
        template_key,
        payload,
        status,
        retry_count,
        next_attempt_at,
        failed_at,
        last_error,
        dedupe_key
      )
      values (
        $1,
        $2,
        $3,
        $4::citext,
        'lot_sold_winner',
        '{"secret":"tenant-b-private"}'::jsonb,
        'failed',
        3,
        now() - interval '2 minutes',
        now() - interval '1 minute',
        'TenantBFailure',
        'api-staff-email-tenant-b'
      )
      returning id::text
      `,
      [fixture.tenantBId, fixture.auctionBId, fixture.lotBId, staffSummaryEmails[3]],
    );

    await client.query('commit');
    return {
      tenantAFailedEmailId: tenantAEmailRows.rows.find(
        (row) => row.template_key === 'lot_sold_winner',
      ).id,
      tenantBFailedEmailId: tenantBEmailRows.rows[0].id,
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertBidderUser(client, email) {
  const result = await client.query(
    `
    insert into users (email, status)
    values ($1, 'active')
    returning id
    `,
    [email],
  );

  return result.rows[0].id;
}

async function insertStaffUser(client, fixture) {
  const result = await client.query(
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
    [result.rows[0].id, staffSummaryUserPoolId, fixture.cognitoSub, fixture.email],
  );

  return result.rows[0].id;
}

async function insertMembership(client, tenantId, userId, status, role = 'auction_manager') {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-summary-membership-${status}`, userId);
    await client.query(
      `
      insert into staff_memberships (tenant_id, user_id, role, status)
      values ($1, $2, $4, $3)
      `,
      [tenantId, userId, status, role],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertBidderProfile(client, tenantId, userId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(
      client,
      tenantId,
      `api-staff-summary-bidder-profile-${fixture.email}`,
      userId,
    );
    const result = await client.query(
      `
      insert into bidder_profiles (tenant_id, user_id, first_name, last_name, email)
      values ($1, $2, $3, $4, $5)
      returning id::text
      `,
      [tenantId, userId, fixture.firstName, fixture.lastName, fixture.email],
    );
    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertAuctionRegistration(
  client,
  tenantId,
  auctionId,
  bidderProfileId,
  userId,
  options = {},
) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-summary-registration-${userId}`, userId);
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
        max_winning_lot_limit,
        current_leading_lot_count,
        sold_lot_count,
        total_winning_lot_count,
        manual_blocked,
        manual_block_reason,
        manual_blocked_at,
        manual_blocked_by_user_id,
        readiness_status,
        readiness_blockers
      )
      values (
        $1,
        $2,
        $3,
        $4,
        $5,
        now() - interval '1 hour',
        'verified',
        'verified',
        $6,
        $7,
        $8,
        $9,
        $10,
        $11,
        case when $10::boolean then now() - interval '5 minutes' else null end,
        case when $10::boolean then $4::uuid else null end,
        $12,
        $13
      )
      returning id::text
      `,
      [
        tenantId,
        auctionId,
        bidderProfileId,
        userId,
        options.registrationStatus || 'approved',
        options.maxWinningLotLimit ?? 3,
        options.currentLeadingLotCount ?? 0,
        options.soldLotCount ?? 0,
        options.totalWinningLotCount ?? 0,
        options.manualBlocked ?? false,
        options.manualBlockReason ?? null,
        options.readinessStatus || 'ready',
        options.readinessBlockers || [],
      ],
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
    await setTenantContext(client, tenantId, `api-staff-summary-auction-${title}`);
    const result = await client.query(
      `
      insert into auctions (
        tenant_id,
        title,
        timezone,
        currency,
        bidding_opens_at,
        bidding_closes_at,
        soft_close_max_extensions,
        status,
        published_at
      )
      values ($1, $2, 'America/Edmonton', 'CAD', now() - interval '1 hour', now() + interval '1 day', 3, $3, now() - interval '1 hour')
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

async function insertLot(client, tenantId, auctionId, lotNumber, status, options = {}) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `api-staff-summary-lot-${lotNumber}`);
    const result = await client.query(
      `
      insert into lots (
        tenant_id,
        auction_id,
        lot_number,
        title,
        opening_bid_amount,
        minimum_bid_increment,
        current_bid_amount,
        bid_count,
        final_winner_bidder_profile_id,
        final_winner_auction_registration_id,
        final_sale_amount,
        finalized_at,
        scheduled_close_at,
        effective_close_at,
        soft_close_extension_count,
        status
      )
      values (
        $1,
        $2,
        $3,
        $4,
        $7,
        $8,
        $5,
        case when $5::numeric is null then 0 else 1 end,
        $10,
        $11,
        $12,
        ${options.finalizedAtExpression || 'null'},
        ${options.scheduledCloseExpression || "now() + interval '1 day'"},
        ${options.effectiveCloseExpression || "now() + interval '1 day'"},
        $9,
        $6
      )
      returning id::text
      `,
      [
        tenantId,
        auctionId,
        lotNumber,
        `API staff summary lot ${lotNumber}`,
        options.currentBidAmount ?? null,
        status,
        options.openingBidAmount ?? 100,
        options.minimumBidIncrement ?? 10,
        options.softCloseExtensionCount ?? 0,
        options.finalWinnerBidderProfileId ?? null,
        options.finalWinnerAuctionRegistrationId ?? null,
        options.finalSaleAmount ?? null,
      ],
    );
    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function insertDashboardBidActivity(client, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(
      client,
      fixture.tenantId,
      'api-staff-summary-dashboard-bid-activity',
      fixture.bidderUserId,
    );

    for (let index = 0; index < 27; index += 1) {
      await client.query(
        `
        insert into bids (
          tenant_id,
          auction_id,
          lot_id,
          bidder_profile_id,
          auction_registration_id,
          bidder_user_id,
          amount,
          currency,
          resulting_bid_amount,
          resulting_leading_auction_registration_id,
          idempotency_key,
          request_id,
          accepted_at,
          submitted_at
        )
        values (
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          'CAD',
          $7,
          $5,
          $8,
          $9,
          now() - ($10::int * interval '1 second'),
          now() - ($10::int * interval '1 second')
        )
        `,
        [
          fixture.tenantId,
          fixture.auctionId,
          fixture.lotId,
          fixture.bidderProfileId,
          fixture.registrationId,
          fixture.bidderUserId,
          200 + index,
          `api-staff-summary-bid-${index}`,
          `api-staff-summary-bid-${index}`,
          index,
        ],
      );
      await client.query(
        `
        insert into bid_attempts (
          tenant_id,
          auction_id,
          lot_id,
          bidder_profile_id,
          auction_registration_id,
          bidder_user_id,
          attempted_amount,
          currency,
          status,
          rejection_reason,
          idempotency_key,
          request_metadata,
          request_id,
          submitted_at
        )
        values (
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          'CAD',
          'rejected',
          'BID_TOO_LOW',
          $8,
          '{"raw-payment-evidence":"do-not-return","s3_object_key":"private/proof-key"}'::jsonb,
          $9,
          now() - ($10::int * interval '1 second')
        )
        `,
        [
          fixture.tenantId,
          fixture.auctionId,
          fixture.lotId,
          fixture.bidderProfileId,
          fixture.registrationId,
          fixture.bidderUserId,
          90 + index,
          `api-staff-summary-attempt-${index}`,
          `api-staff-summary-attempt-${index}`,
          index,
        ],
      );
    }

    await client.query(
      `
      insert into bid_attempts (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
        bidder_user_id,
        attempted_amount,
        currency,
        status,
        rejection_reason,
        idempotency_key,
        request_id
      )
      values
        ($1, $2, $3, $4, $5, $6, 120, 'CAD', 'duplicate', 'BID_TOO_LOW', 'duplicate-key', 'duplicate-request'),
        ($1, $2, $3, $4, $5, $6, 121, 'CAD', 'system_error', 'SYSTEM_ERROR', 'system-key', 'system-request')
      `,
      [
        fixture.tenantId,
        fixture.auctionId,
        fixture.lotId,
        fixture.bidderProfileId,
        fixture.registrationId,
        fixture.bidderUserId,
      ],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function staffSummaryApiEnv(cognitoSub) {
  return {
    API_DATABASE_URL: apiDatabaseUrl,
    STAFF_AUTH_TEST_BEARER_TOKEN: staffSummaryToken,
    ENABLE_TEST_AUTH_BYPASS: '1',
    STAFF_AUTH_TEST_COGNITO_SUB: cognitoSub,
    STAFF_AUTH_TEST_EMAIL: 'api-staff-summary-token-email@example.test',
    STAFF_COGNITO_APP_CLIENT_ID: staffSummaryAppClientId,
    STAFF_COGNITO_ISSUER: `https://cognito-idp.us-east-1.amazonaws.com/${staffSummaryUserPoolId}`,
    STAFF_COGNITO_USER_POOL_ID: staffSummaryUserPoolId,
  };
}

async function startApi(envOverrides) {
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

test('staff auction summary API returns a safe tenant-scoped polling summary', async () => {
  // Covers: AE21.9
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi(staffSummaryApiEnv('api-staff-summary-active-sub'));

    try {
      const logPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action ===
            `GET /staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/summary` &&
          line.request_id === 'api-staff-summary-success',
      );
      const response = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/summary`,
        'api-staff-summary-success',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.equal(response.body.summary.auction.auctionId, fixture.auctionAId);
      assert.equal(response.body.summary.auction.tenantId, fixture.tenantAId);
      assert.equal(response.body.summary.auction.status, 'closing');
      assert.equal(response.body.summary.auction.effectiveCloseAt, null);
      assert.deepEqual(response.body.summary.auction.trailingClose, {
        enabled: false,
        extensionCount: 0,
        reason: 'not_extended',
      });
      assert.deepEqual(response.body.summary.lotCounts, {
        finalizing: 2,
        open: 1,
        passed: 1,
        sold: 1,
        withdrawn: 1,
      });
      assert.equal(response.body.summary.liveLots.length, 3);
      assert.deepEqual(response.body.summary.liveLots.map((lot) => lot.displayStatus).sort(), [
        'finalizing',
        'finalizing',
        'open',
      ]);
      const finalizingLot = response.body.summary.liveLots.find(
        (lot) => lot.displayStatus === 'finalizing' && lot.currentBidAmount === '100.10',
      );
      const openLot = response.body.summary.liveLots.find((lot) => lot.displayStatus === 'open');
      assert.equal(openLot.canAcceptBids, true);
      assert.equal(openLot.softCloseExtensionCount, 0);
      assert.equal(openLot.softCloseMaxExtensionsReached, false);
      assert.equal(finalizingLot.canAcceptBids, false);
      assert.equal(finalizingLot.currentBidAmount, '100.10');
      assert.equal(finalizingLot.currentBidIncrement, '0.20');
      assert.equal(finalizingLot.nextRequiredBid, '100.30');
      assert.equal(finalizingLot.softCloseExtensionCount, 3);
      assert.equal(finalizingLot.softCloseMaxExtensionsReached, true);
      assert.equal(response.body.summary.signals.finalizingLotCount, 2);
      assert.equal(response.body.summary.signals.liveLotCount, 3);
      assert.equal(response.body.summary.signals.overdueOpenLotCount, 1);
      assert.equal(response.body.summary.overdueOpenLots.length, 1);
      assert.equal(response.body.summary.overdueOpenLots[0].tenantId, fixture.tenantAId);
      assert.equal(response.body.summary.overdueOpenLots[0].auctionId, fixture.auctionAId);
      assert.equal(
        response.body.summary.overdueOpenLots[0].message,
        'This open lot is overdue for closing. AuctionPro is retrying the close process.',
      );
      assert.equal(response.body.summary.overdueOpenLots[0].secondsSinceDue >= 120, true);
      assert.equal(response.body.summary.outcomeLots.length, 2);
      const soldLot = response.body.summary.outcomeLots.find((lot) => lot.displayStatus === 'sold');
      const passedLot = response.body.summary.outcomeLots.find(
        (lot) => lot.displayStatus === 'passed',
      );
      assert.equal(soldLot.finalOutcome.finalSaleAmount, '123.45');
      assert.equal(soldLot.finalOutcome.winnerBidderProfileId, fixture.soldBidderProfileId);
      assert.equal(soldLot.finalOutcome.winnerAuctionRegistrationId, fixture.soldRegistrationId);
      assert.equal(typeof soldLot.finalOutcome.finalizedAt, 'string');
      assert.equal(passedLot.finalOutcome.finalSaleAmount, null);
      assert.equal(passedLot.finalOutcome.winnerBidderProfileId, null);
      assert.equal(passedLot.finalOutcome.winnerAuctionRegistrationId, null);
      assert.equal(typeof passedLot.finalOutcome.finalizedAt, 'string');
      assert.equal(typeof response.body.summary.serverTime, 'string');
      assertNoForbiddenTerms(response.body);

      const log = await logPromise;
      assert.equal(log.status_code, 200);
      assert.equal(log.tenant_id, fixture.tenantAId);
      assertNoForbiddenTerms(log);
    } finally {
      api.apiProcess.kill();
    }
  });
});

test('staff dashboard summary API returns bounded tenant-scoped operational payload', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi(staffSummaryApiEnv('api-staff-summary-active-sub'));

    try {
      const logPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action ===
            `GET /staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/dashboard-summary` &&
          line.request_id === 'api-staff-dashboard-success',
      );
      const beforeSnapshot = await dashboardReadOnlySnapshot(
        client,
        fixture.tenantAId,
        fixture.auctionAId,
      );
      const response = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/dashboard-summary`,
        'api-staff-dashboard-success',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );
      const afterSnapshot = await dashboardReadOnlySnapshot(
        client,
        fixture.tenantAId,
        fixture.auctionAId,
      );

      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.deepEqual(afterSnapshot, beforeSnapshot);

      const summary = response.body.dashboardSummary;
      assert.equal(summary.auctionStatus.auctionId, fixture.auctionAId);
      assert.equal(summary.auctionStatus.tenantId, fixture.tenantAId);
      assert.equal(summary.auctionStatus.status, 'closing');
      assert.deepEqual(summary.lotCounts, {
        archived: 0,
        closing: 0,
        finalizing: 2,
        open: 1,
        passed: 1,
        published: 0,
        sold: 1,
        withdrawn: 1,
      });
      assert.deepEqual(summary.bidderReadinessCounts, {
        awaitingReview: 1,
        blocked: 1,
        limitReached: 1,
        ready: 1,
      });
      assert.equal(summary.awaitingReviewQueue.length, 1);
      assert.equal(
        summary.awaitingReviewQueue[0].auctionRegistrationId,
        fixture.reviewRegistrationId,
      );
      assert.equal(summary.blockedBidders.length, 1);
      assert.equal(summary.blockedBidders[0].auctionRegistrationId, fixture.blockedRegistrationId);
      assert.equal(summary.blockedBidders[0].manualBlock.reason, 'Payment evidence mismatch');
      assert.equal(summary.limitReachedBidders.length, 1);
      assert.equal(
        summary.limitReachedBidders[0].auctionRegistrationId,
        fixture.limitRegistrationId,
      );
      assert.equal(summary.limitReachedBidders[0].counts.totalWinningLotCount, 2);
      assert.equal(summary.limitReachedBidders[0].limit.maxWinningLotLimit, 2);
      assert.equal(summary.limitReachedBidders[0].limit.isUnlimited, false);

      assert.equal(summary.recentAcceptedBids.length, 25);
      const acceptedBid = summary.recentAcceptedBids[0];
      assert.deepEqual(Object.keys(acceptedBid).sort(), ['acceptedAt', 'amount', 'bidder', 'lot']);
      assert.deepEqual(Object.keys(acceptedBid.bidder).sort(), ['label']);
      assert.equal(acceptedBid.amount, '200.00');
      assert.equal(acceptedBid.lot.lotNumber, '1');
      assert.equal(acceptedBid.bidder.label, 'Summary Winner');
      assert.equal(summary.retainedRejectedBidAttempts.length, 25);
      const rejectedAttempt = summary.retainedRejectedBidAttempts[0];
      assert.deepEqual(Object.keys(rejectedAttempt).sort(), [
        'attemptedAt',
        'bidder',
        'lot',
        'rejectionCode',
        'rejectionMessage',
      ]);
      assert.deepEqual(Object.keys(rejectedAttempt.bidder).sort(), ['label']);
      assert.equal(
        summary.retainedRejectedBidAttempts.every(
          (attempt) => attempt.rejectionCode === 'BID_TOO_LOW',
        ),
        true,
      );
      assert.equal(
        summary.retainedRejectedBidAttempts.every(
          (attempt) => attempt.rejectionMessage === 'Bid was below the next required bid.',
        ),
        true,
      );
      assert.equal(summary.failedEmailCount.count, 4);
      assert.equal(summary.failedEmailCount.failed, 2);
      assert.equal(summary.failedEmailCount.retrying, 2);
      assert.equal(summary.failedEmailCount.status, 'available');
      assert.equal(summary.failedEmailCount.source, 'email_outbox');
      assert.equal(summary.failedEmailSummary.failedCount, 2);
      assert.equal(summary.failedEmailSummary.retryingCount, 2);
      assert.equal(summary.failedEmailSummary.backlogCount, 1);
      assert.equal(summary.failedEmailSummary.recentFailedRows.length, 2);
      assert.deepEqual(Object.keys(summary.failedEmailSummary.recentFailedRows[0]).sort(), [
        'auctionId',
        'auctionRegistrationId',
        'emailOutboxId',
        'failedAt',
        'lastError',
        'lotId',
        'notificationType',
        'retryCount',
        'templateKey',
      ]);
      assert.equal(
        summary.failedEmailSummary.recentFailedRows.some(
          (row) => row.emailOutboxId === fixture.tenantBFailedEmailId,
        ),
        false,
      );
      assert.equal(summary.closeWorkerHealth.status, 'no_signal');
      assert.equal(summary.closeWorkerHealth.source, 'not_available');
      assert.equal(summary.overdueOpenLots.length, 1);
      assert.equal(summary.overdueOpenLots[0].secondsSinceDue >= 120, true);
      assert.equal(typeof summary.serverTime, 'string');
      assertDashboardNoForbiddenTerms(response.body);

      const log = await logPromise;
      assert.equal(log.status_code, 200);
      assert.equal(log.tenant_id, fixture.tenantAId);
      assertDashboardNoForbiddenTerms(log);
    } finally {
      api.apiProcess.kill();
    }
  });
});

test('staff email outbox API returns safe tenant-scoped summary and detail', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi(staffSummaryApiEnv('api-staff-summary-active-sub'));

    try {
      const summaryResponse = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/email-outbox/failures`,
        'api-staff-email-summary-success',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(summaryResponse.statusCode, 200);
      assert.equal(summaryResponse.body.emailSummary.failedCount, 2);
      assert.equal(summaryResponse.body.emailSummary.retryingCount, 2);
      assert.equal(summaryResponse.body.emailSummary.backlogCount, 1);
      assert.equal(summaryResponse.body.emailSummary.recentFailedRows.length, 2);
      assert.equal(
        summaryResponse.body.emailSummary.recentFailedRows.some(
          (row) => row.emailOutboxId === fixture.tenantBFailedEmailId,
        ),
        false,
      );
      assert.equal(
        summaryResponse.body.emailSummary.recentFailedRows.some(
          (row) => row.emailOutboxId === fixture.tenantAFailedEmailId,
        ),
        true,
      );
      assertDashboardNoForbiddenTerms(summaryResponse.body);

      const detailResponse = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/email-outbox/failures/${fixture.tenantAFailedEmailId}`,
        'api-staff-email-detail-success',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(detailResponse.statusCode, 200);
      assert.equal(detailResponse.body.email.emailOutboxId, fixture.tenantAFailedEmailId);
      assert.equal(detailResponse.body.email.templateKey, 'lot_sold_winner');
      assert.equal(detailResponse.body.email.notificationType, 'winner');
      assert.equal(detailResponse.body.email.status, 'failed');
      assert.equal(detailResponse.body.email.lastError, 'MessageRejected');
      assert.equal(typeof detailResponse.body.email.createdAt, 'string');
      assert.equal(typeof detailResponse.body.email.failedAt, 'string');
      assert.deepEqual(Object.keys(detailResponse.body.email).sort(), [
        'auctionId',
        'auctionRegistrationId',
        'createdAt',
        'emailOutboxId',
        'failedAt',
        'lastError',
        'lotId',
        'nextAttemptAt',
        'notificationType',
        'processingStartedAt',
        'retryCount',
        'sentAt',
        'status',
        'templateKey',
      ]);
      assertDashboardNoForbiddenTerms(detailResponse.body);

      const crossTenantDetailResponse = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/email-outbox/failures/${fixture.tenantBFailedEmailId}`,
        'api-staff-email-detail-cross-tenant',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(crossTenantDetailResponse.statusCode, 404);
      assert.equal(crossTenantDetailResponse.body.error, 'email_outbox_not_found');
      assertDashboardNoForbiddenTerms(crossTenantDetailResponse.body);
    } finally {
      api.apiProcess.kill();
    }
  });
});

async function dashboardReadOnlySnapshot(client, tenantId, auctionId) {
  const result = await client.query(
    `
    select
      (select count(*)::int from auctions where tenant_id = $1 and id = $2) as auction_count,
      (select count(*)::int from lots where tenant_id = $1 and auction_id = $2) as lot_count,
      (select count(*)::int from auction_registrations where tenant_id = $1 and auction_id = $2) as registration_count,
      (select count(*)::int from bids where tenant_id = $1 and auction_id = $2) as bid_count,
      (select count(*)::int from bid_attempts where tenant_id = $1 and auction_id = $2) as bid_attempt_count,
      (select count(*)::int from audit_events where tenant_id = $1 and auction_id = $2) as audit_count,
      (select count(*)::int from email_outbox where tenant_id = $1 and auction_id = $2) as email_count,
      (select coalesce(sum(bid_count), 0)::int from lots where tenant_id = $1 and auction_id = $2) as lot_bid_count_sum,
      (select coalesce(sum(total_winning_lot_count), 0)::int from auction_registrations where tenant_id = $1 and auction_id = $2) as registration_winning_count_sum
    `,
    [tenantId, auctionId],
  );

  return result.rows[0];
}

test('staff auction summary API denies cross-tenant, missing membership, and inactive membership access', async () => {
  // Covers: AE21.12
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const activeApi = await startApi(staffSummaryApiEnv('api-staff-summary-active-sub'));
    const noMembershipApi = await startApi(staffSummaryApiEnv('api-staff-summary-none-sub'));
    const inactiveApi = await startApi(staffSummaryApiEnv('api-staff-summary-inactive-sub'));
    const financeApi = await startApi(staffSummaryApiEnv('api-staff-summary-finance-sub'));

    try {
      const crossTenantResponse = await requestJson(
        activeApi.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionBId}/summary`,
        'api-staff-summary-cross-tenant',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(crossTenantResponse.statusCode, 404);
      assert.equal(crossTenantResponse.body.error, 'auction_not_found');

      const dashboardCrossTenantResponse = await requestJson(
        activeApi.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionBId}/dashboard-summary`,
        'api-staff-dashboard-cross-tenant',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(dashboardCrossTenantResponse.statusCode, 404);
      assert.equal(dashboardCrossTenantResponse.body.error, 'auction_not_found');

      const financeResponse = await requestJson(
        financeApi.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/dashboard-summary`,
        'api-staff-dashboard-finance-forbidden',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(financeResponse.statusCode, 403);
      assert.equal(financeResponse.body.error, 'staff_dashboard_forbidden');

      const financeEmailResponse = await requestJson(
        financeApi.port,
        `/staff/tenants/${fixture.tenantAId}/email-outbox/failures`,
        'api-staff-email-finance-forbidden',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(financeEmailResponse.statusCode, 403);
      assert.equal(financeEmailResponse.body.error, 'staff_email_outbox_forbidden');

      const noMembershipResponse = await requestJson(
        noMembershipApi.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/summary`,
        'api-staff-summary-no-membership',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(noMembershipResponse.statusCode, 403);
      assert.equal(noMembershipResponse.body.error, 'staff_tenant_membership_not_found');

      const inactiveMembershipResponse = await requestJson(
        inactiveApi.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/summary`,
        'api-staff-summary-inactive-membership',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(inactiveMembershipResponse.statusCode, 403);
      assert.equal(inactiveMembershipResponse.body.error, 'staff_tenant_membership_inactive');
    } finally {
      activeApi.apiProcess.kill();
      noMembershipApi.apiProcess.kill();
      inactiveApi.apiProcess.kill();
      financeApi.apiProcess.kill();
    }
  });
});

test('staff auction summary API rejects missing auth and invalid tenant path safely', async () => {
  await withMigratorDatabaseClient(async (client) => {
    await cleanupRows(client);
    const fixture = await seedFixture(client);
    const api = await startApi(staffSummaryApiEnv('api-staff-summary-active-sub'));

    try {
      const missingAuthResponse = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/summary`,
        'api-staff-summary-missing-auth',
      );

      assert.equal(missingAuthResponse.statusCode, 401);
      assert.equal(missingAuthResponse.body.error, 'staff_auth_missing');
      assertNoForbiddenTerms(missingAuthResponse.body);

      const missingDashboardAuthResponse = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/auctions/${fixture.auctionAId}/dashboard-summary`,
        'api-staff-dashboard-missing-auth',
      );

      assert.equal(missingDashboardAuthResponse.statusCode, 401);
      assert.equal(missingDashboardAuthResponse.body.error, 'staff_auth_missing');
      assertDashboardNoForbiddenTerms(missingDashboardAuthResponse.body);

      const missingEmailAuthResponse = await requestJson(
        api.port,
        `/staff/tenants/${fixture.tenantAId}/email-outbox/failures`,
        'api-staff-email-missing-auth',
      );

      assert.equal(missingEmailAuthResponse.statusCode, 401);
      assert.equal(missingEmailAuthResponse.body.error, 'staff_auth_missing');
      assertDashboardNoForbiddenTerms(missingEmailAuthResponse.body);

      const invalidTenantResponse = await requestJson(
        api.port,
        `/staff/tenants/not-a-uuid/auctions/${fixture.auctionAId}/summary`,
        'api-staff-summary-invalid-tenant',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(invalidTenantResponse.statusCode, 400);
      assert.equal(invalidTenantResponse.body.error, 'staff_tenant_context_missing');
      assertNoForbiddenTerms(invalidTenantResponse.body);

      const invalidDashboardTenantResponse = await requestJson(
        api.port,
        `/staff/tenants/not-a-uuid/auctions/${fixture.auctionAId}/dashboard-summary`,
        'api-staff-dashboard-invalid-tenant',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(invalidDashboardTenantResponse.statusCode, 400);
      assert.equal(invalidDashboardTenantResponse.body.error, 'staff_tenant_context_missing');
      assertDashboardNoForbiddenTerms(invalidDashboardTenantResponse.body);

      const invalidEmailTenantResponse = await requestJson(
        api.port,
        `/staff/tenants/not-a-uuid/email-outbox/failures`,
        'api-staff-email-invalid-tenant',
        {
          authorization: `Bearer ${staffSummaryToken}`,
        },
      );

      assert.equal(invalidEmailTenantResponse.statusCode, 400);
      assert.equal(invalidEmailTenantResponse.body.error, 'staff_tenant_context_missing');
      assertDashboardNoForbiddenTerms(invalidEmailTenantResponse.body);
    } finally {
      api.apiProcess.kill();
    }
  });
});
