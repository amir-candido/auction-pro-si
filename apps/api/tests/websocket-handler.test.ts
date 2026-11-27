import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebSocketHandler } from '../src/websocket-handler.ts';
import { WebSocketRegistryError } from '../src/websocket-registry.ts';

const connection = {
  actorType: 'bidder' as const,
  actorUserId: 'user-1',
  auctionId: 'auction-1',
  connectionId: 'connection-1',
  expiresAt: 9_999_999_999,
  tenantId: 'tenant-1',
};

test('$connect persists only Lambda authorizer context, not a client ticket', async () => {
  let stored: Record<string, unknown> | undefined;
  const handler = createWebSocketHandler({
    registry: {
      putConnection: async (value: Record<string, unknown>) => {
        stored = value;
      },
    } as never,
  });

  const response = await handler({
    requestContext: {
      authorizer: {
        actor_type: 'bidder',
        actor_user_id: 'user-1',
        auction_id: 'auction-1',
        tenant_id: 'tenant-1',
      },
      connectionId: 'connection-1',
      routeKey: '$connect',
    },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(
    stored && {
      actorType: stored.actorType,
      actorUserId: stored.actorUserId,
      auctionId: stored.auctionId,
      tenantId: stored.tenantId,
    },
    {
      actorType: 'bidder',
      actorUserId: 'user-1',
      auctionId: 'auction-1',
      tenantId: 'tenant-1',
    },
  );
});

test('subscription rejects a client-supplied tenant and never calls authorization', async () => {
  let authorized = false;
  const handler = createWebSocketHandler({
    authorizeSubscription: async () => {
      authorized = true;
      return true;
    },
    registry: registryWithConnection(),
  });

  const response = await handler(
    event('subscribe', { auction_id: 'auction-1', channel: 'auction', tenant_id: 'tenant-2' }),
  );

  assert.equal(response.statusCode, 403);
  assert.equal(authorized, false);
});

test('subscription denies an inactive registration or membership result', async () => {
  const handler = createWebSocketHandler({
    authorizeSubscription: async () => false,
    registry: registryWithConnection(),
  });

  const response = await handler(
    event('subscribe', { auction_id: 'auction-1', channel: 'auction' }),
  );

  assert.equal(response.statusCode, 403);
  assert.match(response.body || '', /websocket_subscription_forbidden/);
});

test('each subscription rechecks access and denies a later request after revocation', async () => {
  let active = true;
  let subscriptions = 0;
  const handler = createWebSocketHandler({
    authorizeSubscription: async () => active,
    registry: {
      getConnection: async () => connection,
      subscribe: async () => {
        subscriptions += 1;
      },
    } as never,
  });
  const request = event('subscribe', { auction_id: 'auction-1', channel: 'auction' });

  assert.equal((await handler(request)).statusCode, 200);
  active = false;
  assert.equal((await handler(request)).statusCode, 403);
  assert.equal(subscriptions, 1);
});

test('tenant switch requires reconnect because an existing connection cannot change auction context', async () => {
  const handler = createWebSocketHandler({
    authorizeSubscription: async () => true,
    registry: registryWithConnection(),
  });

  const response = await handler(
    event('subscribe', { auction_id: 'auction-2', channel: 'auction' }),
  );

  assert.equal(response.statusCode, 403);
});

test('a disconnect race denies a subsequent subscribe safely', async () => {
  const handler = createWebSocketHandler({
    registry: {
      deleteConnection: async () => undefined,
      getConnection: async () => {
        throw new WebSocketRegistryError('websocket_connection_not_found');
      },
    } as never,
  });

  const response = await handler(
    event('subscribe', { auction_id: 'auction-1', channel: 'auction' }),
  );

  assert.equal(response.statusCode, 403);
  assert.match(response.body || '', /websocket_connection_not_found/);
});

function event(routeKey: string, body: Record<string, unknown>) {
  return {
    body: JSON.stringify(body),
    requestContext: { connectionId: 'connection-1', routeKey },
  };
}

function registryWithConnection() {
  return {
    getConnection: async () => connection,
    subscribe: async () => undefined,
  } as never;
}
