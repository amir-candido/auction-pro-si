#!/usr/bin/env node

const util = require('node:util');
const { Client } = require('pg');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');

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

async function tenantId(client, slug) {
  const result = await client.query('select id::text from tenants where slug = $1', [slug]);

  if (result.rowCount !== 1) {
    throw new Error(`Missing dev tenant ${slug}; run npm run db:seed:dev-tenants.`);
  }

  return result.rows[0].id;
}

async function cleanupTenant(client, tenantId, slug) {
  await setTenantContext(client, tenantId, `manual-public-catalogue-fixture-cleanup-${slug}`);
  await client.query("delete from lots where tenant_id = $1 and title like 'Deployed Slice 4 %'", [
    tenantId,
  ]);
  await client.query(
    "delete from auctions where tenant_id = $1 and title like 'Deployed Slice 4 %'",
    [tenantId],
  );
}

async function insertAuction(client, tenantId, fixture) {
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
      fixture.description,
      fixture.opensAt,
      fixture.closesAt,
      fixture.status,
      fixture.status === 'published' ? '2026-07-01T12:00:00.000Z' : null,
    ],
  );

  return result.rows[0].id;
}

async function insertLot(client, tenantId, auctionId, fixture) {
  await setTenantContext(client, tenantId, fixture.requestId);

  const result = await client.query(
    `
    insert into lots (
      tenant_id,
      auction_id,
      lot_number,
      title,
      description,
      category,
      opening_bid_amount,
      minimum_bid_increment,
      current_bid_amount,
      scheduled_close_at,
      effective_close_at,
      status
    )
    values ($1, $2, $3, $4, $5, 'Equipment', 100.00, 10.00, $6, $7, $7, $8)
    returning id::text
    `,
    [
      tenantId,
      auctionId,
      fixture.lotNumber,
      fixture.title,
      fixture.description,
      fixture.currentBidAmount,
      fixture.closesAt,
      fixture.status,
    ],
  );

  return result.rows[0].id;
}

async function seedPublicCatalogueFixture() {
  loadDotEnv();

  const connectionString = process.env.MIGRATOR_DATABASE_URL;

  assertDevDatabaseTarget({
    connectionString,
    requiredUser: 'auctionpro_migrator',
    variableName: 'MIGRATOR_DATABASE_URL',
  });

  const client = new Client({
    application_name: 'auctionpro-slice4-public-catalogue-fixture',
    connectionString,
  });
  await client.connect();

  try {
    await client.query('begin');

    const tenantAId = await tenantId(client, 'tenant-a');
    const tenantBId = await tenantId(client, 'tenant-b');

    await cleanupTenant(client, tenantAId, 'a');
    await cleanupTenant(client, tenantBId, 'b');

    const publishedAuctionAId = await insertAuction(client, tenantAId, {
      closesAt: '2026-08-02T16:00:00.000Z',
      description: 'Deployed Slice 4 public catalogue verification auction.',
      opensAt: '2026-08-01T16:00:00.000Z',
      requestId: 'manual-public-catalogue-fixture-seed-auction-a',
      status: 'published',
      title: 'Deployed Slice 4 Published Auction A',
    });
    const draftAuctionAId = await insertAuction(client, tenantAId, {
      closesAt: '2026-08-04T16:00:00.000Z',
      description: 'Deployed Slice 4 hidden draft auction.',
      opensAt: '2026-08-03T16:00:00.000Z',
      requestId: 'manual-public-catalogue-fixture-seed-draft-auction-a',
      status: 'draft',
      title: 'Deployed Slice 4 Draft Auction A',
    });
    const publishedLotAId = await insertLot(client, tenantAId, publishedAuctionAId, {
      closesAt: '2026-08-02T16:00:00.000Z',
      currentBidAmount: '150.00',
      description: 'Deployed Slice 4 public catalogue verification lot.',
      lotNumber: '001',
      requestId: 'manual-public-catalogue-fixture-seed-lot-a',
      status: 'published',
      title: 'Deployed Slice 4 Published Lot A',
    });
    const draftLotAId = await insertLot(client, tenantAId, publishedAuctionAId, {
      closesAt: '2026-08-02T16:00:00.000Z',
      currentBidAmount: null,
      description: 'Deployed Slice 4 hidden draft lot.',
      lotNumber: '002',
      requestId: 'manual-public-catalogue-fixture-seed-draft-lot-a',
      status: 'draft',
      title: 'Deployed Slice 4 Draft Lot A',
    });
    const draftAuctionLotAId = await insertLot(client, tenantAId, draftAuctionAId, {
      closesAt: '2026-08-04T16:00:00.000Z',
      currentBidAmount: null,
      description: 'Deployed Slice 4 hidden lot under draft auction.',
      lotNumber: '001',
      requestId: 'manual-public-catalogue-fixture-seed-draft-auction-lot-a',
      status: 'published',
      title: 'Deployed Slice 4 Lot Under Draft Auction A',
    });

    const publishedAuctionBId = await insertAuction(client, tenantBId, {
      closesAt: '2026-08-02T16:00:00.000Z',
      description: 'Deployed Slice 4 cross-tenant verification auction.',
      opensAt: '2026-08-01T16:00:00.000Z',
      requestId: 'manual-public-catalogue-fixture-seed-auction-b',
      status: 'published',
      title: 'Deployed Slice 4 Published Auction B',
    });
    const publishedLotBId = await insertLot(client, tenantBId, publishedAuctionBId, {
      closesAt: '2026-08-02T16:00:00.000Z',
      currentBidAmount: '150.00',
      description: 'Deployed Slice 4 cross-tenant verification lot.',
      lotNumber: '001',
      requestId: 'manual-public-catalogue-fixture-seed-lot-b',
      status: 'published',
      title: 'Deployed Slice 4 Published Lot B',
    });

    await client.query('commit');

    console.log(`PublishedAuctionAId=${publishedAuctionAId}`);
    console.log(`DraftAuctionAId=${draftAuctionAId}`);
    console.log(`PublishedAuctionBId=${publishedAuctionBId}`);
    console.log(`PublishedLotAId=${publishedLotAId}`);
    console.log(`DraftLotAId=${draftLotAId}`);
    console.log(`DraftAuctionLotAId=${draftAuctionLotAId}`);
    console.log(`PublishedLotBId=${publishedLotBId}`);
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

seedPublicCatalogueFixture().catch((error) => {
  const details = error.stack || error.message || util.inspect(error);
  console.error(`Dev public catalogue fixture seed failed: ${details}`);
  process.exitCode = 1;
});
