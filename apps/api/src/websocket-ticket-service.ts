import { websocketTicketResponse } from './websocket-ticket-response.ts';
import type { WebSocketActorType } from './websocket-registry.ts';

export function createWebSocketConnectionTicket(input: {
  actorType: WebSocketActorType;
  actorUserId: string;
  auctionId: string;
  secret: string;
  tenantId: string;
}): { expires_at: string; ticket: string } {
  if (!uuid(input.auctionId) || !uuid(input.tenantId) || !uuid(input.actorUserId)) {
    throw new Error('websocket_ticket_context_invalid');
  }
  return websocketTicketResponse(input);
}

function uuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
