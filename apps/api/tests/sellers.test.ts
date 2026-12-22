import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createApp } from '../src/app.ts';
import { createFixture } from './support.ts';
import { checkAuctionDatabases } from '../src/db/runtime-checks.ts';
import { migrate } from '../src/db/migrate.ts';

test('active staff can create and list a seller', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const staffPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
  });
  const publicPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
  });
  let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;
  try {
    const actor = randomUUID();
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      fixture.config.issuer,
      'seller-staff',
      actor,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    server = createApp({
      ...fixture.config,
      auctions: { ...fixture.config, staffPool, publicPool },
    }).listen(0);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/staff/sellers`;
    const headers = {
      authorization: `Bearer ${await fixture.token('seller-staff')}`,
      'content-type': 'application/json',
    };
    const seller = {
      name: 'Synthetic seller',
      contactPerson: null,
      email: null,
      phone: null,
      mailingAddress: null,
      notes: null,
    };
    const created = await fetch(url, { method: 'POST', headers, body: JSON.stringify(seller) });
    assert.equal(created.status, 201);
    const { id } = (await created.json()) as { id: string };
    assert.deepEqual(await (await fetch(url, { headers })).json(), [{ id, ...seller }]);
    const updated = { ...seller, name: 'Updated seller', email: 'seller@example.test' };
    assert.equal(
      (await fetch(`${url}/${id}`, { method: 'PUT', headers, body: JSON.stringify(updated) }))
        .status,
      200,
    );
    assert.deepEqual(await (await fetch(url, { headers })).json(), [{ id, ...updated }]);
    assert.equal((await fetch(url)).status, 401);
    const inactiveHeaders = {
      ...headers,
      authorization: `Bearer ${await fixture.token('inactive')}`,
    };
    assert.equal((await fetch(url, { headers: inactiveHeaders })).status, 403);
    assert.equal(
      (await fetch(url, { method: 'POST', headers: inactiveHeaders, body: JSON.stringify(seller) }))
        .status,
      403,
    );
    assert.equal(
      (
        await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...seller, name: ' ' }),
        })
      ).status,
      400,
    );
    const auctionUrl = `http://127.0.0.1:${address.port}/staff/auctions`;
    const details = {
      version: 0,
      sellerId: null,
      title: 'Synthetic auction',
      description: null,
      closesAt: null,
      collectionLocation: null,
      collectionInstructions: null,
      startsAt: '2099-01-01T18:00:00Z',
      timeZone: 'America/Toronto',
      terms: 'Synthetic terms',
      buyerPremiumPercent: '10',
      depositRequired: false,
      depositAmountCents: null,
      defaultOpeningBidCents: '1000',
      defaultBidIncrementCents: '100',
    };
    const auction = (await (
      await fetch(auctionUrl, { method: 'POST', headers, body: JSON.stringify(details) })
    ).json()) as { id: string; version: number };
    assert.equal(
      (
        await fetch(`${auctionUrl}/${auction.id}/publish`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ version: auction.version }),
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(`${auctionUrl}/${auction.id}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...details, version: auction.version, sellerId: randomUUID() }),
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(`${auctionUrl}/${auction.id}`, {
          method: 'PUT',
          headers: inactiveHeaders,
          body: JSON.stringify({ ...details, version: auction.version, sellerId: id }),
        })
      ).status,
      403,
    );
    await admin.query(`CREATE FUNCTION auction_app.reject_publication_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$;
      CREATE TRIGGER reject_publication_audit BEFORE INSERT ON auction_app.publication_audit FOR EACH ROW EXECUTE FUNCTION auction_app.reject_publication_audit()`);
    assert.equal((await fetch(`${auctionUrl}/${auction.id}`, { method: 'PUT', headers, body: JSON.stringify({ ...details, version: auction.version, sellerId: id }) })).status, 503);
    assert.deepEqual((await admin.query('SELECT seller_id, version FROM auction_app.auction WHERE id = $1', [auction.id])).rows[0], { seller_id: null, version: auction.version });
    await admin.query('DROP TRIGGER reject_publication_audit ON auction_app.publication_audit');
    const assigned = await fetch(`${auctionUrl}/${auction.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ...details, version: auction.version, sellerId: id }),
    });
    assert.equal(assigned.status, 200);
    const saved = (await assigned.json()) as { version: number };
    const listed = (await (await fetch(auctionUrl, { headers })).json()) as Array<{
      id: string;
      sellerId: string | null;
    }>;
    assert.equal(listed.find((item) => item.id === auction.id)?.sellerId, id);
    assert.equal(
      (
        await fetch(`${auctionUrl}/${auction.id}/publish`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ version: saved.version }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${auctionUrl}/${auction.id}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...details, version: saved.version + 1, sellerId: null }),
        })
      ).status,
      409,
    );
    const publicAuction = (await (
      await fetch(`http://127.0.0.1:${address.port}/auctions/${auction.id}`)
    ).json()) as Record<string, unknown>;
    assert.equal(Object.hasOwn(publicAuction, 'sellerId'), false);
    await assert.rejects(publicPool.query('SELECT seller_id FROM auction_app.auction'), { code: '42501' });
    const legacy = randomUUID();
    await admin.query(
      `INSERT INTO auction_app.auction (id, status, version, title, starts_at, time_zone, terms, buyer_premium_percent, deposit_required, published_at) VALUES ($1, 'published', 1, 'Legacy', '2099-01-01T18:00:00Z', 'America/Toronto', 'Terms', 10, false, now())`,
      [legacy],
    );
    assert.equal(
      (
        await fetch(`${auctionUrl}/${legacy}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...details, version: 1, title: 'Legacy edited', sellerId: null }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${auctionUrl}/${legacy}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...details, version: 2, sellerId: id }),
        })
      ).status,
      409,
    );
    assert.equal((await staffPool.query('SELECT id FROM auction_app.seller')).rowCount, 0);
    await assert.rejects(publicPool.query('SELECT * FROM auction_app.seller'), { code: '42501' });
    const audits = await admin.query(
      'SELECT action FROM auction_app.seller_audit WHERE seller_id = $1 ORDER BY occurred_at',
      [id],
    );
    assert.deepEqual(
      audits.rows.map((row) => row.action),
      ['created', 'edited'],
    );
    await admin.query(`CREATE FUNCTION auction_app.reject_seller_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$;
      CREATE TRIGGER reject_seller_audit BEFORE INSERT ON auction_app.seller_audit FOR EACH ROW EXECUTE FUNCTION auction_app.reject_seller_audit()`);
    assert.equal(
      (await fetch(`${url}/${id}`, { method: 'PUT', headers, body: JSON.stringify(seller) }))
        .status,
      503,
    );
    assert.deepEqual(await (await fetch(url, { headers })).json(), [{ id, ...updated }]);
    await assert.rejects(
      staffPool.query('UPDATE auction_app.seller_audit SET action = $1', ['changed']),
      { code: '42501' },
    );
    await checkAuctionDatabases(staffPool, publicPool);
    await admin.query('GRANT SELECT (seller_id) ON auction_app.auction TO public_read');
    await assert.rejects(checkAuctionDatabases(staffPool, publicPool), /unsafe/);
    await admin.query('REVOKE SELECT (seller_id) ON auction_app.auction FROM public_read');
    await admin.query('ALTER TABLE auction_app.seller NO FORCE ROW LEVEL SECURITY');
    await assert.rejects(checkAuctionDatabases(staffPool, publicPool), /unsafe/);
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await staffPool.end();
    await publicPool.end();
    await admin.end();
    await fixture.close();
  }
});

test('seller migrations preserve an existing published auction on upgrade', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const owner = await fixture.ownerConnection();
  const migrator = await fixture.migratorConnection();
  try {
    const previous = await readFile(
      new URL('../migrations/013_shared_publication_validation.sql', import.meta.url),
      'utf8',
    );
    const publish = previous.match(
      /CREATE OR REPLACE FUNCTION auction_app\.publish_draft\([\s\S]*?END \$\$;/,
    )?.[0];
    assert.ok(publish);
    await owner.query(`DROP FUNCTION auction_app.save_draft(uuid, integer, jsonb);
      ALTER FUNCTION auction_app.save_auction_details(uuid, integer, jsonb) RENAME TO save_draft;
      GRANT EXECUTE ON FUNCTION auction_app.save_draft(uuid, integer, jsonb) TO staff_runtime;
      ALTER TABLE auction_app.publication_audit DROP COLUMN previous_seller_id, DROP COLUMN seller_id;
      ALTER TABLE auction_app.auction DROP COLUMN seller_id;
      DROP FUNCTION auction_app.create_seller(jsonb);
      DROP FUNCTION auction_app.edit_seller(uuid, jsonb);
      DROP TABLE auction_app.seller_audit;
      DROP TABLE auction_app.seller;
      DELETE FROM auction_migrations.history WHERE name IN ('019_sellers.sql', '020_auction_seller.sql')`);
    await owner.query(publish);
    const id = randomUUID();
    await admin.query(
      "INSERT INTO auction_app.auction (id, status, version, title, published_at) VALUES ($1, 'published', 2, 'Existing published auction', now())",
      [id],
    );
    await migrate(migrator);
    await migrate(migrator);
    const result = await admin.query(
      'SELECT status, version, title, seller_id FROM auction_app.auction WHERE id = $1',
      [id],
    );
    assert.deepEqual(result.rows, [
      { status: 'published', version: 2, title: 'Existing published auction', seller_id: null },
    ]);
    const staffPool = new pg.Pool({
      connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
    });
    const publicPool = new pg.Pool({
      connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
    });
    try {
      await checkAuctionDatabases(staffPool, publicPool);
    } finally {
      await staffPool.end();
      await publicPool.end();
    }
  } finally {
    await owner.end();
    await migrator.end();
    await admin.end();
    await fixture.close();
  }
});
