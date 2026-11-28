const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const testRunSuffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
const testTenantSlugs = [
  `place-bid-tenant-a-${testRunSuffix}`,
  `place-bid-tenant-b-${testRunSuffix}`,
];
const testEmails = [
  `place-bid-bidder-a-${testRunSuffix}@example.test`,
  `place-bid-bidder-b-${testRunSuffix}@example.test`,
  `place-bid-bidder-c-${testRunSuffix}@example.test`,
  `place-bid-staff-a-${testRunSuffix}@example.test`,
  `place-bid-staff-b-${testRunSuffix}@example.test`,
];

function connectionStringFor(name) {
  const connectionString = process.env[name];

  if (!connectionString) {
    throw new Error(`Set ${name} before running database tests.`);
  }

  return connectionString;
}

async function withClient(connectionString, callback) {
  const client = new Client({ connectionString });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function withTransaction(client, context, callback) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, context);
    const result = await callback();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function cleanupRows(client) {
  const tenantResult = await client.query(
    `
    select id, slug
    from tenants
    where slug = any($1::text[])
    `,
    [testTenantSlugs],
  );

  for (const tenant of tenantResult.rows) {
    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: `place-bid-cleanup-${tenant.slug}`,
        tenantId: tenant.id,
      },
      async () => {
        await client.query('delete from bid_idempotency_keys where tenant_id = $1', [tenant.id]);
        await client.query('delete from bid_attempts where tenant_id = $1', [tenant.id]);
        await client.query('delete from bids where tenant_id = $1', [tenant.id]);
        await client.query('delete from proxy_bid_maximums where tenant_id = $1', [tenant.id]);
        await client.query('delete from auction_increment_tiers where tenant_id = $1', [tenant.id]);
        await client.query('delete from settlement_jobs where tenant_id = $1', [tenant.id]);
        await client.query('delete from broadcast_outbox where tenant_id = $1', [tenant.id]);
        await client.query('delete from email_outbox where tenant_id = $1', [tenant.id]);
        await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
        try {
          await client.query('delete from lots where tenant_id = $1', [tenant.id]);
        } catch (error) {
          if (
            error?.code !== '23503' ||
            error?.constraint !== 'audit_events_tenant_id_auction_id_lot_id_fkey'
          ) {
            throw error;
          }

          await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
          await client.query('delete from lots where tenant_id = $1', [tenant.id]);
        }
        await client.query('delete from auction_registrations where tenant_id = $1', [tenant.id]);
        await client.query('delete from bidder_profiles where tenant_id = $1', [tenant.id]);
        await client.query('delete from staff_memberships where tenant_id = $1', [tenant.id]);
        await client.query('delete from auctions where tenant_id = $1', [tenant.id]);
      },
    );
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
    [testEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [testEmails]);
  await client.query('delete from tenants where slug = any($1::text[])', [testTenantSlugs]);
}

async function createTenant(client, slug, companyName) {
  const result = await client.query(
    `
    insert into tenants (slug, company_name)
    values ($1, $2)
    returning id
    `,
    [slug, companyName],
  );

  return result.rows[0].id;
}

async function createUser(client, email) {
  const result = await client.query(
    `
    insert into users (email)
    values ($1)
    returning id
    `,
    [email],
  );

  return result.rows[0].id;
}

async function createStaffMembership(client, tenantId, userId) {
  await client.query(
    `
    insert into staff_memberships (tenant_id, user_id, role, status)
    values ($1, $2, 'auction_manager', 'active')
    `,
    [tenantId, userId],
  );
}

async function createAuction(client, tenantId, title) {
  const result = await client.query(
    `
    insert into auctions (
      tenant_id,
      title,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      status
    )
    values ($1, $2, 'America/Edmonton', 'CAD', now() - interval '1 hour', now() + interval '1 day', 'open')
    returning id
    `,
    [tenantId, title],
  );

  return result.rows[0].id;
}

async function createLot(client, tenantId, auctionId, lotNumber) {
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
    returning id
    `,
    [tenantId, auctionId, lotNumber, `Place bid lot ${lotNumber}`],
  );

  return result.rows[0].id;
}

async function insertAuctionIncrementTier(
  client,
  tenantId,
  auctionId,
  startsAtAmount,
  incrementAmount,
) {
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
}

async function createClosedLot(client, tenantId, auctionId, lotNumber) {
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
    returning id
    `,
    [tenantId, auctionId, lotNumber, `Place bid closed lot ${lotNumber}`],
  );

  return result.rows[0].id;
}

async function createNonOpenLot(client, tenantId, auctionId, lotNumber) {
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
    values ($1, $2, $3, $4, 100, 10, now() + interval '1 day', now() + interval '1 day', 'published')
    returning id
    `,
    [tenantId, auctionId, lotNumber, `Place bid non-open lot ${lotNumber}`],
  );

  return result.rows[0].id;
}

async function createWithdrawnLot(client, tenantId, auctionId, lotNumber) {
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
    values ($1, $2, $3, $4, 100, 10, now() + interval '1 day', now() + interval '1 day', 'withdrawn')
    returning id
    `,
    [tenantId, auctionId, lotNumber, `Place bid withdrawn lot ${lotNumber}`],
  );

  return result.rows[0].id;
}

async function createBidderProfile(client, tenantId, userId, email) {
  const result = await client.query(
    `
    insert into bidder_profiles (
      tenant_id,
      user_id,
      first_name,
      last_name,
      email
    )
    values ($1, $2, 'Place', 'Bid', $3)
    returning id
    `,
    [tenantId, userId, email],
  );

  return result.rows[0].id;
}

async function createAuctionRegistration(client, tenantId, auctionId, bidderProfileId, userId) {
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
    returning id
    `,
    [tenantId, auctionId, bidderProfileId, userId],
  );

  return result.rows[0].id;
}

async function createFixture(client) {
  await cleanupRows(client);

  const tenantAId = await createTenant(client, testTenantSlugs[0], 'Place Bid Tenant A');
  const tenantBId = await createTenant(client, testTenantSlugs[1], 'Place Bid Tenant B');
  const bidderAUserId = await createUser(client, testEmails[0]);
  const bidderBUserId = await createUser(client, testEmails[1]);
  const bidderCUserId = await createUser(client, testEmails[2]);
  const staffAUserId = await createUser(client, testEmails[3]);
  const staffBUserId = await createUser(client, testEmails[4]);

  const tenantA = await withTransaction(
    client,
    {
      actorType: 'system',
      requestId: 'place-bid-fixture-a',
      tenantId: tenantAId,
    },
    async () => {
      await createStaffMembership(client, tenantAId, staffAUserId);
      const auctionId = await createAuction(client, tenantAId, 'Place Bid Auction A');
      const lotId = await createLot(client, tenantAId, auctionId, '1');
      const secondLotId = await createLot(client, tenantAId, auctionId, '2');
      const closedLotId = await createClosedLot(client, tenantAId, auctionId, '3');
      const nonOpenLotId = await createNonOpenLot(client, tenantAId, auctionId, '4');
      const withdrawnLotId = await createWithdrawnLot(client, tenantAId, auctionId, '5');
      const bidderProfileId = await createBidderProfile(
        client,
        tenantAId,
        bidderAUserId,
        testEmails[0],
      );
      const registrationId = await createAuctionRegistration(
        client,
        tenantAId,
        auctionId,
        bidderProfileId,
        bidderAUserId,
      );
      const secondBidderProfileId = await createBidderProfile(
        client,
        tenantAId,
        bidderCUserId,
        testEmails[2],
      );
      const secondRegistrationId = await createAuctionRegistration(
        client,
        tenantAId,
        auctionId,
        secondBidderProfileId,
        bidderCUserId,
      );

      return {
        auctionId,
        bidderProfileId,
        bidderUserId: bidderAUserId,
        closedLotId,
        lotId,
        nonOpenLotId,
        registrationId,
        secondBidderProfileId,
        secondBidderUserId: bidderCUserId,
        secondRegistrationId,
        secondLotId,
        staffUserId: staffAUserId,
        tenantId: tenantAId,
        withdrawnLotId,
      };
    },
  );

  const tenantB = await withTransaction(
    client,
    {
      actorType: 'system',
      requestId: 'place-bid-fixture-b',
      tenantId: tenantBId,
    },
    async () => {
      await createStaffMembership(client, tenantBId, staffBUserId);
      const auctionId = await createAuction(client, tenantBId, 'Place Bid Auction B');
      const lotId = await createLot(client, tenantBId, auctionId, '1');
      const bidderProfileId = await createBidderProfile(
        client,
        tenantBId,
        bidderBUserId,
        testEmails[1],
      );
      const registrationId = await createAuctionRegistration(
        client,
        tenantBId,
        auctionId,
        bidderProfileId,
        bidderBUserId,
      );

      return {
        auctionId,
        bidderProfileId,
        bidderUserId: bidderBUserId,
        lotId,
        registrationId,
        staffUserId: staffBUserId,
        tenantId: tenantBId,
      };
    },
  );

  return { tenantA, tenantB };
}

async function placeBid(client, fixture, overrides = {}) {
  const result = await client.query(
    `
    select place_bid($1, $2, $3, $4, $5, $6, $7::jsonb) as result
    `,
    [
      Object.prototype.hasOwnProperty.call(overrides, 'auctionId')
        ? overrides.auctionId
        : fixture.auctionId,
      Object.prototype.hasOwnProperty.call(overrides, 'lotId') ? overrides.lotId : fixture.lotId,
      Object.prototype.hasOwnProperty.call(overrides, 'bidderUserId')
        ? overrides.bidderUserId
        : fixture.bidderUserId,
      Object.prototype.hasOwnProperty.call(overrides, 'amount') ? overrides.amount : '100.00',
      Object.prototype.hasOwnProperty.call(overrides, 'idempotencyKey')
        ? overrides.idempotencyKey
        : 'place-bid-key',
      Object.prototype.hasOwnProperty.call(overrides, 'requestId')
        ? overrides.requestId
        : 'place-bid-request',
      JSON.stringify(overrides.requestMetadata || { source: 'db-test' }),
    ],
  );

  return result.rows[0].result;
}

async function readBidState(client, fixture) {
  const result = await client.query(
    `
    select
      (select count(*)::int from bids where tenant_id = $1 and lot_id = $2) as bid_count,
      (
        select count(*)::int
        from audit_events
        where tenant_id = $1
          and lot_id = $2
          and action in ('bid.accepted', 'bidder.became_leading_bidder')
      ) as audit_count,
      (
        select count(*)::int
        from audit_events
        where tenant_id = $1
          and lot_id = $2
          and action = 'bid.rejected'
      ) as rejected_audit_count,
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
      i.idempotency_key as idempotency_record_key,
      i.result_status as idempotency_result_status,
      i.response_payload as idempotency_response_payload,
      i.bid_attempt_id::text as idempotency_bid_attempt_id,
      ba.id::text as bid_attempt_id,
      ba.rejection_reason as bid_attempt_reason,
      ba.attempted_amount::text as bid_attempt_amount,
      ba.currency as bid_attempt_currency,
      ba.idempotency_key as bid_attempt_idempotency_key,
      ba.request_metadata as bid_attempt_request_metadata,
      ba.request_id as bid_attempt_request_id,
      l.current_bid_amount::text,
      l.current_leading_bidder_profile_id::text,
      l.current_leading_auction_registration_id::text,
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
      ar.current_leading_lot_count,
      ar.total_winning_lot_count,
      ar.readiness_status
    from lots l
    left join lateral (
      select idempotency_key, request_id
      from bids
      where tenant_id = l.tenant_id
        and lot_id = l.id
      order by created_at desc
      limit 1
    ) b on true
    left join lateral (
      select idempotency_key, result_status, response_payload, bid_attempt_id
      from bid_idempotency_keys
      where tenant_id = l.tenant_id
        and lot_id = l.id
      order by created_at desc
      limit 1
    ) i on true
    left join lateral (
      select
        id,
        rejection_reason,
        attempted_amount,
        currency,
        idempotency_key,
        request_metadata,
        request_id
      from bid_attempts
      where tenant_id = l.tenant_id
        and lot_id = l.id
      order by submitted_at desc, created_at desc
      limit 1
    ) ba on true
    join auction_registrations ar
      on ar.tenant_id = l.tenant_id
      and ar.id = $3
    where l.tenant_id = $1
      and l.id = $2
    `,
    [fixture.tenantId, fixture.lotId, fixture.registrationId],
  );

  return result.rows[0];
}

async function readAuditActionCounts(client, tenantId, lotId) {
  const result = await client.query(
    `
    select action, count(*)::int as count
    from audit_events
    where tenant_id = $1
      and lot_id = $2
    group by action
    `,
    [tenantId, lotId],
  );

  return Object.fromEntries(result.rows.map((row) => [row.action, row.count]));
}

async function readAuditRows(client, tenantId, lotId, requestId) {
  const result = await client.query(
    `
    select
      action,
      request_id,
      before_state,
      after_state,
      metadata
    from audit_events
    where tenant_id = $1
      and lot_id = $2
      and request_id = $3
    order by created_at, id
    `,
    [tenantId, lotId, requestId],
  );

  return result.rows;
}

async function readLatestBid(client, tenantId, lotId) {
  const result = await client.query(
    `
    select
      id::text,
      amount::text,
      previous_bid_amount::text,
      resulting_bid_amount::text,
      previous_leading_auction_registration_id::text,
      resulting_leading_auction_registration_id::text
    from bids
    where tenant_id = $1
      and lot_id = $2
    order by created_at desc
    limit 1
    `,
    [tenantId, lotId],
  );

  return result.rows[0];
}

async function readProxyBidMaximum(client, tenantId, lotId, registrationId) {
  const result = await client.query(
    `
    select
      maximum_amount::text,
      currency
    from proxy_bid_maximums
    where tenant_id = $1
      and lot_id = $2
      and auction_registration_id = $3
    `,
    [tenantId, lotId, registrationId],
  );

  return result.rows[0] || null;
}

function secondsBetween(later, earlier) {
  return Math.round((new Date(later).getTime() - new Date(earlier).getTime()) / 1000);
}

async function configureGlobalTrailingClose(client, fixture, closeInterval = '30 seconds') {
  const auctionResult = await client.query(
    `
    update auctions
    set
      bidding_closes_at = now() + $3::interval,
      soft_close_enabled = false,
      trailing_close_enabled = false,
      trailing_close_trigger_seconds = 120,
      trailing_close_extension_seconds = 120,
      trailing_close_max_extensions = 3,
      trailing_close_extension_count = 0,
      effective_close_at = now() + $3::interval
    where tenant_id = $1 and id = $2
    returning bidding_closes_at
    `,
    [fixture.tenantId, fixture.auctionId, closeInterval],
  );
  const scheduledCloseAt = auctionResult.rows[0].bidding_closes_at;

  await client.query(
    `
    update lots
    set scheduled_close_at = $3, effective_close_at = $3, soft_close_extension_count = 0
    where tenant_id = $1 and auction_id = $2
    `,
    [fixture.tenantId, fixture.auctionId, scheduledCloseAt],
  );

  await client.query(
    `
    update auctions
    set trailing_close_enabled = true
    where tenant_id = $1 and id = $2
    `,
    [fixture.tenantId, fixture.auctionId],
  );

  return scheduledCloseAt;
}

test('place_bid globally extends every open lot and writes one auction-level audit event', async () => {
  // Covers: AE21.1, AE21.3, AE21.11
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-global-trailing-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        originalEffectiveCloseAt = await configureGlobalTrailingClose(migrator, fixture.tenantA);
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-global-trailing-accepted',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-global-trailing',
            requestId: 'place-bid-global-trailing-accepted',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.softClose.extended, false);
          assert.equal(response.trailingClose.enabled, true);
          assert.equal(response.trailingClose.extended, true);
          assert.equal(response.trailingClose.extensionCount, 1);
          assert.equal(
            secondsBetween(response.trailingClose.effectiveCloseAt, originalEffectiveCloseAt),
            120,
          );
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-global-trailing-duplicate',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const duplicate = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-global-trailing',
            requestId: 'place-bid-global-trailing-duplicate',
          });

          assert.equal(duplicate.status, 'duplicate');
          assert.equal(duplicate.originalStatus, 'accepted');
          assert.equal(duplicate.trailingClose.extended, true);
          assert.equal(duplicate.trailingClose.extensionCount, 1);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-global-trailing-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const result = await migrator.query(
          `
          select
            a.effective_close_at as auction_effective_close_at,
            a.trailing_close_extension_count,
            (
              select count(*)::int
              from audit_events e
              where e.tenant_id = a.tenant_id
                and e.auction_id = a.id
                and e.action = 'auction.close_extended'
                and e.lot_id is null
            ) as trailing_audit_count,
            (
              select count(*)::int
              from audit_events e
              where e.tenant_id = a.tenant_id
                and e.auction_id = a.id
                and e.action = 'lot.close_extended'
            ) as lot_extension_audit_count,
            (
              select count(distinct l.effective_close_at)::int
              from lots l
              where l.tenant_id = a.tenant_id
                and l.auction_id = a.id
                and l.status = 'open'
            ) as open_lot_effective_close_count,
            (
              select min(l.effective_close_at)
              from lots l
              where l.tenant_id = a.tenant_id
                and l.auction_id = a.id
                and l.status = 'open'
            ) as open_lot_effective_close_at
          from auctions a
          where a.tenant_id = $1 and a.id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        const state = result.rows[0];

        assert.equal(state.trailing_close_extension_count, 1);
        assert.equal(state.trailing_audit_count, 1);
        assert.equal(state.lot_extension_audit_count, 0);
        assert.equal(state.open_lot_effective_close_count, 1);
        assert.equal(
          state.auction_effective_close_at.toISOString(),
          state.open_lot_effective_close_at.toISOString(),
        );
        assert.equal(
          secondsBetween(state.auction_effective_close_at, originalEffectiveCloseAt),
          120,
        );
      },
    );
  });
});

test('place_bid rejected global trailing-close bid does not change the auction close', async () => {
  // Covers: AE21.2
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-global-trailing-rejected-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        originalEffectiveCloseAt = await configureGlobalTrailingClose(migrator, fixture.tenantA);
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-global-trailing-rejected',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '90.00',
            idempotencyKey: 'place-bid-global-trailing-rejected',
            requestId: 'place-bid-global-trailing-rejected',
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'BID_TOO_LOW');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-global-trailing-rejected-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const result = await migrator.query(
          `
          select
            effective_close_at,
            trailing_close_extension_count,
            (
              select count(*)::int
              from audit_events e
              where e.tenant_id = a.tenant_id
                and e.auction_id = a.id
                and e.action = 'auction.close_extended'
            ) as trailing_audit_count
          from auctions a
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        const state = result.rows[0];

        assert.equal(state.trailing_close_extension_count, 0);
        assert.equal(state.trailing_audit_count, 0);
        assert.equal(
          state.effective_close_at.toISOString(),
          originalEffectiveCloseAt.toISOString(),
        );
      },
    );
  });
});

test('place_bid accepted outside the global trailing-close window does not extend', async () => {
  // Covers: AE21.1
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const originalEffectiveCloseAt = await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-global-trailing-outside-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      () => configureGlobalTrailingClose(migrator, fixture.tenantA, '5 minutes'),
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-global-trailing-outside',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-global-trailing-outside',
            requestId: 'place-bid-global-trailing-outside',
          });
          assert.equal(response.status, 'accepted');
          assert.equal(response.trailingClose.extended, false);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-global-trailing-outside-assert',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await migrator.query(
          'select effective_close_at, trailing_close_extension_count from auctions where tenant_id = $1 and id = $2',
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        assert.equal(state.rows[0].trailing_close_extension_count, 0);
        assert.equal(
          state.rows[0].effective_close_at.toISOString(),
          originalEffectiveCloseAt.toISOString(),
        );
      },
    );
  });
});

test('Slice 10 place_bid locks affected registrations in deterministic UUID order', () => {
  const source = fs.readFileSync(
    path.join(repoRoot, 'packages/db/migrations/019_competitive_bidding_outbid_self_raise.sql'),
    'utf8',
  );

  assert.match(source, /select\s+array_agg\(registration_id\s+order\s+by\s+registration_id\)/i);
  assert.match(
    source,
    /from\s+auction_registrations[\s\S]+id\s*=\s*any\(v_affected_registration_ids\)[\s\S]+order\s+by\s+id[\s\S]+for\s+update/i,
  );
  assert.equal(/pg_advisory/i.test(source), false);
});

test('Slice 11 place_bid uses transaction-scoped registration advisory lock before limit validation', () => {
  const source = fs.readFileSync(
    path.join(repoRoot, 'packages/db/migrations/020_multi_lot_limit_advisory_lock.sql'),
    'utf8',
  );

  assert.match(
    source,
    /perform\s+pg_advisory_xact_lock\s*\(\s*hashtextextended\s*\(\s*v_registration\.id::text\s*,\s*0\s*\)\s*\)/i,
  );
  assert.match(
    source,
    /pg_advisory_xact_lock[\s\S]+v_resulting_count\s*:=\s*v_registration\.total_winning_lot_count\s*\+\s*v_count_delta/i,
  );
  assert.equal(/perform\s+pg_advisory_lock\s*\(/i.test(source), false);
});

test('place_bid has narrow executable grant for the app role', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const grants = await client.query(`
      select
        has_function_privilege(
          'auctionpro_app',
          'place_bid(uuid, uuid, uuid, numeric, text, text, jsonb)',
          'execute'
        ) as app_can_execute,
        has_function_privilege(
          'auctionpro_worker',
          'place_bid(uuid, uuid, uuid, numeric, text, text, jsonb)',
          'execute'
        ) as worker_can_execute,
        has_column_privilege(
          'auctionpro_app',
          'lots',
          'current_bid_amount',
          'update'
        ) as app_can_update_lot_current_bid,
        has_column_privilege(
          'auctionpro_app',
          'auction_registrations',
          'current_leading_lot_count',
          'update'
        ) as app_can_update_registration_count
    `);

    assert.deepEqual(grants.rows[0], {
      app_can_execute: true,
      app_can_update_lot_current_bid: false,
      app_can_update_registration_count: false,
      worker_can_execute: false,
    });
  });
});

test('place_bid accepts an opening bid and updates bid, lot, count, and audit state', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-accepted',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-accepted',
            requestId: 'place-bid-accepted',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.acceptedAmount, '100.00');
          assert.equal(response.currentBidAmount, '100.00');
          assert.equal(response.nextRequiredBidAmount, '110.00');
          assert.equal(response.currency, 'CAD');
          assert.equal(response.isCurrentLeader, true);
          assert.equal(response.winningLotCount.currentLeadingLotCount, 1);
          assert.equal(response.winningLotCount.totalWinningLotCount, 1);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 1);
        assert.equal(state.bid_attempt_count, 0);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_key, 'place-bid-accepted');
        assert.equal(state.idempotency_record_key, 'place-bid-accepted');
        assert.equal(state.idempotency_result_status, 'accepted');
        assert.equal(state.idempotency_response_payload.status, 'accepted');
        assert.equal(state.idempotency_response_payload.winningLotCount.isLimitReached, false);
        assert.equal(state.bid_request_id, 'place-bid-accepted');
        assert.equal(state.audit_count, 2);
        assert.equal(state.rejected_audit_count, 0);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.current_leading_bidder_profile_id, fixture.tenantA.bidderProfileId);
        assert.equal(state.current_leading_auction_registration_id, fixture.tenantA.registrationId);
        assert.equal(state.lot_bid_count, 1);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
        assert.equal(state.current_leading_lot_count >= 0, true);
        assert.equal(state.total_winning_lot_count >= 0, true);
        assert.equal(state.readiness_status, 'ready');
      },
    );
  });
});

test('place_bid accepted bid inside soft-close window extends from current close and audits once', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await migrator.query(
          `
          update auctions
          set
            soft_close_enabled = true,
            soft_close_trigger_seconds = 120,
            soft_close_extension_seconds = 120,
            soft_close_max_extensions = 3
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        const result = await migrator.query(
          `
          update lots
          set
            scheduled_close_at = now() + interval '90 seconds',
            effective_close_at = now() + interval '90 seconds',
            soft_close_extension_count = 0
          where tenant_id = $1 and id = $2
          returning effective_close_at
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );
        originalEffectiveCloseAt = result.rows[0].effective_close_at;
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-soft-close',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-soft-close',
            requestId: 'place-bid-soft-close',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.softClose.extended, true);
          assert.equal(response.softClose.extensionCount, 1);
          assert.equal(
            secondsBetween(response.softClose.effectiveCloseAt, originalEffectiveCloseAt),
            120,
          );
          assert.equal(
            secondsBetween(response.softClose.previousEffectiveCloseAt, originalEffectiveCloseAt),
            0,
          );
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-soft-close-duplicate',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-soft-close',
            requestId: 'place-bid-soft-close-duplicate',
          });

          assert.equal(response.status, 'duplicate');
          assert.equal(response.originalStatus, 'accepted');
          assert.equal(response.softClose.extended, true);
          assert.equal(response.softClose.extensionCount, 1);
          assert.equal(
            secondsBetween(response.softClose.effectiveCloseAt, originalEffectiveCloseAt),
            120,
          );
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        const auditRows = await readAuditRows(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          'place-bid-soft-close',
        );
        const closeAudit = auditRows.find((row) => row.action === 'lot.close_extended');

        assert.equal(state.soft_close_extension_count, 1);
        assert.equal(state.close_extended_audit_count, 1);
        assert.equal(secondsBetween(state.effective_close_at, originalEffectiveCloseAt), 120);
        assert.equal(closeAudit.before_state.extensionCount, 0);
        assert.equal(
          secondsBetween(closeAudit.before_state.effectiveCloseAt, originalEffectiveCloseAt),
          0,
        );
        assert.equal(closeAudit.after_state.extensionCount, 1);
        assert.equal(
          secondsBetween(closeAudit.after_state.effectiveCloseAt, originalEffectiveCloseAt),
          120,
        );
      },
    );
  });
});

test('place_bid soft-close worked example extends 2:00 equivalent to 2:02', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-example-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await migrator.query(
          `
          update auctions
          set
            soft_close_enabled = true,
            soft_close_trigger_seconds = 120,
            soft_close_extension_seconds = 120,
            soft_close_max_extensions = 3
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        const result = await migrator.query(
          `
          update lots
          set
            scheduled_close_at = now() + interval '30 seconds',
            effective_close_at = now() + interval '30 seconds',
            soft_close_extension_count = 0
          where tenant_id = $1 and id = $2
          returning effective_close_at
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );
        originalEffectiveCloseAt = result.rows[0].effective_close_at;
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-soft-close-example',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-soft-close-example',
            requestId: 'place-bid-soft-close-example',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.softClose.extended, true);
          assert.equal(response.softClose.extensionCount, 1);
          assert.equal(
            secondsBetween(response.softClose.previousEffectiveCloseAt, originalEffectiveCloseAt),
            0,
          );
          assert.equal(
            secondsBetween(response.softClose.effectiveCloseAt, originalEffectiveCloseAt),
            120,
          );
        },
      );
    });
  });
});

test('place_bid accepted bid outside soft-close window does not extend', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-outside-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await migrator.query(
          `
          update auctions
          set
            soft_close_enabled = true,
            soft_close_trigger_seconds = 120,
            soft_close_extension_seconds = 120,
            soft_close_max_extensions = 3
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        const result = await migrator.query(
          `
          update lots
          set
            scheduled_close_at = now() + interval '10 minutes',
            effective_close_at = now() + interval '10 minutes',
            soft_close_extension_count = 0
          where tenant_id = $1 and id = $2
          returning effective_close_at
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );
        originalEffectiveCloseAt = result.rows[0].effective_close_at;
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-soft-close-outside',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-soft-close-outside',
            requestId: 'place-bid-soft-close-outside',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.softClose.extended, false);
          assert.equal(response.softClose.extensionCount, 0);
          assert.equal(
            secondsBetween(response.softClose.effectiveCloseAt, originalEffectiveCloseAt),
            0,
          );
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-outside-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        assert.equal(state.soft_close_extension_count, 0);
        assert.equal(state.close_extended_audit_count, 0);
        assert.equal(
          state.effective_close_at.toISOString(),
          originalEffectiveCloseAt.toISOString(),
        );
      },
    );
  });
});

test('place_bid rejected bid inside soft-close window does not extend or audit close extension', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-rejected-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const result = await migrator.query(
          `
          update lots
          set
            scheduled_close_at = now() + interval '90 seconds',
            effective_close_at = now() + interval '90 seconds',
            soft_close_extension_count = 0
          where tenant_id = $1 and id = $2
          returning effective_close_at
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );
        originalEffectiveCloseAt = result.rows[0].effective_close_at;
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-soft-close-rejected',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '90.00',
            idempotencyKey: 'place-bid-soft-close-rejected',
            requestId: 'place-bid-soft-close-rejected',
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'BID_TOO_LOW');
          assert.equal(response.softClose, undefined);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-rejected-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.soft_close_extension_count, 0);
        assert.equal(state.close_extended_audit_count, 0);
        assert.equal(
          state.effective_close_at.toISOString(),
          originalEffectiveCloseAt.toISOString(),
        );
      },
    );
  });
});

test('place_bid respects soft-close max cap while still accepting valid bid', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-cap-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await migrator.query(
          `
          update auctions
          set
            soft_close_enabled = true,
            soft_close_trigger_seconds = 120,
            soft_close_extension_seconds = 120,
            soft_close_max_extensions = 1
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        const result = await migrator.query(
          `
          update lots
          set
            scheduled_close_at = now() + interval '90 seconds',
            effective_close_at = now() + interval '90 seconds',
            soft_close_extension_count = 1
          where tenant_id = $1 and id = $2
          returning effective_close_at
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );
        originalEffectiveCloseAt = result.rows[0].effective_close_at;
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-soft-close-cap',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-soft-close-cap',
            requestId: 'place-bid-soft-close-cap',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.softClose.extended, false);
          assert.equal(response.softClose.extensionCount, 1);
          assert.equal(
            secondsBetween(response.softClose.effectiveCloseAt, originalEffectiveCloseAt),
            0,
          );
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-cap-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 1);
        assert.equal(state.soft_close_extension_count, 1);
        assert.equal(state.close_extended_audit_count, 0);
        assert.equal(
          state.effective_close_at.toISOString(),
          originalEffectiveCloseAt.toISOString(),
        );
      },
    );
  });
});

test('place_bid treats null soft-close max extensions as unlimited', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let originalEffectiveCloseAt;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-unlimited-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await migrator.query(
          `
          update auctions
          set
            soft_close_enabled = true,
            soft_close_trigger_seconds = 120,
            soft_close_extension_seconds = 120,
            soft_close_max_extensions = null
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        );
        const result = await migrator.query(
          `
          update lots
          set
            scheduled_close_at = now() + interval '90 seconds',
            effective_close_at = now() + interval '90 seconds',
            soft_close_extension_count = 7
          where tenant_id = $1 and id = $2
          returning effective_close_at
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );
        originalEffectiveCloseAt = result.rows[0].effective_close_at;
      },
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-soft-close-unlimited',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-soft-close-unlimited',
            requestId: 'place-bid-soft-close-unlimited',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.softClose.extended, true);
          assert.equal(response.softClose.extensionCount, 8);
          assert.equal(
            secondsBetween(response.softClose.effectiveCloseAt, originalEffectiveCloseAt),
            120,
          );
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-soft-close-unlimited-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.soft_close_extension_count, 8);
        assert.equal(state.close_extended_audit_count, 1);
        assert.equal(secondsBetween(state.effective_close_at, originalEffectiveCloseAt), 120);
      },
    );
  });
});

test('place_bid accepts bidder below limit and audits when the bid reaches the limit', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-reaches-limit-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      () =>
        migrator.query(
          `
          update auction_registrations
          set max_winning_lot_limit = 1
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-reaches-limit',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-reaches-limit',
            requestId: 'place-bid-reaches-limit',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.winningLotCount.currentLeadingLotCount, 1);
          assert.equal(response.winningLotCount.totalWinningLotCount, 1);
          assert.equal(response.winningLotCount.maxWinningLotLimit, 1);
          assert.equal(response.winningLotCount.isLimitReached, true);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-reaches-limit-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        const auditCounts = await readAuditActionCounts(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );

        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
        assert.equal(state.readiness_status, 'limit_reached');
        assert.equal(auditCounts['bidder.limit_reached'], 1);
      },
    );
  });
});

test('place_bid accepts an outbid and transfers counts with audit events', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-outbid-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-outbid-opening',
            requestId: 'place-bid-outbid-opening',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-outbid-second',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondBidderFixture, {
            amount: '120.00',
            idempotencyKey: 'place-bid-outbid-second',
            requestId: 'place-bid-outbid-second',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.acceptedAmount, '120.00');
          assert.equal(response.currentBidAmount, '120.00');
          assert.equal(response.nextRequiredBidAmount, '130.00');
          assert.equal(response.isCurrentLeader, true);
          assert.equal(response.previousLeadingRegistrationChanged, true);
          assert.equal(response.winningLotCount.currentLeadingLotCount, 1);
          assert.equal(response.winningLotCount.totalWinningLotCount, 1);
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-outbid-second-replay',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondBidderFixture, {
            amount: '120.00',
            idempotencyKey: 'place-bid-outbid-second',
            requestId: 'place-bid-outbid-second-replay',
          });

          assert.equal(response.status, 'duplicate');
          assert.equal(response.originalStatus, 'accepted');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-outbid-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const oldLeaderState = await readBidState(migrator, fixture.tenantA);
        const newLeaderState = await readBidState(migrator, secondBidderFixture);
        const latestBid = await readLatestBid(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );
        const auditCounts = await readAuditActionCounts(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );
        const outbidAuditRows = await readAuditRows(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          'place-bid-outbid-second',
        );

        assert.equal(oldLeaderState.bid_count, 2);
        assert.equal(oldLeaderState.current_bid_amount, '120.00');
        assert.equal(
          oldLeaderState.current_leading_auction_registration_id,
          secondBidderFixture.registrationId,
        );
        assert.equal(
          oldLeaderState.current_leading_bidder_profile_id,
          secondBidderFixture.bidderProfileId,
        );
        assert.equal(oldLeaderState.current_leading_lot_count, 0);
        assert.equal(oldLeaderState.total_winning_lot_count, 0);
        assert.equal(oldLeaderState.current_leading_lot_count >= 0, true);
        assert.equal(oldLeaderState.total_winning_lot_count >= 0, true);
        assert.equal(oldLeaderState.readiness_status, 'ready');
        assert.equal(newLeaderState.current_leading_lot_count, 1);
        assert.equal(newLeaderState.total_winning_lot_count, 1);
        assert.equal(newLeaderState.current_leading_lot_count >= 0, true);
        assert.equal(newLeaderState.total_winning_lot_count >= 0, true);
        assert.equal(newLeaderState.readiness_status, 'ready');
        assert.equal(latestBid.previous_bid_amount, '100.00');
        assert.equal(latestBid.resulting_bid_amount, '120.00');
        assert.equal(
          latestBid.previous_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(
          latestBid.resulting_leading_auction_registration_id,
          secondBidderFixture.registrationId,
        );
        assert.equal(auditCounts['bid.accepted'], 2);
        assert.equal(auditCounts['bidder.became_leading_bidder'], 2);
        assert.equal(auditCounts['bidder.outbid'], 1);
        assert.equal(auditCounts['winning_lot_count.changed'], 3);
        assert.deepEqual(
          outbidAuditRows.map((row) => row.action).sort(),
          [
            'bid.accepted',
            'bidder.became_leading_bidder',
            'bidder.outbid',
            'broadcast.queued',
            'email.queued',
            'winning_lot_count.changed',
            'winning_lot_count.changed',
          ].sort(),
        );
        assert.equal(
          outbidAuditRows.every((row) => row.request_id === 'place-bid-outbid-second'),
          true,
        );
        assert.deepEqual(
          outbidAuditRows
            .filter((row) => row.action === 'winning_lot_count.changed')
            .map((row) => row.metadata.changeReason)
            .sort(),
          ['outbid_new_leader', 'outbid_old_leader'],
        );

        const outbox = await migrator.query(
          `
          select
            template_key,
            recipient_email::text,
            auction_id::text,
            lot_id::text,
            bidder_profile_id::text,
            auction_registration_id::text,
            dedupe_key,
            payload
          from email_outbox
          where tenant_id = $1
            and template_key = 'outbid_notification'
          `,
          [fixture.tenantA.tenantId],
        );

        assert.deepEqual(outbox.rows, [
          {
            auction_id: fixture.tenantA.auctionId,
            auction_registration_id: fixture.tenantA.registrationId,
            bidder_profile_id: fixture.tenantA.bidderProfileId,
            dedupe_key: `outbid:${fixture.tenantA.tenantId}:${fixture.tenantA.auctionId}:${fixture.tenantA.lotId}:${fixture.tenantA.registrationId}:${latestBid.id}`,
            lot_id: fixture.tenantA.lotId,
            payload: {
              auctionId: fixture.tenantA.auctionId,
              auctionTitle: 'Place Bid Auction A',
              lotId: fixture.tenantA.lotId,
              lotTitle: 'Place bid lot 1',
              nextRequiredBidAmount: '130.00',
            },
            recipient_email: testEmails[0],
            template_key: 'outbid_notification',
          },
        ]);
      },
    );
  });
});

test('place_bid does not queue outbid email when bidder email alerts are disabled', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-outbid-disabled-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-outbid-disabled-opening',
            requestId: 'place-bid-outbid-disabled-opening',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-outbid-disabled-second',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          await app.query("select set_config('app.outbid_email_alerts_enabled', 'false', true)");

          const response = await placeBid(app, secondBidderFixture, {
            amount: '120.00',
            idempotencyKey: 'place-bid-outbid-disabled-second',
            requestId: 'place-bid-outbid-disabled-second',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.previousLeadingRegistrationChanged, true);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-outbid-disabled-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const outbox = await migrator.query(
          `
          select count(*)::integer as count
          from email_outbox
          where tenant_id = $1
            and template_key = 'outbid_notification'
          `,
          [fixture.tenantA.tenantId],
        );

        assert.equal(outbox.rows[0].count, 0);
      },
    );
  });
});

test('place_bid rolls back accepted outbid when outbox queue insertion fails', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-outbox-failure-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-outbox-failure-opening',
            requestId: 'place-bid-outbox-failure-opening',
          }),
      );

      await assert.rejects(
        withTransaction(
          app,
          {
            actorType: 'bidder',
            actorUserId: secondBidderFixture.bidderUserId,
            requestId: 'place-bid-outbox-failure-second',
            tenantId: fixture.tenantA.tenantId,
          },
          async () => {
            await app.query("select set_config('app.email_outbox_force_failure', 'true', true)");
            return placeBid(app, secondBidderFixture, {
              amount: '120.00',
              idempotencyKey: 'place-bid-outbox-failure-second',
              requestId: 'place-bid-outbox-failure-second',
            });
          },
        ),
        /forced email outbox failure/,
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-outbox-failure-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        const outbox = await migrator.query(
          `
          select count(*)::integer as count
          from email_outbox
          where tenant_id = $1
            and template_key = 'outbid_notification'
          `,
          [fixture.tenantA.tenantId],
        );

        assert.equal(state.bid_count, 1);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.current_leading_auction_registration_id, fixture.tenantA.registrationId);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(outbox.rows[0].count, 0);
      },
    );
  });
});

test('email worker failure after outbid queueing does not change accepted bid state', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-worker-failure-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-worker-failure-opening',
            requestId: 'place-bid-worker-failure-opening',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-worker-failure-second',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, secondBidderFixture, {
            amount: '120.00',
            idempotencyKey: 'place-bid-worker-failure-second',
            requestId: 'place-bid-worker-failure-second',
          }),
      );
    });

    const beforeState = await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-worker-failure-before-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await migrator.query(
          `
          update email_outbox
          set next_attempt_at = now() - interval '1 day'
          where tenant_id = $1
            and template_key = 'outbid_notification'
          `,
          [fixture.tenantA.tenantId],
        );

        return readBidState(migrator, secondBidderFixture);
      },
    );

    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      const claimed = await worker.query(
        `
        select id, tenant_id, template_key
        from claim_email_outbox_batch(100, 'place-bid-worker-failure-claim')
        where template_key = 'outbid_notification'
        `,
      );
      const claimedRow = claimed.rows.find((row) => row.tenant_id === fixture.tenantA.tenantId);
      assert.ok(claimedRow);

      const failed = await worker.query(
        "select mark_email_outbox_failed($1::uuid, $2::uuid, 'simulated send failure') as marked",
        [claimedRow.tenant_id, claimedRow.id],
      );
      assert.equal(failed.rows[0].marked, true);
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-worker-failure-after-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const afterState = await readBidState(migrator, secondBidderFixture);
        const outbox = await migrator.query(
          `
          select status, last_error
          from email_outbox
          where tenant_id = $1
            and template_key = 'outbid_notification'
          `,
          [fixture.tenantA.tenantId],
        );

        assert.equal(afterState.bid_count, beforeState.bid_count);
        assert.equal(afterState.current_bid_amount, beforeState.current_bid_amount);
        assert.equal(
          afterState.current_leading_auction_registration_id,
          beforeState.current_leading_auction_registration_id,
        );
        assert.equal(afterState.current_leading_lot_count, beforeState.current_leading_lot_count);
        assert.equal(afterState.total_winning_lot_count, beforeState.total_winning_lot_count);
        assert.deepEqual(outbox.rows, [{ last_error: 'simulated send failure', status: 'failed' }]);
      },
    );
  });
});

test('place_bid audits old bidder falling below limit after being outbid', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-fell-below-limit-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      () =>
        migrator.query(
          `
          update auction_registrations
          set max_winning_lot_limit = 1
          where tenant_id = $1
            and id in ($2, $3)
          `,
          [
            fixture.tenantA.tenantId,
            fixture.tenantA.registrationId,
            fixture.tenantA.secondRegistrationId,
          ],
        ),
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-fell-below-limit-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-fell-below-limit-opening',
            requestId: 'place-bid-fell-below-limit-opening',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-fell-below-limit-outbid',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondBidderFixture, {
            amount: '120.00',
            idempotencyKey: 'place-bid-fell-below-limit-outbid',
            requestId: 'place-bid-fell-below-limit-outbid',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.winningLotCount.isLimitReached, true);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-fell-below-limit-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const oldLeaderState = await readBidState(migrator, fixture.tenantA);
        const newLeaderState = await readBidState(migrator, secondBidderFixture);
        const auditCounts = await readAuditActionCounts(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );

        assert.equal(oldLeaderState.current_leading_lot_count, 0);
        assert.equal(oldLeaderState.total_winning_lot_count, 0);
        assert.equal(oldLeaderState.readiness_status, 'ready');
        assert.equal(newLeaderState.current_leading_lot_count, 1);
        assert.equal(newLeaderState.total_winning_lot_count, 1);
        assert.equal(newLeaderState.readiness_status, 'limit_reached');
        assert.equal(auditCounts['bidder.limit_reached'], 2);
        assert.equal(auditCounts['bidder.fell_below_limit'], 1);
      },
    );
  });
});

test('place_bid accepts same-bidder self-raise without changing counts or writing outbid audit', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-self-raise-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-self-raise-opening',
            requestId: 'place-bid-self-raise-opening',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-self-raise',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '120.00',
            idempotencyKey: 'place-bid-self-raise',
            requestId: 'place-bid-self-raise',
          });

          assert.equal(response.status, 'accepted');
          assert.equal(response.acceptedAmount, '120.00');
          assert.equal(response.previousLeadingRegistrationChanged, false);
          assert.equal(response.winningLotCount.currentLeadingLotCount, 1);
          assert.equal(response.winningLotCount.totalWinningLotCount, 1);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-self-raise-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        const latestBid = await readLatestBid(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );
        const auditCounts = await readAuditActionCounts(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );

        assert.equal(state.bid_count, 2);
        assert.equal(state.current_bid_amount, '120.00');
        assert.equal(state.current_leading_auction_registration_id, fixture.tenantA.registrationId);
        assert.equal(state.lot_bid_count, 2);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
        assert.equal(state.current_leading_lot_count >= 0, true);
        assert.equal(state.total_winning_lot_count >= 0, true);
        assert.equal(state.readiness_status, 'ready');
        assert.equal(latestBid.previous_bid_amount, '100.00');
        assert.equal(latestBid.resulting_bid_amount, '120.00');
        assert.equal(
          latestBid.previous_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(
          latestBid.resulting_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(auditCounts['bid.accepted'], 2);
        assert.equal(auditCounts['bidder.became_leading_bidder'], 1);
        assert.equal(auditCounts['bidder.outbid'] || 0, 0);
        assert.equal(auditCounts['winning_lot_count.changed'], 1);
      },
    );
  });
});

test('place_bid accepts a proxy opening bid without exposing the private maximum in audit rows', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '275.00',
            idempotencyKey: 'place-bid-proxy-opening',
            requestId: 'place-bid-proxy-opening',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.acceptedAmount, '275.00');
          assert.equal(response.currentBidAmount, '100.00');
          assert.equal(response.nextRequiredBidAmount, '110.00');
          assert.equal(response.isCurrentLeader, true);
          assert.equal(response.previousLeadingRegistrationChanged, false);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-proxy-opening-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        const latestBid = await readLatestBid(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );
        const proxyMaximum = await readProxyBidMaximum(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          fixture.tenantA.registrationId,
        );
        const auditRows = await readAuditRows(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          'place-bid-proxy-opening',
        );

        assert.equal(state.bid_count, 1);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.current_leading_auction_registration_id, fixture.tenantA.registrationId);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
        assert.equal(latestBid.resulting_bid_amount, '100.00');
        assert.deepEqual(proxyMaximum, {
          currency: 'CAD',
          maximum_amount: '275.00',
        });
        assert.equal(
          auditRows.some((row) => JSON.stringify(row).includes('275.00')),
          false,
        );
      },
    );
  });
});

test('place_bid accepts a manual bid against a proxy leader and keeps the incumbent ahead without queueing outbid email', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-incumbent-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '275.00',
            idempotencyKey: 'place-bid-proxy-incumbent-opening',
            requestId: 'place-bid-proxy-incumbent-opening',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-proxy-incumbent-challenge',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondBidderFixture, {
            amount: '120.00',
            idempotencyKey: 'place-bid-proxy-incumbent-challenge',
            requestId: 'place-bid-proxy-incumbent-challenge',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.isCurrentLeader, false);
          assert.equal(response.previousLeadingRegistrationChanged, false);
          assert.equal(response.currentBidAmount, '130.00');
          assert.equal(response.nextRequiredBidAmount, '140.00');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-proxy-incumbent-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const incumbentState = await readBidState(migrator, fixture.tenantA);
        const challengerState = await readBidState(migrator, secondBidderFixture);
        const latestBid = await readLatestBid(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );
        const outbox = await migrator.query(
          `
          select count(*)::integer as count
          from email_outbox
          where tenant_id = $1
            and template_key = 'outbid_notification'
          `,
          [fixture.tenantA.tenantId],
        );

        assert.equal(incumbentState.current_bid_amount, '130.00');
        assert.equal(
          incumbentState.current_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(incumbentState.current_leading_lot_count, 1);
        assert.equal(incumbentState.total_winning_lot_count, 1);
        assert.equal(challengerState.current_leading_lot_count, 0);
        assert.equal(challengerState.total_winning_lot_count, 0);
        assert.equal(latestBid.resulting_bid_amount, '130.00');
        assert.equal(
          latestBid.resulting_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(outbox.rows[0].count, 0);
      },
    );
  });
});

test('place_bid accepts a proxy challenger against a manual leader and only advances the visible bid as needed', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-challenger-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-proxy-challenger-opening',
            requestId: 'place-bid-proxy-challenger-opening',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-proxy-challenger',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondBidderFixture, {
            amount: '275.00',
            idempotencyKey: 'place-bid-proxy-challenger',
            requestId: 'place-bid-proxy-challenger',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.isCurrentLeader, true);
          assert.equal(response.previousLeadingRegistrationChanged, true);
          assert.equal(response.currentBidAmount, '110.00');
          assert.equal(response.nextRequiredBidAmount, '120.00');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-proxy-challenger-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const oldLeaderState = await readBidState(migrator, fixture.tenantA);
        const newLeaderState = await readBidState(migrator, secondBidderFixture);
        const latestBid = await readLatestBid(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );
        const proxyMaximum = await readProxyBidMaximum(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          secondBidderFixture.registrationId,
        );
        const auditRows = await readAuditRows(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          'place-bid-proxy-challenger',
        );

        assert.equal(oldLeaderState.current_leading_lot_count, 0);
        assert.equal(oldLeaderState.total_winning_lot_count, 0);
        assert.equal(newLeaderState.current_bid_amount, '110.00');
        assert.equal(
          newLeaderState.current_leading_auction_registration_id,
          secondBidderFixture.registrationId,
        );
        assert.equal(newLeaderState.current_leading_lot_count, 1);
        assert.equal(newLeaderState.total_winning_lot_count, 1);
        assert.equal(latestBid.resulting_bid_amount, '110.00');
        assert.equal(
          latestBid.resulting_leading_auction_registration_id,
          secondBidderFixture.registrationId,
        );
        assert.deepEqual(proxyMaximum, {
          currency: 'CAD',
          maximum_amount: '275.00',
        });
        assert.equal(
          auditRows.some((row) => JSON.stringify(row).includes('275.00')),
          false,
        );
      },
    );
  });
});

test('place_bid uses auction increment tiers at manual and proxy boundary amounts', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    let proxyIncumbentLotId;

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-increment-tier-seed',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await insertAuctionIncrementTier(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.auctionId,
          '0.00',
          '10.00',
        );
        await insertAuctionIncrementTier(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.auctionId,
          '110.00',
          '25.00',
        );
        proxyIncumbentLotId = await createLot(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.auctionId,
          'increment-tier-proxy-incumbent',
        );
      },
    );

    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };
    const proxyIncumbentFixture = { ...fixture.tenantA, lotId: proxyIncumbentLotId };
    const proxyIncumbentSecondBidderFixture = {
      ...secondBidderFixture,
      lotId: proxyIncumbentLotId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-increment-tier-manual-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-increment-tier-manual-opening',
            requestId: 'place-bid-increment-tier-manual-opening',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.currentBidAmount, '100.00');
          assert.equal(response.nextRequiredBidAmount, '110.00');
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-increment-tier-proxy-challenger',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondBidderFixture, {
            amount: '200.00',
            idempotencyKey: 'place-bid-increment-tier-proxy-challenger',
            requestId: 'place-bid-increment-tier-proxy-challenger',
            requestMetadata: { bidMode: 'proxy' },
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.currentBidAmount, '110.00');
          assert.equal(response.nextRequiredBidAmount, '135.00');
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: proxyIncumbentFixture.bidderUserId,
          requestId: 'place-bid-increment-tier-proxy-incumbent-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, proxyIncumbentFixture, {
            amount: '200.00',
            idempotencyKey: 'place-bid-increment-tier-proxy-incumbent-opening',
            requestId: 'place-bid-increment-tier-proxy-incumbent-opening',
            requestMetadata: { bidMode: 'proxy' },
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: proxyIncumbentSecondBidderFixture.bidderUserId,
          requestId: 'place-bid-increment-tier-proxy-incumbent-challenge',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, proxyIncumbentSecondBidderFixture, {
            amount: '110.00',
            idempotencyKey: 'place-bid-increment-tier-proxy-incumbent-challenge',
            requestId: 'place-bid-increment-tier-proxy-incumbent-challenge',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.isCurrentLeader, false);
          assert.equal(response.currentBidAmount, '135.00');
          assert.equal(response.nextRequiredBidAmount, '160.00');
        },
      );
    });
  });
});

test('place_bid resolves proxy-vs-proxy ties in favor of the incumbent leader', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-tie-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '275.00',
            idempotencyKey: 'place-bid-proxy-tie-opening',
            requestId: 'place-bid-proxy-tie-opening',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-proxy-tie-second',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondBidderFixture, {
            amount: '275.00',
            idempotencyKey: 'place-bid-proxy-tie-second',
            requestId: 'place-bid-proxy-tie-second',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.isCurrentLeader, false);
          assert.equal(response.previousLeadingRegistrationChanged, false);
          assert.equal(response.currentBidAmount, '275.00');
          assert.equal(response.nextRequiredBidAmount, '285.00');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-proxy-tie-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const incumbentState = await readBidState(migrator, fixture.tenantA);
        const challengerState = await readBidState(migrator, secondBidderFixture);

        assert.equal(
          incumbentState.current_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(incumbentState.current_bid_amount, '275.00');
        assert.equal(incumbentState.current_leading_lot_count, 1);
        assert.equal(challengerState.current_leading_lot_count, 0);
        assert.equal(challengerState.total_winning_lot_count, 0);
      },
    );
  });
});

test('place_bid accepts same-bidder proxy self-raise without changing visible current bid or counts', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-self-raise-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '275.00',
            idempotencyKey: 'place-bid-proxy-self-raise-opening',
            requestId: 'place-bid-proxy-self-raise-opening',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-self-raise',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '325.00',
            idempotencyKey: 'place-bid-proxy-self-raise',
            requestId: 'place-bid-proxy-self-raise',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.isCurrentLeader, true);
          assert.equal(response.previousLeadingRegistrationChanged, false);
          assert.equal(response.currentBidAmount, '100.00');
          assert.equal(response.nextRequiredBidAmount, '110.00');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-proxy-self-raise-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        const proxyMaximum = await readProxyBidMaximum(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          fixture.tenantA.registrationId,
        );
        const auditCounts = await readAuditActionCounts(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );

        assert.equal(state.bid_count, 2);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
        assert.deepEqual(proxyMaximum, {
          currency: 'CAD',
          maximum_amount: '325.00',
        });
        assert.equal(auditCounts['bidder.outbid'] || 0, 0);
        assert.equal(auditCounts['winning_lot_count.changed'], 1);
      },
    );
  });
});

test('place_bid rejects same idempotency key reused with a different bid mode', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-idempotency-mode-first',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-idempotency-mode',
            requestId: 'place-bid-idempotency-mode-first',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-idempotency-mode-second',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-idempotency-mode',
            requestId: 'place-bid-idempotency-mode-second',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
        },
      );
    });
  });
});

test('place_bid rejects same proxy idempotency key reused with a different maximum amount', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-reuse-first',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '275.00',
            idempotencyKey: 'place-bid-proxy-reuse',
            requestId: 'place-bid-proxy-reuse-first',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          });

          assert.equal(response.status, 'accepted');
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-reuse-second',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '325.00',
            idempotencyKey: 'place-bid-proxy-reuse',
            requestId: 'place-bid-proxy-reuse-second',
            requestMetadata: {
              bidMode: 'proxy',
              source: 'db-test',
            },
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-proxy-reuse-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);
        const proxyMaximum = await readProxyBidMaximum(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          fixture.tenantA.registrationId,
        );

        assert.equal(state.bid_count, 1);
        assert.equal(state.bid_attempt_count, 1);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_result_status, 'accepted');
        assert.equal(state.idempotency_bid_attempt_id, null);
        assert.equal(state.bid_attempt_reason, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
        assert.equal(state.bid_attempt_amount, '325.00');
        assert.equal(state.bid_attempt_currency, 'CAD');
        assert.equal(state.bid_attempt_idempotency_key, 'place-bid-proxy-reuse');
        assert.equal(state.audit_count, 2);
        assert.equal(state.rejected_audit_count, 1);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.lot_bid_count, 1);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
        assert.deepEqual(proxyMaximum, {
          currency: 'CAD',
          maximum_amount: '275.00',
        });
      },
    );
  });
});

test('place_bid rejects acquiring another counted lot at limit but allows self-raise at limit', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondLotFixture = {
      ...fixture.tenantA,
      lotId: fixture.tenantA.secondLotId,
    };

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-at-limit-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      () =>
        migrator.query(
          `
          update auction_registrations
          set max_winning_lot_limit = 1
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-at-limit-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-at-limit-opening',
            requestId: 'place-bid-at-limit-opening',
          }),
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-at-limit-second-lot',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondLotFixture, {
            amount: '100.00',
            idempotencyKey: 'place-bid-at-limit-second-lot',
            requestId: 'place-bid-at-limit-second-lot',
          });

          assert.equal(response.status, 'rejected', JSON.stringify(response));
          assert.equal(response.reason, 'LIMIT_REACHED');
          assert.equal(response.winningLotCount.currentLeadingLotCount, 1);
          assert.equal(response.winningLotCount.totalWinningLotCount, 1);
          assert.equal(response.winningLotCount.maxWinningLotLimit, 1);
          assert.equal(response.winningLotCount.isLimitReached, true);
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-at-limit-self-raise',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '120.00',
            idempotencyKey: 'place-bid-at-limit-self-raise',
            requestId: 'place-bid-at-limit-self-raise',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.equal(response.previousLeadingRegistrationChanged, false);
          assert.equal(response.winningLotCount.currentLeadingLotCount, 1);
          assert.equal(response.winningLotCount.totalWinningLotCount, 1);
          assert.equal(response.winningLotCount.isLimitReached, true);
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-at-limit-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const firstState = await readBidState(migrator, fixture.tenantA);
        const secondState = await readBidState(migrator, secondLotFixture);

        assert.equal(firstState.bid_count, 2);
        assert.equal(firstState.current_bid_amount, '120.00');
        assert.equal(firstState.current_leading_lot_count, 1);
        assert.equal(firstState.total_winning_lot_count, 1);
        assert.equal(secondState.bid_count, 0);
        assert.equal(secondState.current_bid_amount, null);
      },
    );
  });
});

test('place_bid rejects self-raise when current count is already above a positive limit', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-over-limit-self-raise-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-over-limit-self-raise-opening',
            requestId: 'place-bid-over-limit-self-raise-opening',
          }),
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-over-limit-self-raise-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      () =>
        migrator.query(
          `
          update auction_registrations
          set
            sold_lot_count = 1,
            total_winning_lot_count = current_leading_lot_count + 1,
            max_winning_lot_limit = 1
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-over-limit-self-raise',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '120.00',
            idempotencyKey: 'place-bid-over-limit-self-raise',
            requestId: 'place-bid-over-limit-self-raise',
          });

          assert.equal(response.status, 'rejected', JSON.stringify(response));
          assert.equal(response.reason, 'LIMIT_REACHED');
          assert.deepEqual(response.winningLotCount, {
            currentLeadingLotCount: 1,
            isLimitReached: true,
            isLimitUnlimited: false,
            maxWinningLotLimit: 1,
            soldLotCount: 1,
            totalWinningLotCount: 2,
          });
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-over-limit-self-raise-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 1);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.lot_bid_count, 1);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 2);
      },
    );
  });
});

test('place_bid explicit unlimited bypasses count blocking while keeping counts visible', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondLotFixture = {
      ...fixture.tenantA,
      lotId: fixture.tenantA.secondLotId,
    };

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-unlimited-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      () =>
        migrator.query(
          `
          update auction_registrations
          set
            max_winning_lot_limit = null,
            is_limit_unlimited = true
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-unlimited-first-lot',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-unlimited-first-lot',
            requestId: 'place-bid-unlimited-first-lot',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.deepEqual(response.winningLotCount, {
            currentLeadingLotCount: 1,
            isLimitReached: false,
            isLimitUnlimited: true,
            maxWinningLotLimit: null,
            soldLotCount: 0,
            totalWinningLotCount: 1,
          });
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-unlimited-second-lot',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, secondLotFixture, {
            amount: '100.00',
            idempotencyKey: 'place-bid-unlimited-second-lot',
            requestId: 'place-bid-unlimited-second-lot',
          });

          assert.equal(response.status, 'accepted', JSON.stringify(response));
          assert.deepEqual(response.winningLotCount, {
            currentLeadingLotCount: 2,
            isLimitReached: false,
            isLimitUnlimited: true,
            maxWinningLotLimit: null,
            soldLotCount: 0,
            totalWinningLotCount: 2,
          });
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-unlimited-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const firstLotState = await readBidState(migrator, fixture.tenantA);
        const secondLotState = await readBidState(migrator, secondLotFixture);

        assert.equal(firstLotState.bid_count, 1);
        assert.equal(secondLotState.bid_count, 1);
        assert.equal(firstLotState.current_leading_lot_count, 2);
        assert.equal(firstLotState.total_winning_lot_count, 2);
        assert.equal(firstLotState.readiness_status, 'ready');
      },
    );
  });
});

test('readiness recalculation handles staff-raised limits without clearing manual block or rejection', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withTransaction(
      migrator,
      {
        actorType: 'staff_user',
        actorUserId: fixture.tenantA.staffUserId,
        requestId: 'place-bid-limit-readiness-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        await migrator.query(
          `
          update auction_registrations
          set
            current_leading_lot_count = 1,
            total_winning_lot_count = 1,
            max_winning_lot_limit = 1
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        await migrator.query('select * from recalculate_registration_readiness($1)', [
          fixture.tenantA.registrationId,
        ]);

        let status = await migrator.query(
          `
          select readiness_status, readiness_blockers
          from auction_registrations
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        assert.equal(status.rows[0].readiness_status, 'limit_reached');
        assert.deepEqual(status.rows[0].readiness_blockers, ['limit_reached']);

        await migrator.query(
          `
          update auction_registrations
          set max_winning_lot_limit = 2
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        await migrator.query('select * from recalculate_registration_readiness($1)', [
          fixture.tenantA.registrationId,
        ]);

        status = await migrator.query(
          `
          select readiness_status, readiness_blockers
          from auction_registrations
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        assert.equal(status.rows[0].readiness_status, 'ready');
        assert.deepEqual(status.rows[0].readiness_blockers, []);

        await migrator.query(
          `
          update auction_registrations
          set
            manual_blocked = true,
            current_leading_lot_count = 0,
            total_winning_lot_count = 0,
            max_winning_lot_limit = 3
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        await migrator.query('select * from recalculate_registration_readiness($1)', [
          fixture.tenantA.registrationId,
        ]);

        status = await migrator.query(
          `
          select readiness_status, readiness_blockers
          from auction_registrations
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );
        assert.equal(status.rows[0].readiness_status, 'blocked');
        assert.deepEqual(status.rows[0].readiness_blockers, ['manual_blocked']);

        await migrator.query(
          `
          update auction_registrations
          set
            registration_status = 'rejected',
            manual_blocked = false,
            current_leading_lot_count = 0,
            total_winning_lot_count = 0,
            max_winning_lot_limit = 5
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.secondRegistrationId],
        );
        await migrator.query('select * from recalculate_registration_readiness($1)', [
          fixture.tenantA.secondRegistrationId,
        ]);

        status = await migrator.query(
          `
          select readiness_status, readiness_blockers
          from auction_registrations
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.secondRegistrationId],
        );
        assert.equal(status.rows[0].readiness_status, 'rejected');
        assert.deepEqual(status.rows[0].readiness_blockers, ['registration_rejected']);
      },
    );
  });
});

test('rolling back an outbid leaves the original leader, lot, audit, and counts intact', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-outbid-rollback-opening',
          tenantId: fixture.tenantA.tenantId,
        },
        () =>
          placeBid(app, fixture.tenantA, {
            amount: '100.00',
            idempotencyKey: 'place-bid-outbid-rollback-opening',
            requestId: 'place-bid-outbid-rollback-opening',
          }),
      );

      await app.query('begin');
      try {
        await setLocalTenantContext(app, {
          actorType: 'bidder',
          actorUserId: secondBidderFixture.bidderUserId,
          requestId: 'place-bid-outbid-rollback',
          tenantId: fixture.tenantA.tenantId,
        });

        const response = await placeBid(app, secondBidderFixture, {
          amount: '120.00',
          idempotencyKey: 'place-bid-outbid-rollback',
          requestId: 'place-bid-outbid-rollback',
        });

        assert.equal(response.status, 'accepted', JSON.stringify(response));
        await app.query('rollback');
      } catch (error) {
        await app.query('rollback').catch(() => {});
        throw error;
      }
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-outbid-rollback-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const oldLeaderState = await readBidState(migrator, fixture.tenantA);
        const newLeaderState = await readBidState(migrator, secondBidderFixture);
        const auditCounts = await readAuditActionCounts(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
        );

        assert.equal(oldLeaderState.bid_count, 1);
        assert.equal(oldLeaderState.current_bid_amount, '100.00');
        assert.equal(
          oldLeaderState.current_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(oldLeaderState.current_leading_lot_count, 1);
        assert.equal(oldLeaderState.total_winning_lot_count, 1);
        assert.equal(newLeaderState.current_leading_lot_count, 0);
        assert.equal(newLeaderState.total_winning_lot_count, 0);
        assert.equal(auditCounts['bid.accepted'], 1);
        assert.equal(auditCounts['bidder.outbid'] || 0, 0);
      },
    );
  });
});

test(
  'bid waiting on a lot past its deadline is rejected',
  { todo: 'T008: source deadline protocol uses transaction time' },
  async (t) => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (locker) => {
      const fixture = (await createFixture(locker)).tenantA;
      await withTransaction(
        locker,
        {
          actorType: 'system',
          tenantId: fixture.tenantId,
          requestId: 'deadline-barrier-setup',
        },
        () =>
          locker.query(
            "update lots set scheduled_close_at = now() + interval '2 seconds', effective_close_at = now() + interval '2 seconds' where id = $1 and tenant_id = $2",
            [fixture.lotId, fixture.tenantId],
          ),
      );

      await withClient(connectionStringFor('DATABASE_URL'), async (bidder) => {
        await locker.query('begin');
        let pending;
        try {
          await setLocalTenantContext(locker, {
            actorType: 'system',
            tenantId: fixture.tenantId,
            requestId: 'deadline-barrier-lock',
          });
          await locker.query('select id from lots where id = $1 for update', [fixture.lotId]);
          const pid = (await bidder.query('select pg_backend_pid() as pid')).rows[0].pid;
          pending = withTransaction(
            bidder,
            {
              actorType: 'bidder',
              actorUserId: fixture.bidderUserId,
              tenantId: fixture.tenantId,
              requestId: 'deadline-barrier-bid',
            },
            async () => {
              await bidder.query("set local statement_timeout = '8s'");
              return placeBid(bidder, fixture, {
                idempotencyKey: 'deadline-barrier',
                requestId: 'deadline-barrier-bid',
              });
            },
          );
          pending.catch(() => {});

          let blocked = false;
          for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
            const result = await locker.query(
              'select cardinality(pg_blocking_pids($1)) > 0 as blocked',
              [pid],
            );
            blocked = result.rows[0].blocked;
            if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.equal(blocked, true, 'bid must reach the lot-lock barrier');
          const timing = await locker.query(
            'select clock_timestamp() < effective_close_at as before_deadline, extract(epoch from (effective_close_at - clock_timestamp())) * 1000 as ms_to_deadline from lots where id = $1',
            [fixture.lotId],
          );
          assert.equal(
            timing.rows[0].before_deadline,
            true,
            'barrier must be reached before deadline',
          );
          await locker.query(
            'select pg_sleep(greatest(0, extract(epoch from (effective_close_at - clock_timestamp())) + 0.1)) from lots where id = $1',
            [fixture.lotId],
          );
          const late = await locker.query(
            'select extract(epoch from (clock_timestamp() - effective_close_at)) * 1000 as ms_after_deadline from lots where id = $1',
            [fixture.lotId],
          );
          await locker.query('commit');
          const result = await pending;
          t.diagnostic(
            JSON.stringify({
              ms_to_deadline_when_blocked: Number(timing.rows[0].ms_to_deadline),
              ms_after_deadline_at_release: Number(late.rows[0].ms_after_deadline),
              status: result.status,
            }),
          );
          assert.equal(result.status, 'rejected');
          assert.equal(result.reason, 'LOT_CLOSED');
        } finally {
          await locker.query('rollback').catch(() => {});
          if (pending) await pending.catch(() => {});
        }
      });
    });
  },
);

test(
  'bid waiting on a lot observes a committed user revocation',
  { todo: 'T008: revocation is not yet serialized with bidding' },
  async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (locker) => {
      const fixture = (await createFixture(locker)).tenantA;
      await withClient(connectionStringFor('DATABASE_URL'), async (bidder) => {
        await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (revoker) => {
          await locker.query('begin');
          let pending;
          try {
            await setLocalTenantContext(locker, {
              actorType: 'system',
              tenantId: fixture.tenantId,
              requestId: 'revocation-barrier-lock',
            });
            await locker.query('select id from lots where id = $1 for update', [fixture.lotId]);
            const pid = (await bidder.query('select pg_backend_pid() as pid')).rows[0].pid;
            pending = withTransaction(
              bidder,
              {
                actorType: 'bidder',
                actorUserId: fixture.bidderUserId,
                tenantId: fixture.tenantId,
                requestId: 'revocation-barrier-bid',
              },
              async () => {
                await bidder.query("set local statement_timeout = '8s'");
                return placeBid(bidder, fixture, { idempotencyKey: 'revocation-barrier' });
              },
            );
            pending.catch(() => {});
            let blocked = false;
            for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
              blocked = (
                await locker.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])
              ).rows[0].blocked;
              if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
            }
            assert.equal(blocked, true, 'bid must reach the lot-lock barrier');
            await revoker.query("update users set status = 'suspended' where id = $1", [
              fixture.bidderUserId,
            ]);
            await locker.query('commit');
            const result = await pending;
            assert.equal(result.status, 'rejected');
            assert.equal(result.reason, 'BIDDER_ACCOUNT_NOT_ACTIVE');
          } finally {
            await locker.query('rollback').catch(() => {});
            if (pending) await pending.catch(() => {});
          }
        });
      });
    });
  },
);

test(
  'synthetic auction-lock bid contention probe',
  { skip: process.env.AUCTIONPRO_RUN_LOCK_PROBE !== '1' },
  async (t) => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = (await createFixture(migrator)).tenantA;
      const clients = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const client = new Client({ connectionString: connectionStringFor('DATABASE_URL') });
          await client.connect();
          return client;
        }),
      );
      const waits = [];
      const statuses = {};
      const start = performance.now();
      try {
        await Promise.all(
          clients.map(async (client, index) => {
            for (let sequence = 0; sequence < 8; sequence += 1) {
              const key = `lock-probe-${index}-${sequence}`;
              const bidderFixture =
                index % 2 === 0
                  ? fixture
                  : {
                      ...fixture,
                      bidderUserId: fixture.secondBidderUserId,
                      bidderProfileId: fixture.secondBidderProfileId,
                      registrationId: fixture.secondRegistrationId,
                    };
              await withTransaction(
                client,
                {
                  actorType: 'bidder',
                  actorUserId: bidderFixture.bidderUserId,
                  tenantId: fixture.tenantId,
                  requestId: key,
                },
                async () => {
                  await client.query('select pg_advisory_xact_lock_shared(31000, 1)');
                  const before = performance.now();
                  await client.query('select pg_advisory_xact_lock(31001, hashtext($1))', [
                    fixture.auctionId,
                  ]);
                  waits.push(performance.now() - before);
                  const result = await placeBid(client, bidderFixture, {
                    amount: String(100 + (sequence * clients.length + index) * 10),
                    idempotencyKey: key,
                    requestId: key,
                  });
                  statuses[result.status] = (statuses[result.status] || 0) + 1;
                },
              );
            }
          }),
        );
      } finally {
        await Promise.all(clients.map((client) => client.end()));
      }
      waits.sort((a, b) => a - b);
      const elapsed = (performance.now() - start) / 1000;
      assert.equal(waits.length, 32);
      assert.equal(
        Object.values(statuses).reduce((sum, count) => sum + count, 0),
        32,
      );
      t.diagnostic(
        JSON.stringify({
          clients: 4,
          requests: waits.length,
          statuses,
          elapsed_seconds: elapsed,
          requests_per_second: waits.length / elapsed,
          wait_p50_ms: waits[15],
          wait_p95_ms: waits[30],
          wait_max_ms: waits[31],
        }),
      );
    });
  },
);

test('close waiting on a pre-deadline bid rechecks the deadline and winner',
  { todo: 'T025: source close uses transaction time after lock waits' }, async (t) => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (setup) => {
      const fixture = (await createFixture(setup)).tenantA;
      await withTransaction(setup, {
        actorType: 'system', tenantId: fixture.tenantId, requestId: 'bid-close-setup',
      }, async () => {
        await setup.query('update auctions set soft_close_enabled = false where tenant_id = $1 and id = $2', [fixture.tenantId, fixture.auctionId]);
        await setup.query(`
          update lots set scheduled_close_at = now() + interval '2 seconds',
                          effective_close_at = now() + interval '2 seconds'
          where tenant_id = $1 and id = $2
        `, [fixture.tenantId, fixture.lotId]);
      });
      await withClient(connectionStringFor('DATABASE_URL'), async (bidder) => {
        await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (closer) => {
          await bidder.query('begin');
          let pending;
          try {
            await bidder.query("set local statement_timeout = '8s'");
            await setLocalTenantContext(bidder, {
              actorType: 'bidder', actorUserId: fixture.bidderUserId,
              tenantId: fixture.tenantId, requestId: 'bid-close-bid',
            });
            const bid = await placeBid(bidder, fixture, {
              idempotencyKey: 'bid-close-bid', requestId: 'bid-close-bid',
            });
            assert.equal(bid.status, 'accepted');
            const pid = (await closer.query('select pg_backend_pid() as pid')).rows[0].pid;
            pending = withTransaction(closer, {
              actorType: 'system', tenantId: fixture.tenantId, requestId: 'bid-close-close',
            }, async () => {
              await closer.query("set local statement_timeout = '8s'");
              return (await closer.query('select close_lot($1, $2, $3) as result', [
                fixture.auctionId, fixture.lotId, 'bid-close-close',
              ])).rows[0].result;
            });
            pending.catch(() => {});
            let blocked = false;
            for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
              blocked = (await setup.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])).rows[0].blocked;
              if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
            }
            assert.equal(blocked, true, 'close must wait for the bid transaction');
            const timing = await bidder.query('select clock_timestamp() < effective_close_at as before_deadline from lots where id = $1', [fixture.lotId]);
            assert.equal(timing.rows[0].before_deadline, true);
            await bidder.query('select pg_sleep(greatest(0, extract(epoch from (effective_close_at - clock_timestamp())) + 0.1)) from lots where id = $1', [fixture.lotId]);
            await bidder.query('commit');
            const result = await pending;
            t.diagnostic(JSON.stringify({ status: result.status, reason: result.reason }));
            assert.equal(result.status, 'sold');
            assert.equal(result.winnerAuctionRegistrationId, fixture.registrationId);
          } finally {
            await bidder.query('rollback').catch(() => {});
            if (pending) await pending.catch(() => {});
          }
        });
      });
    });
  });

test('email terminal audit foreign keys respond to auction and lot row lock modes', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (locker) => {
    const fixture = (await createFixture(locker)).tenantA;
    const outboxId = await withTransaction(locker, {
      actorType: 'system', tenantId: fixture.tenantId, requestId: 'worker-lock-setup',
    }, async () => {
      const queued = await locker.query(`select queue_email_outbox(
        $1, $2, $3, null, null, 'synthetic@example.test', 'test_template', '{}'::jsonb,
        'worker-lock-audit') as id`, [fixture.tenantId, fixture.auctionId, fixture.lotId]);
      await locker.query("update email_outbox set status = 'processing', processing_started_at = now() where tenant_id = $1 and id = $2", [fixture.tenantId, queued.rows[0].id]);
      return queued.rows[0].id;
    });
    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      for (const [table, parentId, mode, shouldWait] of [
        ['auctions', fixture.auctionId, 'update', true],
        ['auctions', fixture.auctionId, 'no key update', false],
        ['lots', fixture.lotId, 'update', true],
        ['lots', fixture.lotId, 'no key update', false],
      ]) {
        let pending;
        await locker.query('begin');
        await worker.query('begin');
        try {
          await locker.query("set local statement_timeout = '8s'");
          await worker.query("set local statement_timeout = '8s'");
          await setLocalTenantContext(locker, {
            actorType: 'system', tenantId: fixture.tenantId, requestId: 'worker-parent-lock',
          });
          await locker.query(`select id from ${table} where tenant_id = $1 and id = $2 for ${mode}`, [fixture.tenantId, parentId]);
          const pid = (await worker.query('select pg_backend_pid() as pid')).rows[0].pid;
          const lockerPid = (await locker.query('select pg_backend_pid() as pid')).rows[0].pid;
          pending = worker.query('select mark_email_outbox_sent($1, $2, now()) as marked', [fixture.tenantId, outboxId]);
          pending.catch(() => {});
          if (shouldWait) {
            let blocked = false;
            for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
              blocked = (await locker.query('select $2::integer = any(pg_blocking_pids($1)) as blocked', [pid, lockerPid])).rows[0].blocked;
              if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
            }
            assert.equal(blocked, true, `terminal audit must wait for the ${table} parent lock`);
            await locker.query('rollback');
          }
          assert.equal((await pending).rows[0].marked, true);
        } finally {
          await locker.query('rollback').catch(() => {});
          if (pending) await pending.catch(() => {});
          await worker.query('rollback').catch(() => {});
        }
      }
    });
  });
});

test('request identity insertion waits for a conflicting lot row lock', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (locker) => {
    const fixture = (await createFixture(locker)).tenantA;
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (claimant) => {
      await locker.query('begin');
      await claimant.query('begin');
      let pending;
      try {
        await locker.query("set local statement_timeout = '8s'");
        await claimant.query("set local statement_timeout = '8s'");
        await setLocalTenantContext(locker, {
          actorType: 'system', tenantId: fixture.tenantId, requestId: 'claim-parent-lock',
        });
        await setLocalTenantContext(claimant, {
          actorType: 'system', tenantId: fixture.tenantId, requestId: 'claim-parent-insert',
        });
        const expiryColumn = await claimant.query(`select exists (
          select 1 from information_schema.columns where table_schema = 'public'
            and table_name = 'bid_idempotency_keys' and column_name = 'expires_at'
        ) as present`);
        await locker.query('select id from lots where tenant_id = $1 and id = $2 for update', [fixture.tenantId, fixture.lotId]);
        const pid = (await claimant.query('select pg_backend_pid() as pid')).rows[0].pid;
        const expiryName = expiryColumn.rows[0].present ? ', expires_at' : '';
        const expiryValue = expiryColumn.rows[0].present ? ", now() + interval '1 day'" : '';
        pending = claimant.query(`
          insert into bid_idempotency_keys
            (tenant_id, auction_id, lot_id, auction_registration_id, idempotency_key, result_status${expiryName})
          values ($1, $2, $3, $4, 'claim-parent-test', 'processing'${expiryValue})
        `, [fixture.tenantId, fixture.auctionId, fixture.lotId, fixture.registrationId]);
        pending.catch(() => {});
        let blocked = false;
        for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
          blocked = (await locker.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])).rows[0].blocked;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.equal(blocked, true, 'the foreign-key check must wait for the lot lock');
        await locker.query('rollback');
        assert.equal((await pending).rowCount, 1);
      } finally {
        await locker.query('rollback').catch(() => {});
        if (pending) await pending.catch(() => {});
        await claimant.query('rollback').catch(() => {});
      }
    });
  });
});

test('candidate revocation gate orders in-flight and subsequent synthetic transactions', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (first) => {
    const fixture = (await createFixture(first)).tenantA;
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (revoker) => {
      await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (later) => {
        await Promise.all([first.query('begin'), revoker.query('begin'), later.query('begin')]);
        let revoke;
        let next;
        try {
          await Promise.all([
            first.query("set local statement_timeout = '8s'"),
            revoker.query("set local statement_timeout = '8s'"),
            later.query("set local statement_timeout = '8s'"),
          ]);
          await first.query('select pg_advisory_xact_lock_shared(31000, 1)');
          const revokePid = (await revoker.query('select pg_backend_pid() as pid')).rows[0].pid;
          const laterPid = (await later.query('select pg_backend_pid() as pid')).rows[0].pid;
          revoke = (async () => {
            await revoker.query('select pg_advisory_xact_lock(31000, 1)');
            await revoker.query("update users set status = 'suspended' where id = $1", [
              fixture.bidderUserId,
            ]);
            await revoker.query('commit');
          })();
          revoke.catch(() => {});
          let blocked = false;
          for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
            blocked = (
              await first.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [
                revokePid,
              ])
            ).rows[0].blocked;
            if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.equal(blocked, true, 'revocation must wait for the first transaction');
          next = (async () => {
            await later.query('select pg_advisory_xact_lock_shared(31000, 1)');
            const result = await later.query('select status from users where id = $1', [
              fixture.bidderUserId,
            ]);
            await later.query('commit');
            return result.rows[0].status;
          })();
          next.catch(() => {});
          blocked = false;
          for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
            blocked = (
              await first.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [
                laterPid,
              ])
            ).rows[0].blocked;
            if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.equal(blocked, true, 'the later transaction must wait behind revocation');
          await first.query('commit');
          await revoke;
          assert.equal(await next, 'suspended');
        } finally {
          await first.query('rollback').catch(() => {});
          if (revoke) await revoke.catch(() => {});
          if (next) await next.catch(() => {});
          await revoker.query('rollback').catch(() => {});
          await later.query('rollback').catch(() => {});
        }
      });
    });
  });
});

test('candidate gate lets an in-flight bid finish before revocation', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (revoker) => {
    const fixture = (await createFixture(revoker)).tenantA;
    await withClient(connectionStringFor('DATABASE_URL'), async (bidder) => {
      await bidder.query('begin');
      await revoker.query('begin');
      let pending;
      try {
        await bidder.query("set local statement_timeout = '8s'");
        await revoker.query("set local statement_timeout = '8s'");
        await setLocalTenantContext(bidder, {
          actorType: 'bidder', actorUserId: fixture.bidderUserId,
          tenantId: fixture.tenantId, requestId: 'gate-inflight-bid',
        });
        await bidder.query('select pg_advisory_xact_lock_shared(31000, 1)');
        const bid = await placeBid(bidder, fixture, { idempotencyKey: 'gate-inflight-bid' });
        assert.equal(bid.status, 'accepted');
        const pid = (await revoker.query('select pg_backend_pid() as pid')).rows[0].pid;
        pending = (async () => {
          await revoker.query('select pg_advisory_xact_lock(31000, 1)');
          await revoker.query("update users set status = 'suspended' where id = $1", [fixture.bidderUserId]);
          await revoker.query('commit');
        })();
        pending.catch(() => {});
        let blocked = false;
        for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
          blocked = (await bidder.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])).rows[0].blocked;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.equal(blocked, true, 'revocation must wait for the in-flight bid');
        await bidder.query('commit');
        await pending;
        const readEffects = () => withTransaction(revoker, {
          actorType: 'system', tenantId: fixture.tenantId, requestId: 'gate-inflight-read',
        }, async () => {
          const state = await readBidState(revoker, fixture);
          const counts = await revoker.query(`
            select (select count(*)::int from audit_events where tenant_id = $1) as audits,
                   (select count(*)::int from email_outbox where tenant_id = $1) as emails,
                   (select count(*)::int from broadcast_outbox where tenant_id = $1) as broadcasts
          `, [fixture.tenantId]);
          return { state, counts: counts.rows[0] };
        });
        const beforeReplay = await readEffects();
        const replay = await withTransaction(bidder, {
          actorType: 'bidder', actorUserId: fixture.bidderUserId,
          tenantId: fixture.tenantId, requestId: 'gate-inflight-replay',
        }, async () => {
          await bidder.query('select pg_advisory_xact_lock_shared(31000, 1)');
          return placeBid(bidder, fixture, { idempotencyKey: 'gate-inflight-bid' });
        });
        assert.equal(replay.status, 'rejected');
        assert.equal(replay.reason, 'BIDDER_ACCOUNT_NOT_ACTIVE');
        assert.equal(beforeReplay.state.bid_count, 1);
        assert.equal(beforeReplay.state.idempotency_count, 1);
        assert.equal(beforeReplay.state.idempotency_result_status, 'accepted');
        assert.deepEqual(await readEffects(), beforeReplay);
      } finally {
        await bidder.query('rollback').catch(() => {});
        if (pending) await pending.catch(() => {});
        await revoker.query('rollback').catch(() => {});
      }
    });
  });
});

test('candidate gate lets committed revocation precede a waiting bid', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (revoker) => {
    const fixture = (await createFixture(revoker)).tenantA;
    await withClient(connectionStringFor('DATABASE_URL'), async (bidder) => {
      await revoker.query('begin');
      let pending;
      try {
        await revoker.query("set local statement_timeout = '8s'");
        await revoker.query('select pg_advisory_xact_lock(31000, 1)');
        await revoker.query("update users set status = 'suspended' where id = $1", [fixture.bidderUserId]);
        const pid = (await bidder.query('select pg_backend_pid() as pid')).rows[0].pid;
        pending = withTransaction(bidder, {
          actorType: 'bidder', actorUserId: fixture.bidderUserId,
          tenantId: fixture.tenantId, requestId: 'gate-revoked-bid',
        }, async () => {
          await bidder.query("set local statement_timeout = '8s'");
          await bidder.query('select pg_advisory_xact_lock_shared(31000, 1)');
          return placeBid(bidder, fixture, { idempotencyKey: 'gate-revoked-bid' });
        });
        pending.catch(() => {});
        let blocked = false;
        for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
          blocked = (await revoker.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])).rows[0].blocked;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.equal(blocked, true, 'bid must wait for revocation to finish');
        await revoker.query('commit');
        const result = await pending;
        assert.equal(result.status, 'rejected');
        assert.equal(result.reason, 'BIDDER_ACCOUNT_NOT_ACTIVE');
        await withTransaction(revoker, {
          actorType: 'system', tenantId: fixture.tenantId, requestId: 'gate-revoked-read',
        }, async () => {
          const state = await readBidState(revoker, fixture);
          assert.equal(state.bid_count, 0);
          assert.equal(state.idempotency_count, 0);
          assert.equal(state.lot_bid_count, 0);
        });
      } finally {
        await revoker.query('rollback').catch(() => {});
        if (pending) await pending.catch(() => {});
      }
    });
  });
});

test('place_bid same-lot concurrent same amount leaves one leader and rejects against updated bid', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (appB) => {
      await migrator.query('begin');
      try {
        await setLocalTenantContext(migrator, {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-same-lot-race-a-lock',
          tenantId: fixture.tenantA.tenantId,
        });
        await migrator.query(
          `
          select 1
          from lots
          where tenant_id = $1
            and id = $2
          for update
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );

        const blockedSecondBid = withTransaction(
          appB,
          {
            actorType: 'bidder',
            actorUserId: secondBidderFixture.bidderUserId,
            requestId: 'place-bid-same-lot-race-b',
            tenantId: fixture.tenantA.tenantId,
          },
          () =>
            placeBid(appB, secondBidderFixture, {
              amount: '100.00',
              idempotencyKey: 'place-bid-same-lot-race-b',
              requestId: 'place-bid-same-lot-race-b',
            }),
        );

        const openingResponse = await placeBid(migrator, fixture.tenantA, {
          amount: '100.00',
          idempotencyKey: 'place-bid-same-lot-race-a',
          requestId: 'place-bid-same-lot-race-a',
        });
        await migrator.query('commit');

        const rejectedResponse = await blockedSecondBid;

        assert.equal(openingResponse.status, 'accepted');
        assert.equal(rejectedResponse.status, 'rejected');
        assert.equal(rejectedResponse.reason, 'BID_TOO_LOW');
        assert.equal(rejectedResponse.nextRequiredBidAmount, '110.00');
      } catch (error) {
        await migrator.query('rollback').catch(() => {});
        throw error;
      }
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-same-lot-race-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const firstState = await readBidState(migrator, fixture.tenantA);
        const secondState = await readBidState(migrator, secondBidderFixture);
        const totalCurrentLeaders =
          firstState.current_leading_lot_count + secondState.current_leading_lot_count;

        assert.equal(firstState.bid_count, 1);
        assert.equal(firstState.current_bid_amount, '100.00');
        assert.equal(firstState.lot_bid_count, 1);
        assert.equal(totalCurrentLeaders, 1);
        assert.equal(firstState.total_winning_lot_count + secondState.total_winning_lot_count, 1);
      },
    );
  });
});

test('place_bid higher concurrent second bid waits on lot lock then outbids first leader', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (appB) => {
      await migrator.query('begin');
      try {
        await setLocalTenantContext(migrator, {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-higher-race-a-lock',
          tenantId: fixture.tenantA.tenantId,
        });
        await migrator.query(
          `
          select 1
          from lots
          where tenant_id = $1
            and id = $2
          for update
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );

        const blockedSecondBid = withTransaction(
          appB,
          {
            actorType: 'bidder',
            actorUserId: secondBidderFixture.bidderUserId,
            requestId: 'place-bid-higher-race-b',
            tenantId: fixture.tenantA.tenantId,
          },
          () =>
            placeBid(appB, secondBidderFixture, {
              amount: '120.00',
              idempotencyKey: 'place-bid-higher-race-b',
              requestId: 'place-bid-higher-race-b',
            }),
        );

        const openingResponse = await placeBid(migrator, fixture.tenantA, {
          amount: '100.00',
          idempotencyKey: 'place-bid-higher-race-a',
          requestId: 'place-bid-higher-race-a',
        });
        await migrator.query('commit');

        const outbidResponse = await blockedSecondBid;

        assert.equal(openingResponse.status, 'accepted');
        assert.equal(outbidResponse.status, 'accepted');
        assert.equal(outbidResponse.currentBidAmount, '120.00');
        assert.equal(outbidResponse.previousLeadingRegistrationChanged, true);
      } catch (error) {
        await migrator.query('rollback').catch(() => {});
        throw error;
      }
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-higher-race-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const oldLeaderState = await readBidState(migrator, fixture.tenantA);
        const newLeaderState = await readBidState(migrator, secondBidderFixture);

        assert.equal(oldLeaderState.bid_count, 2);
        assert.equal(oldLeaderState.current_bid_amount, '120.00');
        assert.equal(
          oldLeaderState.current_leading_auction_registration_id,
          secondBidderFixture.registrationId,
        );
        assert.equal(oldLeaderState.current_leading_lot_count, 0);
        assert.equal(oldLeaderState.total_winning_lot_count, 0);
        assert.equal(newLeaderState.current_leading_lot_count, 1);
        assert.equal(newLeaderState.total_winning_lot_count, 1);
      },
    );
  });
});

test('place_bid same-lot concurrent proxy and manual bids leave exactly one leader', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondBidderFixture = {
      ...fixture.tenantA,
      bidderProfileId: fixture.tenantA.secondBidderProfileId,
      bidderUserId: fixture.tenantA.secondBidderUserId,
      registrationId: fixture.tenantA.secondRegistrationId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (appB) => {
      await migrator.query('begin');
      try {
        await setLocalTenantContext(migrator, {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-proxy-manual-race-a-lock',
          tenantId: fixture.tenantA.tenantId,
        });
        await migrator.query(
          `
          select 1
          from lots
          where tenant_id = $1
            and id = $2
          for update
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.lotId],
        );

        const blockedManualBid = withTransaction(
          appB,
          {
            actorType: 'bidder',
            actorUserId: secondBidderFixture.bidderUserId,
            requestId: 'place-bid-proxy-manual-race-b',
            tenantId: fixture.tenantA.tenantId,
          },
          () =>
            placeBid(appB, secondBidderFixture, {
              amount: '120.00',
              idempotencyKey: 'place-bid-proxy-manual-race-b',
              requestId: 'place-bid-proxy-manual-race-b',
            }),
        );

        const openingProxyResponse = await placeBid(migrator, fixture.tenantA, {
          amount: '275.00',
          idempotencyKey: 'place-bid-proxy-manual-race-a',
          requestId: 'place-bid-proxy-manual-race-a',
          requestMetadata: {
            bidMode: 'proxy',
            source: 'db-test',
          },
        });
        await migrator.query('commit');

        const manualResponse = await blockedManualBid;

        assert.equal(openingProxyResponse.status, 'accepted');
        assert.equal(openingProxyResponse.isCurrentLeader, true);
        assert.equal(openingProxyResponse.currentBidAmount, '100.00');
        assert.equal(manualResponse.status, 'accepted');
        assert.equal(manualResponse.isCurrentLeader, false);
        assert.equal(manualResponse.previousLeadingRegistrationChanged, false);
        assert.equal(manualResponse.currentBidAmount, '130.00');
        assert.equal(manualResponse.nextRequiredBidAmount, '140.00');
      } catch (error) {
        await migrator.query('rollback').catch(() => {});
        throw error;
      }
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-proxy-manual-race-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const incumbentState = await readBidState(migrator, fixture.tenantA);
        const challengerState = await readBidState(migrator, secondBidderFixture);
        const proxyMaximum = await readProxyBidMaximum(
          migrator,
          fixture.tenantA.tenantId,
          fixture.tenantA.lotId,
          fixture.tenantA.registrationId,
        );
        const totalCurrentLeaders =
          incumbentState.current_leading_lot_count + challengerState.current_leading_lot_count;

        assert.equal(incumbentState.bid_count, 2);
        assert.equal(incumbentState.current_bid_amount, '130.00');
        assert.equal(
          incumbentState.current_leading_auction_registration_id,
          fixture.tenantA.registrationId,
        );
        assert.equal(incumbentState.lot_bid_count, 2);
        assert.equal(totalCurrentLeaders, 1);
        assert.equal(incumbentState.current_leading_lot_count, 1);
        assert.equal(incumbentState.total_winning_lot_count, 1);
        assert.equal(challengerState.current_leading_lot_count, 0);
        assert.equal(challengerState.total_winning_lot_count, 0);
        assert.deepEqual(proxyMaximum, {
          currency: 'CAD',
          maximum_amount: '275.00',
        });
      },
    );
  });
});

test('place_bid serializes same-registration bids across lots so the bidder cannot exceed limit', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const secondLotFixture = {
      ...fixture.tenantA,
      lotId: fixture.tenantA.secondLotId,
    };

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-cross-lot-race-prepare',
        tenantId: fixture.tenantA.tenantId,
      },
      () =>
        migrator.query(
          `
          update auction_registrations
          set max_winning_lot_limit = 1
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
    );

    await withClient(connectionStringFor('DATABASE_URL'), async (appA) => {
      await withClient(connectionStringFor('DATABASE_URL'), async (appB) => {
        const firstBid = withTransaction(
          appA,
          {
            actorType: 'bidder',
            actorUserId: fixture.tenantA.bidderUserId,
            requestId: 'place-bid-cross-lot-race-a',
            tenantId: fixture.tenantA.tenantId,
          },
          () =>
            placeBid(appA, fixture.tenantA, {
              amount: '100.00',
              idempotencyKey: 'place-bid-cross-lot-race-a',
              requestId: 'place-bid-cross-lot-race-a',
            }),
        );
        const secondBid = withTransaction(
          appB,
          {
            actorType: 'bidder',
            actorUserId: fixture.tenantA.bidderUserId,
            requestId: 'place-bid-cross-lot-race-b',
            tenantId: fixture.tenantA.tenantId,
          },
          () =>
            placeBid(appB, secondLotFixture, {
              amount: '100.00',
              idempotencyKey: 'place-bid-cross-lot-race-b',
              requestId: 'place-bid-cross-lot-race-b',
            }),
        );

        const responses = await Promise.all([firstBid, secondBid]);
        const accepted = responses.filter((response) => response.status === 'accepted');
        const rejected = responses.filter((response) => response.status === 'rejected');

        assert.equal(accepted.length, 1, JSON.stringify(responses));
        assert.equal(rejected.length, 1, JSON.stringify(responses));
        assert.equal(rejected[0].reason, 'LIMIT_REACHED');
        assert.equal(rejected[0].winningLotCount.totalWinningLotCount, 1);
      });
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-cross-lot-race-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const counts = await migrator.query(
          `
          select
            (select count(*)::int from bids where tenant_id = $1) as bid_count,
            current_leading_lot_count,
            total_winning_lot_count,
            readiness_status
          from auction_registrations
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        );

        assert.equal(counts.rows[0].bid_count, 1);
        assert.equal(counts.rows[0].current_leading_lot_count, 1);
        assert.equal(counts.rows[0].total_winning_lot_count, 1);
        assert.equal(counts.rows[0].readiness_status, 'limit_reached');
      },
    );
  });
});

test('place_bid replays a duplicate accepted request without mutating state', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-duplicate-first',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-duplicate',
            requestId: 'place-bid-duplicate-first',
          });

          assert.equal(response.status, 'accepted');
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-duplicate-second',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-duplicate',
            requestId: 'place-bid-duplicate-second',
          });

          assert.equal(response.status, 'duplicate');
          assert.equal(response.originalStatus, 'accepted');
          assert.equal(response.acceptedAmount, '100.00');
          assert.equal(response.currentBidAmount, '100.00');
          assert.equal(response.nextRequiredBidAmount, '110.00');
          assert.equal(response.winningLotCount.currentLeadingLotCount, 1);
          assert.equal(response.winningLotCount.totalWinningLotCount, 1);
          assert.equal(response.message, 'This bid request was already processed.');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-duplicate-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 1);
        assert.equal(state.bid_attempt_count, 0);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_result_status, 'accepted');
        assert.equal(state.audit_count, 2);
        assert.equal(state.rejected_audit_count, 0);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.lot_bid_count, 1);
        assert.equal(state.soft_close_extension_count, 0);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
      },
    );
  });
});

for (const [originalStatus, amount] of [['accepted', '100.00'], ['rejected', '90.00']]) {
  test(`place_bid replays an old ${originalStatus} result without new effects`, async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = (await createFixture(migrator)).tenantA;
      const context = {
        actorType: 'bidder', actorUserId: fixture.bidderUserId,
        requestId: 'old-bid-request', tenantId: fixture.tenantId,
      };
      const request = { amount, idempotencyKey: 'old-bid-key', requestId: 'old-bid-request' };

      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        const original = await withTransaction(app, context, () => placeBid(app, fixture, request));
        assert.equal(original.status, originalStatus);

        await withTransaction(migrator, {
          actorType: 'system', requestId: 'age-bid-request', tenantId: fixture.tenantId,
        }, async () => {
          const column = await migrator.query(`
            select exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'bid_idempotency_keys'
                and column_name = 'expires_at') as present
          `);
          // The legacy schema requires expires_at; the target removes it.
          const expiry = column.rows[0].present ? ", expires_at = now() - interval '399 days'" : '';
          const aged = await migrator.query(`
            update bid_idempotency_keys
            set created_at = now() - interval '400 days', completed_at = now() - interval '400 days'${expiry}
            where tenant_id = $1 and idempotency_key = $2
          `, [fixture.tenantId, request.idempotencyKey]);
          assert.equal(aged.rowCount, 1);
        });

        // Another bidder changes the current lot after the original decision. A retry
        // must still return the original result and leave all later effects intact.
        const competing = await withTransaction(app, {
          ...context, actorUserId: fixture.secondBidderUserId, requestId: 'old-bid-intervening',
        }, () => placeBid(app, fixture, {
          amount: originalStatus === 'accepted' ? '110.00' : '100.00',
          bidderUserId: fixture.secondBidderUserId,
          idempotencyKey: 'old-bid-intervening', requestId: 'old-bid-intervening',
        }));
        assert.equal(competing.status, 'accepted');

        const readState = () => withTransaction(migrator, {
          actorType: 'system', requestId: 'old-bid-read', tenantId: fixture.tenantId,
        }, async () => {
          const state = await readBidState(migrator, fixture);
          const effects = await migrator.query(`
            select (select count(*)::int from audit_events where tenant_id = $1) as audits,
                   (select count(*)::int from email_outbox where tenant_id = $1) as emails,
                   (select count(*)::int from broadcast_outbox where tenant_id = $1) as broadcasts
          `, [fixture.tenantId]);
          return { state, effects: effects.rows[0] };
        });
        const before = await readState();
        const replay = await withTransaction(app, context, () => placeBid(app, fixture, request));
        const after = await readState();

        assert.equal(replay.status, 'duplicate');
        assert.equal(replay.originalStatus, originalStatus);
        assert.equal(replay.reason, original.reason);
        assert.equal(replay.nextRequiredBidAmount, original.nextRequiredBidAmount);
        assert.deepEqual(after, before);
      });
    });
  });
}

test('place_bid recovers a committed result after the original connection closes', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = (await createFixture(migrator)).tenantA;
    const context = {
      actorType: 'bidder', actorUserId: fixture.bidderUserId,
      requestId: 'lost-response-bid', tenantId: fixture.tenantId,
    };
    const request = { idempotencyKey: 'lost-response-bid', requestId: 'lost-response-bid' };
    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      // Discard the result as if the caller did not receive the commit response.
      await withTransaction(app, context, () => placeBid(app, fixture, request));
    });
    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const recovered = await withTransaction(app, context, () => placeBid(app, fixture, request));
      assert.equal(recovered.status, 'duplicate');
      assert.equal(recovered.originalStatus, 'accepted');
      assert.equal(recovered.acceptedAmount, '100.00');
    });
    await withTransaction(migrator, {
      actorType: 'system', requestId: 'lost-response-read', tenantId: fixture.tenantId,
    }, async () => {
      const state = await readBidState(migrator, fixture);
      assert.equal(state.bid_count, 1);
      assert.equal(state.idempotency_count, 1);
      assert.equal(state.lot_bid_count, 1);
      assert.equal(state.audit_count, 2);
    });
  });
});

test('place_bid concurrent duplicate requests do not both process', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (appA) => {
      await withClient(connectionStringFor('DATABASE_URL'), async (appB) => {
        const responses = await Promise.all([
          withTransaction(
            appA,
            {
              actorType: 'bidder',
              actorUserId: fixture.tenantA.bidderUserId,
              requestId: 'place-bid-concurrent-a',
              tenantId: fixture.tenantA.tenantId,
            },
            () =>
              placeBid(appA, fixture.tenantA, {
                idempotencyKey: 'place-bid-concurrent',
                requestId: 'place-bid-concurrent-a',
              }),
          ),
          withTransaction(
            appB,
            {
              actorType: 'bidder',
              actorUserId: fixture.tenantA.bidderUserId,
              requestId: 'place-bid-concurrent-b',
              tenantId: fixture.tenantA.tenantId,
            },
            () =>
              placeBid(appB, fixture.tenantA, {
                idempotencyKey: 'place-bid-concurrent',
                requestId: 'place-bid-concurrent-b',
              }),
          ),
        ]);

        assert.deepEqual(responses.map((response) => response.status).sort(), [
          'accepted',
          'duplicate',
        ]);
      });
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-concurrent-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 1);
        assert.equal(state.bid_attempt_count, 0);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_result_status, 'accepted');
        assert.equal(state.audit_count, 2);
        assert.equal(state.rejected_audit_count, 0);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.lot_bid_count, 1);
        assert.equal(state.soft_close_extension_count, 0);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
      },
    );
  });
});

test('place_bid rejects same idempotency key reused with a different amount', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-reuse-first',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-reuse',
            requestId: 'place-bid-reuse-first',
          });

          assert.equal(response.status, 'accepted');
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-reuse-second',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '110.00',
            idempotencyKey: 'place-bid-reuse',
            requestId: 'place-bid-reuse-second',
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-reuse-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 1);
        assert.equal(state.bid_attempt_count, 1);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_result_status, 'accepted');
        assert.equal(state.idempotency_bid_attempt_id, null);
        assert.equal(state.bid_attempt_reason, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
        assert.equal(state.bid_attempt_amount, '110.00');
        assert.equal(state.bid_attempt_currency, 'CAD');
        assert.equal(state.bid_attempt_idempotency_key, 'place-bid-reuse');
        assert.equal(state.audit_count, 2);
        assert.equal(state.rejected_audit_count, 1);
        assert.equal(state.current_bid_amount, '100.00');
        assert.equal(state.lot_bid_count, 1);
        assert.equal(state.soft_close_extension_count, 0);
        assert.equal(state.current_leading_lot_count, 1);
        assert.equal(state.total_winning_lot_count, 1);
      },
    );
  });
});

test('place_bid idempotency boundary is tenant scoped', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-tenant-boundary-a',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            idempotencyKey: 'place-bid-shared-key',
            requestId: 'place-bid-tenant-boundary-a',
          });

          assert.equal(response.status, 'accepted');
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantB.bidderUserId,
          requestId: 'place-bid-tenant-boundary-b',
          tenantId: fixture.tenantB.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantB, {
            idempotencyKey: 'place-bid-shared-key',
            requestId: 'place-bid-tenant-boundary-b',
          });

          assert.equal(response.status, 'accepted');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-tenant-boundary-a-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 1);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_record_key, 'place-bid-shared-key');
        assert.equal(state.idempotency_result_status, 'accepted');
      },
    );

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-tenant-boundary-b-read-state',
        tenantId: fixture.tenantB.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantB);

        assert.equal(state.bid_count, 1);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_record_key, 'place-bid-shared-key');
        assert.equal(state.idempotency_result_status, 'accepted');
      },
    );
  });
});

test('place_bid returns stable rejection matrix without mutating accepted state', async () => {
  const cases = [
    {
      idempotencyKey: '',
      reason: 'MISSING_IDEMPOTENCY_KEY',
      storesIdempotency: false,
    },
    {
      amount: '0.00',
      reason: 'INVALID_AMOUNT',
      storesIdempotency: false,
    },
    {
      amount: '100.001',
      reason: 'INVALID_CURRENCY_PRECISION',
      storesIdempotency: false,
    },
    {
      idempotencyKey: 'x'.repeat(129),
      reason: 'INVALID_IDEMPOTENCY_KEY',
      storesIdempotency: false,
    },
    {
      prepare: (client, fixture) =>
        client.query('update users set status = $1 where id = $2', [
          'suspended',
          fixture.tenantA.bidderUserId,
        ]),
      reason: 'BIDDER_ACCOUNT_NOT_ACTIVE',
      storesIdempotency: false,
    },
    {
      overrides: (fixture) => ({ bidderUserId: fixture.tenantB.bidderUserId }),
      reason: 'BIDDER_NOT_REGISTERED',
      storesIdempotency: false,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set accepted_terms_at = null
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'TERMS_NOT_ACCEPTED',
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set registration_status = 'pending'
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'REGISTRATION_PENDING',
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set registration_status = 'rejected'
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'REGISTRATION_REJECTED',
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set manual_blocked = true
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'BIDDER_BLOCKED',
      retained: true,
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set deposit_status = 'missing'
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'DEPOSIT_REQUIRED',
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set deposit_status = 'pending_review'
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'DEPOSIT_NOT_VERIFIED',
      retained: true,
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set proof_status = 'pending_review'
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'PROOF_PENDING_REVIEW',
      retained: true,
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set proof_status = 'rejected'
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'PROOF_REJECTED',
      retained: true,
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set max_winning_lot_limit = 0
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'LIMIT_ZERO',
      retained: true,
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auction_registrations
          set
            current_leading_lot_count = 3,
            total_winning_lot_count = 3,
            max_winning_lot_limit = 3
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.registrationId],
        ),
      reason: 'LIMIT_REACHED',
      retained: true,
      storesIdempotency: true,
    },
    {
      prepare: (client, fixture) =>
        client.query(
          `
          update auctions
          set status = 'published'
          where tenant_id = $1 and id = $2
          `,
          [fixture.tenantA.tenantId, fixture.tenantA.auctionId],
        ),
      reason: 'AUCTION_NOT_OPEN',
      storesIdempotency: true,
    },
    {
      fixture: (fixture) => ({
        ...fixture.tenantA,
        lotId: fixture.tenantA.nonOpenLotId,
      }),
      reason: 'LOT_NOT_OPEN',
      storesIdempotency: true,
    },
    {
      fixture: (fixture) => ({
        ...fixture.tenantA,
        lotId: fixture.tenantA.withdrawnLotId,
      }),
      reason: 'LOT_WITHDRAWN',
      retained: true,
      storesIdempotency: true,
    },
  ];

  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    for (const testCase of cases) {
      const fixture = await createFixture(migrator);
      const targetFixture = testCase.fixture ? testCase.fixture(fixture) : fixture.tenantA;
      const idempotencyKey = Object.prototype.hasOwnProperty.call(testCase, 'idempotencyKey')
        ? testCase.idempotencyKey
        : `place-bid-${testCase.reason.toLowerCase()}`;

      if (testCase.prepare) {
        await withTransaction(
          migrator,
          {
            actorType: 'system',
            requestId: `place-bid-prepare-${testCase.reason.toLowerCase()}`,
            tenantId: fixture.tenantA.tenantId,
          },
          () => testCase.prepare(migrator, fixture),
        );
      }

      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        await withTransaction(
          app,
          {
            actorType: 'bidder',
            actorUserId: fixture.tenantA.bidderUserId,
            requestId: `place-bid-${testCase.reason.toLowerCase()}`,
            tenantId: fixture.tenantA.tenantId,
          },
          async () => {
            const response = await placeBid(app, targetFixture, {
              ...(testCase.overrides ? testCase.overrides(fixture) : {}),
              amount: Object.prototype.hasOwnProperty.call(testCase, 'amount')
                ? testCase.amount
                : '100.00',
              idempotencyKey,
              requestId: `place-bid-${testCase.reason.toLowerCase()}`,
            });

            assert.equal(response.status, 'rejected', testCase.reason);
            assert.equal(response.reason, testCase.reason);
            assert.equal(typeof response.message, 'string');
            assert.equal(response.message.length > 0, true);

            if (['LIMIT_ZERO', 'LIMIT_REACHED'].includes(testCase.reason)) {
              assert.equal(typeof response.winningLotCount, 'object', testCase.reason);
              assert.equal(
                response.winningLotCount.totalWinningLotCount,
                testCase.reason === 'LIMIT_REACHED' ? 3 : 0,
                testCase.reason,
              );
              assert.equal(
                response.winningLotCount.maxWinningLotLimit,
                testCase.reason === 'LIMIT_REACHED' ? 3 : 0,
                testCase.reason,
              );
              assert.equal(
                response.winningLotCount.isLimitReached,
                testCase.reason === 'LIMIT_REACHED',
                testCase.reason,
              );
            }
          },
        );
      });

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: `place-bid-${testCase.reason.toLowerCase()}-read-state`,
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const state = await readBidState(migrator, targetFixture);

          assert.equal(state.bid_count, 0, testCase.reason);
          assert.equal(state.current_bid_amount, null, testCase.reason);
          assert.equal(state.lot_bid_count, 0, testCase.reason);
          assert.equal(state.soft_close_extension_count, 0, testCase.reason);
          assert.equal(
            state.current_leading_lot_count,
            testCase.reason === 'LIMIT_REACHED' ? 3 : 0,
          );
          assert.equal(state.total_winning_lot_count, testCase.reason === 'LIMIT_REACHED' ? 3 : 0);
          assert.equal(state.bid_attempt_count, testCase.retained ? 1 : 0, testCase.reason);
          assert.equal(
            state.idempotency_count,
            testCase.storesIdempotency ? 1 : 0,
            testCase.reason,
          );
          assert.equal(state.rejected_audit_count, testCase.retained ? 1 : 0, testCase.reason);

          if (testCase.retained) {
            assert.equal(state.bid_attempt_reason, testCase.reason);
            assert.equal(state.bid_attempt_amount, '100.00');
            assert.equal(state.bid_attempt_currency, 'CAD');
            assert.equal(state.bid_attempt_idempotency_key, idempotencyKey);
            assert.equal(state.bid_attempt_request_metadata.source, 'db-test');
            assert.equal(state.idempotency_bid_attempt_id, state.bid_attempt_id);
          }
        },
      );
    }
  });
});

test('place_bid rejects bids below opening amount without mutating state', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-too-low',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '90.00',
            idempotencyKey: 'place-bid-too-low',
            requestId: 'place-bid-too-low',
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'BID_TOO_LOW');
          assert.equal(response.nextRequiredBidAmount, '100.00');
        },
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-too-low-duplicate',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            amount: '90.00',
            idempotencyKey: 'place-bid-too-low',
            requestId: 'place-bid-too-low-duplicate',
          });

          assert.equal(response.status, 'duplicate');
          assert.equal(response.originalStatus, 'rejected');
          assert.equal(response.reason, 'BID_TOO_LOW');
          assert.equal(response.nextRequiredBidAmount, '100.00');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-too-low-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

        assert.equal(state.bid_count, 0);
        assert.equal(state.bid_attempt_count, 1);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_key, null);
        assert.equal(state.idempotency_record_key, 'place-bid-too-low');
        assert.equal(state.idempotency_result_status, 'rejected');
        assert.equal(state.idempotency_response_payload.reason, 'BID_TOO_LOW');
        assert.equal(state.idempotency_bid_attempt_id, state.bid_attempt_id);
        assert.equal(state.bid_attempt_reason, 'BID_TOO_LOW');
        assert.equal(state.bid_attempt_amount, '90.00');
        assert.equal(state.bid_attempt_currency, 'CAD');
        assert.equal(state.bid_attempt_idempotency_key, 'place-bid-too-low');
        assert.equal(state.bid_attempt_request_metadata.source, 'db-test');
        assert.equal(state.bid_attempt_request_id, 'place-bid-too-low');
        assert.equal(state.bid_request_id, null);
        assert.equal(state.audit_count, 0);
        assert.equal(state.rejected_audit_count, 1);
        assert.equal(state.current_bid_amount, null);
        assert.equal(state.lot_bid_count, 0);
        assert.equal(state.soft_close_extension_count, 0);
        assert.equal(state.current_leading_lot_count, 0);
        assert.equal(state.total_winning_lot_count, 0);
        assert.equal(state.current_leading_lot_count >= 0, true);
        assert.equal(state.total_winning_lot_count >= 0, true);
      },
    );
  });
});

test('place_bid rejects bids after effective close without mutating state or retaining attempts', async () => {
  // Covers: AE21.4
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);
    const closedFixture = {
      ...fixture.tenantA,
      lotId: fixture.tenantA.closedLotId,
    };

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-lot-closed',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, closedFixture, {
            idempotencyKey: 'place-bid-lot-closed',
            requestId: 'place-bid-lot-closed',
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'LOT_CLOSED');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-lot-closed-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, closedFixture);

        assert.equal(state.bid_count, 0);
        assert.equal(state.bid_attempt_count, 1);
        assert.equal(state.idempotency_count, 1);
        assert.equal(state.idempotency_key, null);
        assert.equal(state.idempotency_record_key, 'place-bid-lot-closed');
        assert.equal(state.idempotency_result_status, 'rejected');
        assert.equal(state.idempotency_bid_attempt_id, state.bid_attempt_id);
        assert.equal(state.bid_attempt_reason, 'LOT_CLOSED');
        assert.equal(state.bid_request_id, null);
        assert.equal(state.audit_count, 0);
        assert.equal(state.rejected_audit_count, 1);
        assert.equal(state.current_bid_amount, null);
        assert.equal(state.lot_bid_count, 0);
        assert.equal(state.soft_close_extension_count, 0);
        assert.equal(state.current_leading_lot_count, 0);
        assert.equal(state.total_winning_lot_count, 0);
        assert.equal(state.current_leading_lot_count >= 0, true);
        assert.equal(state.total_winning_lot_count >= 0, true);
      },
    );
  });
});

test('place_bid fails safely for missing tenant context and cross-tenant lot input', async () => {
  // Covers: AE21.12
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await assert.rejects(
        placeBid(app, fixture.tenantA, {
          idempotencyKey: 'place-bid-missing-context',
          requestId: 'place-bid-missing-context',
        }),
        /missing app.current_tenant_id/,
      );

      await withTransaction(
        app,
        {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-cross-tenant',
          tenantId: fixture.tenantA.tenantId,
        },
        async () => {
          const response = await placeBid(app, fixture.tenantA, {
            auctionId: fixture.tenantB.auctionId,
            idempotencyKey: 'place-bid-cross-tenant',
            lotId: fixture.tenantB.lotId,
            requestId: 'place-bid-cross-tenant',
          });

          assert.equal(response.status, 'rejected');
          assert.equal(response.reason, 'BIDDER_NOT_REGISTERED');
        },
      );
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-cross-tenant-read-state',
        tenantId: fixture.tenantB.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantB);

        assert.equal(state.bid_count, 0);
        assert.equal(state.bid_attempt_count, 0);
        assert.equal(state.idempotency_count, 0);
        assert.equal(state.audit_count, 0);
        assert.equal(state.current_bid_amount, null);
        assert.equal(state.lot_bid_count, 0);
      },
    );
  });
});

test('rolling back a place_bid transaction leaves no accepted bid, lot, audit, or count state', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await app.query('begin');

      try {
        await setLocalTenantContext(app, {
          actorType: 'bidder',
          actorUserId: fixture.tenantA.bidderUserId,
          requestId: 'place-bid-rollback',
          tenantId: fixture.tenantA.tenantId,
        });

        const response = await placeBid(app, fixture.tenantA, {
          idempotencyKey: 'place-bid-rollback',
          requestId: 'place-bid-rollback',
        });

        assert.equal(response.status, 'accepted');
        await app.query('rollback');
      } catch (error) {
        await app.query('rollback').catch(() => {});
        throw error;
      }
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'place-bid-rollback-read-state',
        tenantId: fixture.tenantA.tenantId,
      },
      async () => {
        const state = await readBidState(migrator, fixture.tenantA);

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
      },
    );

    // An unknown result may have rolled back. Retrying its original key must
    // create exactly one committed bid, and another retry must only replay it.
    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const context = {
        actorType: 'bidder', actorUserId: fixture.tenantA.bidderUserId,
        requestId: 'place-bid-rollback', tenantId: fixture.tenantA.tenantId,
      };
      const request = { idempotencyKey: 'place-bid-rollback', requestId: 'place-bid-rollback' };
      const retried = await withTransaction(app, context, () => placeBid(app, fixture.tenantA, request));
      const replay = await withTransaction(app, context, () => placeBid(app, fixture.tenantA, request));
      assert.equal(retried.status, 'accepted');
      assert.equal(replay.status, 'duplicate');
      assert.equal(replay.originalStatus, 'accepted');
    });
    await withTransaction(migrator, {
      actorType: 'system', requestId: 'place-bid-rollback-retry-read', tenantId: fixture.tenantA.tenantId,
    }, async () => {
      const state = await readBidState(migrator, fixture.tenantA);
      assert.equal(state.bid_count, 1);
      assert.equal(state.idempotency_count, 1);
      assert.equal(state.lot_bid_count, 1);
      assert.equal(state.audit_count, 2);
    });
  });
});

test('bid waiting on a proxy row past its deadline is rejected',
  { todo: 'T024: deadline must be checked after later decision locks' }, async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (locker) => {
      const fixture = (await createFixture(locker)).tenantA;
      await withClient(connectionStringFor('DATABASE_URL'), async (bidder) => {
        const context = { actorType: 'bidder', actorUserId: fixture.bidderUserId,
          tenantId: fixture.tenantId, requestId: 'proxy-deadline' };
        const opening = await withTransaction(bidder, context, () => placeBid(bidder, fixture, {
          amount: '275.00', idempotencyKey: 'proxy-deadline-opening',
          requestMetadata: { bidMode: 'proxy' },
        }));
        assert.equal(opening.status, 'accepted');
        await withTransaction(locker, { actorType: 'system', tenantId: fixture.tenantId,
          requestId: 'proxy-deadline-setup' }, async () => {
          await locker.query('update auctions set soft_close_enabled = false, trailing_close_enabled = false where id = $1', [fixture.auctionId]);
          await locker.query("update lots set scheduled_close_at = clock_timestamp() + interval '3 seconds', effective_close_at = clock_timestamp() + interval '3 seconds' where id = $1", [fixture.lotId]);
        });
        const before = await withTransaction(locker, { actorType: 'system', tenantId: fixture.tenantId,
          requestId: 'proxy-deadline-before' }, async () => ({
          state: await readBidState(locker, fixture),
          proxy: await readProxyBidMaximum(locker, fixture.tenantId, fixture.lotId, fixture.registrationId),
        }));
        await locker.query('begin');
        let pending;
        try {
          await setLocalTenantContext(locker, { actorType: 'system', tenantId: fixture.tenantId, requestId: 'proxy-deadline-lock' });
          await locker.query('select id from proxy_bid_maximums where tenant_id = $1 and lot_id = $2 and auction_registration_id = $3 for update',
            [fixture.tenantId, fixture.lotId, fixture.registrationId]);
          const pid = (await bidder.query('select pg_backend_pid() as pid')).rows[0].pid;
          pending = withTransaction(bidder, context, async () => {
            await bidder.query("set local statement_timeout = '8s'");
            return placeBid(bidder, fixture, { amount: '300.00', idempotencyKey: 'proxy-deadline-wait', requestMetadata: { bidMode: 'proxy' } });
          });
          pending.catch(() => {});
          let blocked = false;
          for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
            blocked = (await locker.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])).rows[0].blocked;
            if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.equal(blocked, true, 'bid must wait for the proxy row');
          assert.equal((await locker.query('select clock_timestamp() < effective_close_at as before_deadline from lots where id = $1', [fixture.lotId])).rows[0].before_deadline, true);
          await locker.query("select pg_sleep(greatest(0, extract(epoch from (effective_close_at - clock_timestamp())) + 0.1)) from lots where id = $1", [fixture.lotId]);
          await locker.query('commit');
          const result = await pending;
          assert.equal(result.status, 'rejected');
          assert.equal(result.reason, 'LOT_CLOSED');
          const after = await withTransaction(locker, { actorType: 'system', tenantId: fixture.tenantId,
            requestId: 'proxy-deadline-after' }, async () => ({
            state: await readBidState(locker, fixture),
            proxy: await readProxyBidMaximum(locker, fixture.tenantId, fixture.lotId, fixture.registrationId),
          }));
          for (const field of ['bid_count', 'audit_count', 'current_bid_amount', 'lot_bid_count',
            'current_leading_auction_registration_id', 'current_leading_lot_count', 'total_winning_lot_count',
            'soft_close_extension_count', 'close_extended_audit_count']) {
            assert.deepEqual(after.state[field], before.state[field], `${field} must not change`);
          }
          assert.deepEqual(after.proxy, before.proxy, 'late bid must not change the proxy maximum');
        } finally {
          await locker.query('rollback').catch(() => {});
          if (pending) await pending.catch(() => {});
        }
      });
    });
  });
