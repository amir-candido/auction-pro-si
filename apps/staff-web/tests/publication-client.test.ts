import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicationClient } from '../src/publication/publication-client.ts';

test('saving sends the full typed details to the selected auction', async () => {
  let call: { path: string; init?: RequestInit } | undefined;
  const client = publicationClient(async (path, init) => {
    call = { path, init };
    return Response.json({ version: 4 });
  });
  const details = {
    version: 3,
    title: 'Synthetic',
    startsAt: null,
    timeZone: null,
    terms: null,
    buyerPremiumPercent: null,
    depositRequired: false,
    depositAmountCents: null,
  };
  assert.deepEqual(await client.saveAuction('auction-1', details), { version: 4 });
  assert.equal(call?.path, '/staff/auctions/auction-1');
  assert.equal(call?.init?.method, 'PUT');
  assert.deepEqual(JSON.parse(String(call?.init?.body)), details);
});

test('list, create and publish use the documented operations', async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const client = publicationClient(async (path, init) => {
    calls.push({ path, init });
    return Response.json(
      path.endsWith('/publish') ? { version: 2 } : init?.method === 'POST' ? { id: 'a' } : [],
    );
  });
  assert.deepEqual(await client.listAuctions(), []);
  assert.deepEqual(await client.createDraft(), { id: 'a' });
  assert.deepEqual(await client.publishAuction('a', 1), { version: 2 });
  assert.deepEqual(
    calls.map((x) => [x.path, x.init?.method ?? 'GET']),
    [
      ['/staff/auctions', 'GET'],
      ['/staff/auctions', 'POST'],
      ['/staff/auctions/a/publish', 'POST'],
    ],
  );
  assert.deepEqual(JSON.parse(String(calls[2].init?.body)), { version: 1 });
});

test('a conflict gives a recovery message without claiming a specific cause', async () => {
  const client = publicationClient(async () => new Response(null, { status: 409 }));
  await assert.rejects(client.listAuctions(), /changed or is unavailable/i);
});
