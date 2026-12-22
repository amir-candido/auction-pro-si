import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { createFixture } from './support.ts';
import { createApp } from '../src/app.ts';
import { localImageStorage } from '../src/image-storage.ts';

test('staff can upload, order and remove draft lot photos over HTTP', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lot-photos-'));
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const staffPool = new pg.Pool({ connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@') });
  const publicPool = new pg.Pool({ connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@') });
  const actor = randomUUID(), auction = randomUUID(), lot = randomUUID();
  let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', ['cognito', fixture.config.issuer, 'photo-staff', actor]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    await admin.query("INSERT INTO auction_app.auction (id, title, version) VALUES ($1, 'Synthetic auction', 1)", [auction]);
    await admin.query("INSERT INTO auction_app.lot (id, auction_id, number, title, opening_bid_cents, increment_cents) VALUES ($1, $2, 1, 'Synthetic lot', 100, 10)", [lot, auction]);
    server = createApp({ ...fixture.config, auctions: { ...fixture.config, staffPool, publicPool, imageStorage: localImageStorage(directory) } }).listen(0);
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}/staff/auctions/${auction}/lots/${lot}/photos`;
    const headers = { authorization: `Bearer ${await fixture.token('photo-staff')}`, 'content-type': 'application/json' };
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=';
    const upload = (version: number) => fetch(base, { method: 'POST', headers, body: JSON.stringify({ version, image }) });
    const first = await upload(1); assert.equal(first.status, 201);
    const firstId = (await first.json() as { id: string }).id;
    const second = await upload(2); assert.equal(second.status, 201);
    const secondId = (await second.json() as { id: string }).id;
    const list = async () => (await (await fetch(base, { headers })).json()) as Array<{ id: string }>;
    assert.deepEqual((await list()).map((item) => item.id), [firstId, secondId]);
    assert.equal((await fetch(`${base}/${secondId}`, { method: 'PATCH', headers, body: JSON.stringify({ version: 3, direction: -1 }) })).status, 200);
    assert.deepEqual((await list()).map((item) => item.id), [secondId, firstId]);
    assert.equal((await fetch(`${base}/${secondId}`, { headers })).status, 200);
    assert.equal((await fetch(`${base}/${secondId}`, { method: 'DELETE', headers, body: JSON.stringify({ version: 4 }) })).status, 200);
    assert.deepEqual((await list()).map((item) => item.id), [firstId]);
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/staff/auctions/${auction}`, { method: 'DELETE', headers, body: JSON.stringify({ version: 0 }) })).status, 409);
    assert.equal((await readdir(directory)).length, 1);
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/staff/auctions/${auction}`, { method: 'DELETE', headers, body: JSON.stringify({ version: 1 }) })).status, 200);
    assert.deepEqual(await readdir(directory), []);
    assert.equal((await admin.query('SELECT count(*)::int AS count FROM auction_app.lot_audit WHERE lot_id = $1', [lot])).rows[0].count, 0);
    assert.equal((await fetch(base)).status, 401);
    await admin.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [actor]);
    assert.equal((await fetch(base, { headers })).status, 403);
  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    await Promise.all([admin.end(), staffPool.end(), publicPool.end()]);
    await fixture.close();
    await rm(directory, { recursive: true, force: true });
  }
});
