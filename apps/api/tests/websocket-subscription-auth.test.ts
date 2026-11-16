import assert from 'node:assert/strict';
import test from 'node:test';
import { authorizeWebSocketSubscription } from '../src/websocket-subscription-auth.ts';

test('bidder subscription authorization uses the tenant, auction, and user indexed lookup', async () => {
  let query = '';
  const allowed = await authorizeWebSocketSubscription(
    {
      query: async (text: string, values?: unknown[]) => {
        query = text;
        assert.deepEqual(values, ['tenant', 'auction', 'user']);
        return { rows: [{ allowed: true }], rowCount: 1 } as never;
      },
    },
    { actorType: 'bidder', actorUserId: 'user', auctionId: 'auction', tenantId: 'tenant' },
  );
  assert.equal(allowed, true);
  assert.match(query, /registration_status = 'approved'/);
});

test('inactive bidder registration and staff membership deny subscriptions', async () => {
  const deniedClient = {
    query: async () => ({ rows: [{ allowed: false }], rowCount: 1 }) as never,
  };
  assert.equal(
    await authorizeWebSocketSubscription(deniedClient, {
      actorType: 'bidder',
      actorUserId: 'user',
      auctionId: 'auction',
      tenantId: 'tenant',
    }),
    false,
  );
  assert.equal(
    await authorizeWebSocketSubscription(deniedClient, {
      actorType: 'staff_user',
      actorUserId: 'staff',
      auctionId: 'auction',
      tenantId: 'tenant',
    }),
    false,
  );
});
