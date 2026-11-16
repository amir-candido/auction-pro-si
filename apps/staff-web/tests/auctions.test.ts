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
