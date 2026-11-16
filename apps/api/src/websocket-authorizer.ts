import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { verifyWebSocketTicket } from './websocket-ticket.ts';

interface WebSocketAuthorizerEvent {
  headers?: Record<string, string | undefined>;
  methodArn?: string;
}

interface WebSocketAuthorizerResponse {
  context: Record<string, string>;
  policyDocument: {
    Statement: Array<{ Action: 'execute-api:Invoke'; Effect: 'Allow' | 'Deny'; Resource: string }>;
    Version: '2012-10-17';
  };
  principalId: string;
}

const secretsManager = new SecretsManagerClient({});
let cachedSecret: { fetchedAt: number; value: string } | undefined;
const cacheTtlMs = 5 * 60 * 1000;

export async function handler(
  event: WebSocketAuthorizerEvent,
): Promise<WebSocketAuthorizerResponse> {
  const resource = event.methodArn || '*';
  // Browsers cannot attach arbitrary headers to a WebSocket handshake. The client sends the
  // short-lived opaque ticket as its sole Sec-WebSocket-Protocol value, never in the URL.
  const ticket = header(event.headers, 'sec-websocket-protocol');
  if (!ticket) return denied(resource);

  try {
    const claims = verifyWebSocketTicket(ticket, await ticketSecret());
    return {
      context: {
        actor_type: claims.actorType,
        actor_user_id: claims.actorUserId,
        auction_id: claims.auctionId,
        expires_at: String(claims.expiresAt),
        tenant_id: claims.tenantId,
      },
      policyDocument: {
        Statement: [{ Action: 'execute-api:Invoke', Effect: 'Allow', Resource: resource }],
        Version: '2012-10-17',
      },
      principalId: claims.actorUserId,
    };
  } catch {
    // Tickets are credentials. Do not log their value or an authorization header.
    return denied(resource);
  }
}

export function resetWebSocketAuthorizerSecretCacheForTests(): void {
  cachedSecret = undefined;
}

async function ticketSecret(): Promise<string> {
  if (process.env.WEBSOCKET_TICKET_SECRET) return process.env.WEBSOCKET_TICKET_SECRET;
  if (cachedSecret && Date.now() - cachedSecret.fetchedAt < cacheTtlMs) return cachedSecret.value;
  const secretArn = process.env.WEBSOCKET_TICKET_SECRET_ARN;
  if (!secretArn) throw new Error('WEBSOCKET_TICKET_SECRET_ARN is required');
  const result = await secretsManager.send(new GetSecretValueCommand({ SecretId: secretArn }));
  const value = (JSON.parse(result.SecretString || '{}') as { value?: string }).value;
  if (!value) throw new Error('WebSocket ticket secret shape is invalid.');
  cachedSecret = { fetchedAt: Date.now(), value };
  return value;
}

function denied(resource: string): WebSocketAuthorizerResponse {
  return {
    context: {},
    policyDocument: {
      Statement: [{ Action: 'execute-api:Invoke', Effect: 'Deny', Resource: resource }],
      Version: '2012-10-17',
    },
    principalId: 'unauthorized',
  };
}

function header(
  headers: Record<string, string | undefined> | undefined,
  name: string,
): string | undefined {
  return Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1];
}
