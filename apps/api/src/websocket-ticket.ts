import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { WebSocketActorType } from './websocket-registry.ts';

export interface WebSocketTicketClaims {
  actorType: WebSocketActorType;
  actorUserId: string;
  auctionId: string;
  expiresAt: number;
  id: string;
  tenantId: string;
}

export class WebSocketTicketError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export function issueWebSocketTicket(
  input: Omit<WebSocketTicketClaims, 'expiresAt' | 'id'>,
  secret: string,
  now = Math.floor(Date.now() / 1000),
): { expiresAt: number; ticket: string } {
  if (!secret) throw new WebSocketTicketError('websocket_ticket_secret_missing');
  const claims: WebSocketTicketClaims = { ...input, expiresAt: now + 60, id: randomUUID() };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return { expiresAt: claims.expiresAt, ticket: `${payload}.${sign(payload, secret)}` };
}

export function verifyWebSocketTicket(
  ticket: string,
  secret: string,
  now = Math.floor(Date.now() / 1000),
): WebSocketTicketClaims {
  const [payload, signature, extra] = ticket.split('.');
  if (!payload || !signature || extra) throw new WebSocketTicketError('websocket_ticket_invalid');
  const expected = Buffer.from(sign(payload, secret));
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied))
    throw new WebSocketTicketError('websocket_ticket_invalid');
  let claims: WebSocketTicketClaims;
  try {
    claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as WebSocketTicketClaims;
  } catch {
    throw new WebSocketTicketError('websocket_ticket_invalid');
  }
  if (
    !claims.id ||
    !claims.tenantId ||
    !claims.actorUserId ||
    !claims.auctionId ||
    (claims.actorType !== 'bidder' && claims.actorType !== 'staff_user') ||
    claims.expiresAt <= now
  )
    throw new WebSocketTicketError('websocket_ticket_expired');
  return claims;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}
