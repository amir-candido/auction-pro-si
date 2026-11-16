import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';

export type WebSocketActorType = 'bidder' | 'staff_user';

export interface WebSocketConnection {
  actorType: WebSocketActorType;
  actorUserId: string;
  auctionId: string;
  connectionId: string;
  expiresAt: number;
  tenantId: string;
}

export interface WebSocketChannel {
  auctionId: string;
  lotId?: string;
  type: 'auction' | 'lot';
}

export class WebSocketRegistryError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const bidderConnectionLimit = 2;
const staffConnectionLimit = 5;
const auctionSubscriptionLimit = 10;
const lotSubscriptionLimit = 20;
const tenantConnectionLimit = 500;
const channelConnectionLimit = 500;

export class WebSocketRegistry {
  private readonly client: DynamoDBDocumentClient;
  private readonly now: () => number;
  private readonly tableName: string;
  constructor(
    client: DynamoDBDocumentClient,
    tableName: string,
    now = () => Math.floor(Date.now() / 1000),
  ) {
    this.client = client;
    this.tableName = tableName;
    this.now = now;
  }

  async putConnection(connection: WebSocketConnection): Promise<void> {
    if (connection.expiresAt <= this.now())
      throw new WebSocketRegistryError('websocket_ticket_expired');
    const actorLimit =
      connection.actorType === 'bidder' ? bidderConnectionLimit : staffConnectionLimit;
    const connections = await this.connectionsForTenant(connection.tenantId);
    if (connections.length >= tenantConnectionLimit)
      throw new WebSocketRegistryError('websocket_tenant_connection_limit');
    if (
      connections.filter((item) => item.actorUserId === connection.actorUserId).length >= actorLimit
    ) {
      throw new WebSocketRegistryError('websocket_actor_connection_limit');
    }
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `CONNECTION#${connection.connectionId}`,
          SK: 'META',
          GSI1PK: `TENANT#${connection.tenantId}`,
          GSI1SK: `CONNECTION#${connection.connectionId}`,
          ...connection,
        },
      }),
    );
  }

  async getConnection(connectionId: string): Promise<WebSocketConnection> {
    const result = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `CONNECTION#${connectionId}`, SK: 'META' },
        ConsistentRead: true,
      }),
    );
    const item = result.Item as WebSocketConnection | undefined;
    if (!item || item.expiresAt <= this.now())
      throw new WebSocketRegistryError('websocket_connection_not_found');
    return item;
  }

  async subscribe(connectionId: string, channel: WebSocketChannel): Promise<void> {
    const connection = await this.getConnection(connectionId);
    const subscriptions = await this.subscriptionsForConnection(connectionId);
    const pk = channelKey(connection.tenantId, channel);
    if (subscriptions.some((item) => item.PK === pk && item.SK === `CONNECTION#${connectionId}`))
      return;
    const sameType = subscriptions.filter((item) => item.type === channel.type);
    const limit = channel.type === 'lot' ? lotSubscriptionLimit : auctionSubscriptionLimit;
    if (sameType.length >= limit) throw new WebSocketRegistryError('websocket_subscription_limit');
    const channelSubscribers = await this.channelSubscriptions(pk);
    if (channelSubscribers.length >= channelConnectionLimit)
      throw new WebSocketRegistryError('websocket_channel_connection_limit');
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: pk,
          SK: `CONNECTION#${connectionId}`,
          GSI1PK: `CONNECTION#${connectionId}`,
          GSI1SK: `CHANNEL#${channel.type}#${channel.auctionId}${channel.lotId ? `#${channel.lotId}` : ''}`,
          connectionId,
          expiresAt: connection.expiresAt,
          ...channel,
        },
      }),
    );
  }

  async unsubscribe(connectionId: string, channel: WebSocketChannel): Promise<void> {
    const connection = await this.getConnection(connectionId);
    await this.client.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: { PK: channelKey(connection.tenantId, channel), SK: `CONNECTION#${connectionId}` },
      }),
    );
  }

  async deleteConnection(connectionId: string): Promise<void> {
    const subscriptions = await this.subscriptionsForConnection(connectionId);
    await Promise.all(
      subscriptions.map((item) =>
        this.client.send(
          new DeleteCommand({ TableName: this.tableName, Key: { PK: item.PK, SK: item.SK } }),
        ),
      ),
    );
    await this.client.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: { PK: `CONNECTION#${connectionId}`, SK: 'META' },
      }),
    );
  }

  async subscribersForBroadcast(
    tenantId: string,
    auctionId: string,
    lotId?: string | null,
  ): Promise<Array<{ connectionId: string }>> {
    const channels: WebSocketChannel[] = [{ auctionId, type: 'auction' }];
    if (lotId) channels.push({ auctionId, lotId, type: 'lot' });

    const subscriptions = await Promise.all(
      channels.map((channel) => this.channelSubscriptions(channelKey(tenantId, channel))),
    );
    const connectionIds = new Set<string>();
    for (const item of subscriptions.flat()) {
      if (typeof item.connectionId === 'string') connectionIds.add(item.connectionId);
    }
    return [...connectionIds].sort().map((connectionId) => ({ connectionId }));
  }

  private async connectionsForTenant(tenantId: string): Promise<WebSocketConnection[]> {
    return (
      (await this.queryAll('gsi1', `TENANT#${tenantId}`)) as unknown as WebSocketConnection[]
    ).filter((item) => item.expiresAt > this.now());
  }

  private async subscriptionsForConnection(
    connectionId: string,
  ): Promise<Array<WebSocketChannel & { PK: string; SK: string }>> {
    return (
      (await this.queryAll('gsi1', `CONNECTION#${connectionId}`)) as unknown as Array<
        WebSocketChannel & { PK: string; SK: string; expiresAt: number }
      >
    ).filter((item) => item.expiresAt > this.now());
  }
  private async channelSubscriptions(pk: string): Promise<Record<string, unknown>[]> {
    return (await this.queryAll(undefined, pk)).filter(
      (item) => Number(item.expiresAt || 0) > this.now(),
    );
  }
  private async queryAll(
    indexName: string | undefined,
    pk: string,
  ): Promise<Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const result = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          ...(indexName ? { IndexName: indexName } : {}),
          KeyConditionExpression: indexName ? 'GSI1PK = :pk' : 'PK = :pk',
          ExpressionAttributeValues: { ':pk': pk },
          ExclusiveStartKey: exclusiveStartKey,
        }),
      );
      items.push(...((result.Items || []) as Record<string, unknown>[]));
      exclusiveStartKey = result.LastEvaluatedKey;
    } while (exclusiveStartKey);
    return items;
  }
}
function channelKey(tenantId: string, channel: WebSocketChannel): string {
  return `CHANNEL#${tenantId}#${channel.type}#${channel.auctionId}${channel.lotId ? `#${channel.lotId}` : ''}`;
}
