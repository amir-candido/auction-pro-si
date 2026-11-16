import { issueWebSocketTicket } from './websocket-ticket.ts';
import type { WebSocketActorType } from './websocket-registry.ts';

export function websocketTicketResponse(input: {
  actorType: WebSocketActorType;
  actorUserId: string;
  auctionId: string;
  secret: string;
  tenantId: string;
}): { expires_at: string; ticket: string } {
  const issued = issueWebSocketTicket(
    {
      actorType: input.actorType,
      actorUserId: input.actorUserId,
      auctionId: input.auctionId,
      tenantId: input.tenantId,
    },
    input.secret,
  );
  return { expires_at: new Date(issued.expiresAt * 1000).toISOString(), ticket: issued.ticket };
}
