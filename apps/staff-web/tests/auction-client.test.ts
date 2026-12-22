import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auctionClient } from '../src/auctions/auction-client.ts';

test('deleting a saved draft supplies its current version', async () => {
  let call: { path: string; init?: RequestInit } | undefined;
  const client = auctionClient(async (path, init) => {
    call = { path, init };
    return Response.json({ deleted: true });
  });
  await client.deleteDraft('draft-1', 3);
  assert.equal(call?.path, '/staff/auctions/draft-1');
  assert.equal(call?.init?.method, 'DELETE');
  assert.deepEqual(JSON.parse(String(call?.init?.body)), { version: 3 });
});

test('first save sends auction details in the creation request', async () => {
  let sent: RequestInit | undefined;
  const client = auctionClient(async (_path, init) => {
    sent = init;
    return Response.json({ id: 'new', version: 1 });
  });
  const details = {
    version: 0,
    sellerId: null,
    title: 'Synthetic first save',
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
  };
  assert.deepEqual(await client.createWithDetails(details), { id: 'new', version: 1 });
  assert.equal(sent?.method, 'POST');
  assert.deepEqual(JSON.parse(String(sent?.body)), details);
});

test('saving sends the full typed details to the selected auction', async () => {
  let call: { path: string; init?: RequestInit } | undefined;
  const client = auctionClient(async (path, init) => {
    call = { path, init };
    return Response.json({ version: 4 });
  });
  const details = {
    version: 3,
    sellerId: null,
    title: 'Synthetic',
    description: null,
    closesAt: null,
    collectionLocation: null,
    collectionInstructions: null,
    startsAt: null,
    timeZone: null,
    terms: null,
    buyerPremiumPercent: null,
    depositRequired: false,
    depositAmountCents: null,
    defaultOpeningBidCents: '1000',
    defaultBidIncrementCents: '100',
  };
  assert.deepEqual(await client.saveAuction('auction-1', details), { version: 4 });
  assert.equal(call?.path, '/staff/auctions/auction-1');
  assert.equal(call?.init?.method, 'PUT');
  assert.deepEqual(JSON.parse(String(call?.init?.body)), details);
});

test('list and publish use the documented operations', async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const client = auctionClient(async (path, init) => {
    calls.push({ path, init });
    return Response.json(
      path.endsWith('/publish') ? { version: 2 } : init?.method === 'POST' ? { id: 'a' } : [],
    );
  });
  assert.deepEqual(await client.listAuctions(), []);
  assert.deepEqual(await client.publishAuction('a', 1), { version: 2 });
  assert.deepEqual(
    calls.map((x) => [x.path, x.init?.method ?? 'GET']),
    [
      ['/staff/auctions', 'GET'],
      ['/staff/auctions/a/publish', 'POST'],
    ],
  );
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { version: 1 });
});

test('a conflict gives a recovery message without claiming a specific cause', async () => {
  const client = auctionClient(async () => new Response(null, { status: 409 }));
  await assert.rejects(client.listAuctions(), /changed or is unavailable/i);
});
