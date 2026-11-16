import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSocketRegistry, WebSocketRegistryError } from '../src/websocket-registry.ts';

class MemoryClient {
  readonly items = new Map<string, Record<string, unknown>>();
  async send(command: { input: Record<string, unknown>; constructor: { name: string } }) {
    const input = command.input;
    if (command.constructor.name === 'PutCommand') {
      const item = input.Item as Record<string, unknown>;
      this.items.set(`${item.PK}|${item.SK}`, item);
      return {};
    }
    if (command.constructor.name === 'GetCommand') {
      const key = input.Key as Record<string, string>;
      return { Item: this.items.get(`${key.PK}|${key.SK}`) };
    }
    if (command.constructor.name === 'DeleteCommand') {
      const key = input.Key as Record<string, string>;
      this.items.delete(`${key.PK}|${key.SK}`);
      return {};
    }
    const values = input.ExpressionAttributeValues as Record<string, string>;
    return {
      Items: [...this.items.values()].filter((item) =>
        input.IndexName ? item.GSI1PK === values[':pk'] : item.PK === values[':pk'],
      ),
    };
  }
}

test('registry stores an active connection and removes its subscriptions on disconnect', async () => {
  const client = new MemoryClient();
  const registry = new WebSocketRegistry(client as never, 'registry', () => 1_000);
  await registry.putConnection({
    actorType: 'bidder',
    actorUserId: 'user-1',
    auctionId: 'auction-1',
    connectionId: 'c-1',
    expiresAt: 1_100,
    tenantId: 'tenant-1',
  });
  await registry.subscribe('c-1', { auctionId: 'auction-1', lotId: 'lot-1', type: 'lot' });
  assert.equal((await registry.getConnection('c-1')).tenantId, 'tenant-1');
  await registry.deleteConnection('c-1');
  await assert.rejects(
    () => registry.getConnection('c-1'),
    (error: unknown) =>
      error instanceof WebSocketRegistryError && error.code === 'websocket_connection_not_found',
  );
  assert.equal(client.items.size, 0);
});

test('subscription is idempotent and unsubscribe removes only the requested channel', async () => {
  const client = new MemoryClient();
  const registry = new WebSocketRegistry(client as never, 'registry', () => 1_000);
  await registry.putConnection({
    actorType: 'staff_user',
    actorUserId: 'staff-1',
    auctionId: 'auction-1',
    connectionId: 'c-1',
    expiresAt: 1_100,
    tenantId: 'tenant-1',
  });
  const channel = { auctionId: 'auction-1', lotId: 'lot-1', type: 'lot' as const };
  await registry.subscribe('c-1', channel);
  await registry.subscribe('c-1', channel);
  assert.equal(client.items.size, 2);
  await registry.unsubscribe('c-1', channel);
  assert.equal(client.items.size, 1);
});

test('registry rejects expired tickets and bidder connection cap', async () => {
  const client = new MemoryClient();
  const registry = new WebSocketRegistry(client as never, 'registry', () => 1_000);
  await assert.rejects(() =>
    registry.putConnection({
      actorType: 'bidder',
      actorUserId: 'user-1',
      auctionId: 'auction-1',
      connectionId: 'expired',
      expiresAt: 1_000,
      tenantId: 'tenant-1',
    }),
  );
  await registry.putConnection({
    actorType: 'bidder',
    actorUserId: 'user-1',
    auctionId: 'auction-1',
    connectionId: 'c-1',
    expiresAt: 1_100,
    tenantId: 'tenant-1',
  });
  await registry.putConnection({
    actorType: 'bidder',
    actorUserId: 'user-1',
    auctionId: 'auction-1',
    connectionId: 'c-2',
    expiresAt: 1_100,
    tenantId: 'tenant-1',
  });
  await assert.rejects(
    () =>
      registry.putConnection({
        actorType: 'bidder',
        actorUserId: 'user-1',
        auctionId: 'auction-1',
        connectionId: 'c-3',
        expiresAt: 1_100,
        tenantId: 'tenant-1',
      }),
    (error: unknown) =>
      error instanceof WebSocketRegistryError && error.code === 'websocket_actor_connection_limit',
  );
});

test('registry enforces staff, tenant, and subscription caps while preserving idempotent subscriptions', async () => {
  const client = new MemoryClient();
  const registry = new WebSocketRegistry(client as never, 'registry', () => 1_000);
  for (let index = 0; index < 5; index += 1) {
    await registry.putConnection({
      actorType: 'staff_user',
      actorUserId: 'staff-1',
      auctionId: 'auction-1',
      connectionId: `staff-${index}`,
      expiresAt: 1_100,
      tenantId: 'tenant-staff',
    });
  }
  await assert.rejects(
    () =>
      registry.putConnection({
        actorType: 'staff_user',
        actorUserId: 'staff-1',
        auctionId: 'auction-1',
        connectionId: 'staff-overflow',
        expiresAt: 1_100,
        tenantId: 'tenant-staff',
      }),
    (error: unknown) =>
      error instanceof WebSocketRegistryError && error.code === 'websocket_actor_connection_limit',
  );

  const tenantClient = new MemoryClient();
  for (let index = 0; index < 500; index += 1) {
    tenantClient.items.set(`CONNECTION#tenant-${index}|META`, {
      PK: `CONNECTION#tenant-${index}`,
      SK: 'META',
      GSI1PK: 'TENANT#tenant-full',
      GSI1SK: `CONNECTION#tenant-${index}`,
      actorUserId: `user-${index}`,
      expiresAt: 1_100,
    });
  }
  const tenantRegistry = new WebSocketRegistry(tenantClient as never, 'registry', () => 1_000);
  await assert.rejects(
    () =>
      tenantRegistry.putConnection({
        actorType: 'staff_user',
        actorUserId: 'new-user',
        auctionId: 'auction-1',
        connectionId: 'tenant-overflow',
        expiresAt: 1_100,
        tenantId: 'tenant-full',
      }),
    (error: unknown) =>
      error instanceof WebSocketRegistryError && error.code === 'websocket_tenant_connection_limit',
  );

  const subscriptionClient = new MemoryClient();
  const subscriptionRegistry = new WebSocketRegistry(
    subscriptionClient as never,
    'registry',
    () => 1_000,
  );
  await subscriptionRegistry.putConnection({
    actorType: 'bidder',
    actorUserId: 'user-1',
    auctionId: 'auction-1',
    connectionId: 'c-1',
    expiresAt: 1_100,
    tenantId: 'tenant-1',
  });
  for (let index = 0; index < 20; index += 1) {
    await subscriptionRegistry.subscribe('c-1', {
      auctionId: 'auction-1',
      lotId: `lot-${index}`,
      type: 'lot',
    });
  }
  await subscriptionRegistry.subscribe('c-1', {
    auctionId: 'auction-1',
    lotId: 'lot-0',
    type: 'lot',
  });
  await assert.rejects(
    () =>
      subscriptionRegistry.subscribe('c-1', {
        auctionId: 'auction-1',
        lotId: 'lot-overflow',
        type: 'lot',
      }),
    (error: unknown) =>
      error instanceof WebSocketRegistryError && error.code === 'websocket_subscription_limit',
  );
});

test('registry rejects the 501st subscriber for a channel and de-duplicates auction and lot recipients', async () => {
  const client = new MemoryClient();
  const registry = new WebSocketRegistry(client as never, 'registry', () => 1_000);
  await registry.putConnection({
    actorType: 'bidder',
    actorUserId: 'user-1',
    auctionId: 'auction-1',
    connectionId: 'current',
    expiresAt: 1_100,
    tenantId: 'tenant-1',
  });
  for (let index = 0; index < 500; index += 1) {
    client.items.set(`CHANNEL#tenant-1#lot#auction-1#lot-1|CONNECTION#existing-${index}`, {
      PK: 'CHANNEL#tenant-1#lot#auction-1#lot-1',
      SK: `CONNECTION#existing-${index}`,
      connectionId: `existing-${index}`,
      expiresAt: 1_100,
    });
  }
  await assert.rejects(
    () => registry.subscribe('current', { auctionId: 'auction-1', lotId: 'lot-1', type: 'lot' }),
    (error: unknown) =>
      error instanceof WebSocketRegistryError &&
      error.code === 'websocket_channel_connection_limit',
  );

  await registry.subscribe('current', { auctionId: 'auction-1', type: 'auction' });
  const recipients = await registry.subscribersForBroadcast('tenant-1', 'auction-1', 'lot-1');
  assert.deepEqual(
    recipients,
    [
      { connectionId: 'current' },
      ...Array.from({ length: 500 }, (_, index) => ({ connectionId: `existing-${index}` })),
    ].sort((left, right) => left.connectionId.localeCompare(right.connectionId)),
  );
});
