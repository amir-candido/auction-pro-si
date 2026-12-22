import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { assertSyntheticInstance } from './support.ts';

test('a saved browser auction survives a harness restart', async () => {
  const database = `auction_browser_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({
    host: '127.0.0.1',
    port: 55432,
    user: 'postgres',
    database: 'auctionpro_test',
  });
  await admin.connect();
  await assertSyntheticInstance(admin);
  let child: ReturnType<typeof spawn> | undefined;
  async function start() {
    child = spawn(process.execPath, ['apps/api/tests/browser-harness.ts'], {
      env: {
        ...process.env,
        BROWSER_DATABASE: database,
        BROWSER_API_PORT: '33000',
        BROWSER_AUTH_PORT: '33101',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise<void>((resolve, reject) => {
      let errorOutput = '';
      child!.stderr!.on('data', (data) => {
        errorOutput += String(data);
      });
      child!.stdout!.on('data', (data) => {
        if (String(data).includes('harness ready')) resolve();
      });
      child!.once('exit', (code) => reject(new Error(`harness exited: ${code}: ${errorOutput}`)));
      child!.once('error', reject);
    });
    const response = await fetch('http://127.0.0.1:33101/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=authorization_code',
    });
    const token = (await response.json()) as { access_token: string };
    return { authorization: `Bearer ${token.access_token}`, 'content-type': 'application/json' };
  }
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const stopped = new Promise<void>((resolve) => child!.once('exit', () => resolve()));
    child.kill();
    await stopped;
    child = undefined;
  }
  try {
    let headers = await start();
    const response = await fetch('http://127.0.0.1:33000/staff/auctions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        version: 0,
        sellerId: null,
        title: 'Persistent synthetic auction',
        description: null,
        closesAt: null,
        collectionLocation: null,
        collectionInstructions: null,
        startsAt: null,
        timeZone: null,
        terms: null,
        buyerPremiumPercent: null,
        depositRequired: null,
        depositAmountCents: null,
        defaultOpeningBidCents: '1000',
        defaultBidIncrementCents: '100',
      }),
    });
    assert.equal(response.status, 201);
    const created = (await response.json()) as { id: string };
    await stop();
    headers = await start();
    const list = await fetch('http://127.0.0.1:33000/staff/auctions', { headers });
    assert.equal(list.status, 200);
    const auctions = (await list.json()) as Array<{ id: string; title: string }>;
    assert.equal(
      auctions.find((auction) => auction.id === created.id)?.title,
      'Persistent synthetic auction',
    );
  } finally {
    await stop();
    await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin.end();
  }
});
