import test from 'node:test';
import assert from 'node:assert/strict';
import { createStaffApiClient, StaffApiError } from '../src/api-client.ts';
import { publicationPath, publishAuction, publishLot } from '../src/publication-contract.ts';

test('publication sends the selected tenant and auction, current revision and selected lot', async () => {
  const requests: { url: string; body: unknown; authorization: string }[] = [];
  const api = createStaffApiClient('', 'staff-token', async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(String(init?.body)), authorization: (init?.headers as Record<string, string>).authorization });
    return new Response('{}');
  });
  assert.equal(publicationPath('tenant/a', 'auction/b'), '/staff/tenants/tenant%2Fa/auctions/auction%2Fb');
  await publishAuction(api, 'tenant/a', 'auction/b', 7);
  await publishLot(api, 'tenant/a', 'auction/b', 'lot/c');
  assert.deepEqual(requests, [
    { url: '/staff/tenants/tenant%2Fa/auctions/auction%2Fb/publish', body: { expectedRevision: 7 }, authorization: 'Bearer staff-token' },
    { url: '/staff/tenants/tenant%2Fa/auctions/auction%2Fb/lots/lot%2Fc/publish', body: {}, authorization: 'Bearer staff-token' },
  ]);
});

test('publication surfaces conflicts for the caller to reload state', async () => {
  const api = createStaffApiClient('', 'staff-token', async () => new Response(JSON.stringify({ error: 'staff_lifecycle_conflict' }), { status: 409 }));
  await assert.rejects(publishAuction(api, 'tenant', 'auction', 2), (error: unknown) => error instanceof StaffApiError && error.status === 409);
});
