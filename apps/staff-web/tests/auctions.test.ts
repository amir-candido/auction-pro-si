import test from 'node:test';
import assert from 'node:assert/strict';
import { createStaffApiClient, StaffApiError } from '../src/api-client.ts';
import { auctionTime, loadAuction, loadAuctions } from '../src/auctions-contract.ts';

test('auction requests use the selected tenant and authenticated API client', async () => {
  const calls: { url: string; authorization: string }[] = [];
  const api = createStaffApiClient(
    'https://api.example.test',
    'staff-token',
    async (url, init) => {
      calls.push({
        url: String(url),
        authorization: (init?.headers as Record<string, string>).authorization,
      });
      return new Response(JSON.stringify({ auctions: [], auction: { auctionId: 'auction-1' } }), {
        status: 200,
      });
    },
    () => 'request-1',
  );
  await loadAuctions(api, 'tenant-a');
  await loadAuction(api, 'tenant-b', 'auction-1');
  assert.deepEqual(calls, [
    {
      url: 'https://api.example.test/staff/tenants/tenant-a/auctions',
      authorization: 'Bearer staff-token',
    },
    {
      url: 'https://api.example.test/staff/tenants/tenant-b/auctions/auction-1',
      authorization: 'Bearer staff-token',
    },
  ]);
});

test('auction access failures remain errors and dates use the auction time zone', async () => {
  const api = createStaffApiClient(
    'https://api.example.test',
    'staff-token',
    async () =>
      new Response(JSON.stringify({ error: 'forbidden', request_id: 'request-1' }), {
        status: 403,
      }),
    () => 'request-1',
  );
  await assert.rejects(
    loadAuction(api, 'tenant-b', 'auction-1'),
    (error: unknown) => error instanceof StaffApiError && error.status === 403,
  );
  assert.match(auctionTime('2026-05-24T18:00:00Z', 'America/Edmonton'), /12:00/);
  assert.equal(auctionTime('invalid', 'invalid'), 'invalid');
});

test('draft creation validates UTC instants and posts only the selected tenant payload', async () => {
  const { createDraftAuction, draftPayload, utcInstant } = await import('../src/auctions-contract.ts');
  const input = { title: '  Draft  ', description: '', currency: 'CAD', opens: '2027-03-14T02:30', closes: '2027-03-14T03:30' };
  let call: { url: string; body: unknown; method: string | undefined } | undefined;
  const api = createStaffApiClient('https://api.example.test', 'token', async (url, init) => {
    call = { url: String(url), body: JSON.parse(String(init?.body)), method: init?.method };
    return new Response(JSON.stringify({ auction: { auctionId: 'new' } }));
  });
  await createDraftAuction(api, 'tenant/a', input);
  assert.deepEqual(call, { url: 'https://api.example.test/staff/tenants/tenant%2Fa/auctions', method: 'POST', body: { title: 'Draft', description: null, currency: 'CAD', timezone: 'UTC', bidding_opens_at: '2027-03-14T02:30:00.000Z', bidding_closes_at: '2027-03-14T03:30:00.000Z' } });
  assert.throws(() => utcInstant('2027-02-30T12:00'));
  assert.throws(() => utcInstant('2027-01-01T12:00-07:00'));
  assert.throws(() => draftPayload({ ...input, closes: input.opens }));
  assert.throws(() => draftPayload({ ...input, currency: 'cad' }));
});

test('draft errors distinguish rejected requests from uncertain outcomes without retrying', async () => {
  const { createDraftAuction, draftCreateError } = await import('../src/auctions-contract.ts');
  assert.match(draftCreateError(new StaffApiError('forbidden', 403)), /role/);
  assert.match(draftCreateError(new StaffApiError('failure', 500)), /Check existing drafts/);
  let calls = 0;
  const api = createStaffApiClient('https://api.example.test', 'token', async () => { calls++; throw new TypeError('network'); });
  await assert.rejects(createDraftAuction(api, 'tenant', { title: 'Draft', description: '', currency: 'CAD', opens: '2027-01-01T12:00', closes: '2027-01-01T13:00' }), error => /Check existing drafts/.test(draftCreateError(error)));
  assert.equal(calls, 1);
});

test('cancelled auction reads cannot replace a later tenant or selection, including failures', async () => {
  const { startAuctionLoad } = await import('../src/auctions-contract.ts');
  const pending: { resolve: (response: Response) => void; reject: (error: Error) => void }[] = [];
  const api = createStaffApiClient('', 'token', () => new Promise<Response>((resolve, reject) => pending.push({ resolve, reject })), () => 'request');
  const observed: unknown[] = [];
  const cancel = startAuctionLoad(api, 'tenant-a', undefined, value => observed.push(value), error => observed.push(error));
  startAuctionLoad(api, 'tenant-b', 'auction-b', value => observed.push(value), error => observed.push(error));
  cancel();
  pending[1].resolve(new Response(JSON.stringify({ auction: { auctionId: 'auction-b' } })));
  await new Promise(resolve => setImmediate(resolve));
  pending[0].resolve(new Response(JSON.stringify({ auctions: [{ auctionId: 'auction-a' }] })));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(observed, [{ auctionId: 'auction-b' }]);
  const lateResults: unknown[] = [];
  const cancelFailure = startAuctionLoad(api, 'tenant-a', undefined, value => lateResults.push(value), error => lateResults.push(error));
  cancelFailure();
  pending[2].reject(new Error('late failure'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(lateResults.length, 0);
});

test('auction reads surface denied and unavailable failures without retaining a successful result', async () => {
  const { startAuctionLoad } = await import('../src/auctions-contract.ts');
  const { safeApiErrorMessage } = await import('../src/api-client.ts');
  for (const status of [403, 503]) {
    const api = createStaffApiClient('', 'token', async () => new Response(JSON.stringify({ error: 'failure' }), { status }), () => 'request');
    const message = await new Promise<string>((resolve, reject) => startAuctionLoad(api, 'tenant', undefined, () => reject(new Error('unexpected success')), error => resolve(safeApiErrorMessage(error))));
    assert.match(message, status === 403 ? /cannot access/ : /temporarily unavailable/);
  }
});
