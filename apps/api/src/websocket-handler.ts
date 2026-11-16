import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { WebSocketRegistry, WebSocketRegistryError } from './websocket-registry.ts';
import { apiDatabaseClient } from './db.ts';
import { configureDatabaseConnection } from './lambda.ts';
import { authorizeWebSocketSubscription } from './websocket-subscription-auth.ts';

interface WebSocketEvent {
  body?: string;
  headers?: Record<string, string | undefined>;
  requestContext?: {
    authorizer?: Record<string, string | undefined>;
    connectionId?: string;
    routeKey?: string;
  };
}
interface WebSocketResponse {
  body?: string;
  statusCode: number;
}
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

interface SubscriptionAuthorizer {
  (
    connection: {
      actorType: 'bidder' | 'staff_user';
      actorUserId: string;
      auctionId: string;
      tenantId: string;
    },
    channel: { auction_id: string; channel: 'auction' | 'lot'; lot_id?: string },
  ): Promise<boolean>;
}

export async function handler(event: WebSocketEvent): Promise<WebSocketResponse> {
  await configureDatabaseConnection();
  return createWebSocketHandler()(event);
}

export function createWebSocketHandler(
  dependencies: {
    authorizeSubscription?: SubscriptionAuthorizer;
    registry?: WebSocketRegistry;
  } = {},
) {
  const registry =
    dependencies.registry ||
    new WebSocketRegistry(documentClient, requiredEnv('WEBSOCKET_CONNECTION_TABLE_NAME'));
  return async (event: WebSocketEvent): Promise<WebSocketResponse> => {
    const connectionId = event.requestContext?.connectionId;
    const route = event.requestContext?.routeKey;
    if (!connectionId) return response(400, 'websocket_connection_missing');
    try {
      if (route === '$connect') {
        const claims = authorizerClaims(event.requestContext?.authorizer);
        await registry.putConnection({
          ...claims,
          connectionId,
          expiresAt: Math.floor(Date.now() / 1000) + 7200,
        });
        return response(200, undefined, selectedWebSocketProtocol(event.headers));
      }
      if (route === '$disconnect') {
        await registry.deleteConnection(connectionId);
        return response(200);
      }
      if (route !== 'subscribe' && route !== 'unsubscribe')
        return response(400, 'websocket_action_invalid');
      if (Buffer.byteLength(event.body || '', 'utf8') > 1024)
        return response(413, 'websocket_payload_too_large');
      const body = parseBody(event.body);
      const connection = await registry.getConnection(connectionId);
      if (body.auction_id !== connection.auctionId || body.tenant_id)
        return response(403, 'websocket_subscription_forbidden');
      if (route === 'subscribe') {
        const authorized = await (dependencies.authorizeSubscription?.(connection, body) ??
          authorizeCurrentSubscription(connection));
        if (!authorized) return response(403, 'websocket_subscription_forbidden');
        await registry.subscribe(connectionId, {
          auctionId: body.auction_id,
          lotId: body.lot_id,
          type: body.channel,
        });
        return response(200);
      }
      await registry.unsubscribe(connectionId, {
        auctionId: body.auction_id,
        lotId: body.lot_id,
        type: body.channel,
      });
      return response(200);
    } catch (error) {
      const code =
        error instanceof WebSocketRegistryError ? error.code : 'websocket_internal_error';
      if (code === 'websocket_authorizer_context_invalid') return response(401, code);
      if (code.endsWith('_limit')) return response(429, code);
      return response(code === 'websocket_internal_error' ? 500 : 403, code);
    }
  };
}
function authorizerClaims(context: Record<string, string | undefined> | undefined): {
  actorType: 'bidder' | 'staff_user';
  actorUserId: string;
  auctionId: string;
  tenantId: string;
} {
  const actorType = context?.actor_type;
  const actorUserId = context?.actor_user_id;
  const auctionId = context?.auction_id;
  const tenantId = context?.tenant_id;
  if (
    (actorType !== 'bidder' && actorType !== 'staff_user') ||
    !actorUserId ||
    !auctionId ||
    !tenantId
  )
    throw new WebSocketRegistryError('websocket_authorizer_context_invalid');
  return { actorType, actorUserId, auctionId, tenantId };
}
function parseBody(body?: string): {
  auction_id: string;
  channel: 'auction' | 'lot';
  lot_id?: string;
  tenant_id?: string;
} {
  const value = JSON.parse(body || '{}') as {
    auction_id?: string;
    channel?: string;
    lot_id?: string;
    tenant_id?: string;
  };
  if (
    !value.auction_id ||
    (value.channel !== 'auction' && value.channel !== 'lot') ||
    (value.channel === 'lot' && !value.lot_id)
  )
    throw new WebSocketRegistryError('websocket_subscription_invalid');
  return {
    auction_id: value.auction_id,
    channel: value.channel,
    lot_id: value.lot_id,
    tenant_id: value.tenant_id,
  };
}
function response(
  statusCode: number,
  code?: string,
  selectedProtocol?: string,
): WebSocketResponse & { headers?: Record<string, string> } {
  return {
    body: code ? JSON.stringify({ error: code }) : undefined,
    ...(selectedProtocol ? { headers: { 'Sec-WebSocket-Protocol': selectedProtocol } } : {}),
    statusCode,
  };
}

function selectedWebSocketProtocol(
  headers: Record<string, string | undefined> | undefined,
): string | undefined {
  const value = Object.entries(headers || {}).find(
    ([key]) => key.toLowerCase() === 'sec-websocket-protocol',
  )?.[1];
  // A browser client sends exactly one opaque ticket. Refuse to reflect malformed or multiple
  // protocol values; the authorizer independently verifies the same ticket.
  return value && /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(value) ? value : undefined;
}
function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}
async function authorizeCurrentSubscription(connection: {
  actorType: 'bidder' | 'staff_user';
  actorUserId: string;
  auctionId: string;
  tenantId: string;
}): Promise<boolean> {
  const client = await apiDatabaseClient();
  try {
    await client.query('begin');
    try {
      await client.query(
        `select
          set_config('app.current_tenant_id', $1, true),
          set_config('app.current_actor_user_id', $2, true),
          set_config('app.current_actor_type', $3, true),
          set_config('app.current_request_id', 'websocket-subscription', true)`,
        [connection.tenantId, connection.actorUserId, connection.actorType],
      );
      const authorized = await authorizeWebSocketSubscription(client, connection);
      await client.query('commit');
      return authorized;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    }
  } finally {
    await client.end();
  }
}
