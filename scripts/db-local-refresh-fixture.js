#!/usr/bin/env node

// Disposable local catalogue only. Reset by removing the dedicated database container.
const { Client } = require('pg');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');

const auctionTitle = 'Synthetic Refresh Auction';
const lotTitle = 'Synthetic Refresh Lot';
const descriptions = ['Synthetic lot: original snapshot.', 'Synthetic lot: updated snapshot.'];

async function main() {
  loadDotEnv();
  const action = process.argv[2];
  if (!['seed', 'update'].includes(action)) throw new Error('Use seed or update.');
  const connectionString = process.env.MIGRATOR_DATABASE_URL;
  const target = assertDevDatabaseTarget({ connectionString, requiredUser: 'auctionpro_migrator', variableName: 'MIGRATOR_DATABASE_URL' });
  if (target.hostname !== '127.0.0.1' || !target.port || target.port === '15432') {
    throw new Error('Use a dedicated local container on an explicit loopback port other than 15432.');
  }
  if (process.env.AUCTIONPRO_LOCAL_FIXTURE_CONFIRM !== 'DISPOSABLE_LOCAL_CLUSTER') {
    throw new Error('Set AUCTIONPRO_LOCAL_FIXTURE_CONFIRM=DISPOSABLE_LOCAL_CLUSTER.');
  }
  const client = new Client({ connectionString, application_name: 'auctionpro-local-refresh-fixture' });
  await client.connect();
  try {
    await client.query('begin');
    const tenant = await client.query("select id from tenants where slug = 'tenant-a'");
    if (tenant.rowCount !== 1) throw new Error('Seed tenant-a first.');
    const tenantId = tenant.rows[0].id;
    await client.query("select set_config('app.current_tenant_id', $1, true), set_config('app.current_actor_type', 'system', true), set_config('app.current_actor_user_id', '', true), set_config('app.current_request_id', 'local-refresh-fixture', true)", [tenantId]);
    if (action === 'seed') {
      const existing = await client.query('select id from auctions where tenant_id = $1 and title = $2', [tenantId, auctionTitle]);
      if (existing.rowCount) throw new Error('Fixture already exists; reset the disposable cluster instead.');
      const auction = await client.query(`insert into auctions (tenant_id, title, description, timezone, currency, bidding_opens_at, bidding_closes_at, status, published_at)
        values ($1, $2, 'A fictional catalogue for local refresh checks.', 'America/Edmonton', 'CAD', now() - interval '1 hour', now() + interval '7 days', 'published', now()) returning id`, [tenantId, auctionTitle]);
      await client.query(`insert into lots (tenant_id, auction_id, lot_number, title, description, category, opening_bid_amount, minimum_bid_increment, scheduled_close_at, effective_close_at, status)
        values ($1, $2, '001', $3, $4, 'Equipment', 100, 10, now() + interval '7 days', now() + interval '7 days', 'published')`, [tenantId, auction.rows[0].id, lotTitle, descriptions[0]]);
    } else {
      const result = await client.query(`update lots set description = $1 where tenant_id = $2 and title = $3 and description = $4 and auction_id in (select id from auctions where tenant_id = $2 and title = $5)`, [descriptions[1], tenantId, lotTitle, descriptions[0], auctionTitle]);
      if (result.rowCount !== 1) throw new Error('Expected exactly one unchanged fixture lot; reset the disposable cluster.');
    }
    await client.query('commit');
    console.log(action === 'seed' ? 'Created synthetic refresh auction and lot.' : 'Updated synthetic lot description.');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}
main().catch(error => { console.error(`Local refresh fixture failed: ${error.message}`); process.exitCode = 1; });
