import assert from 'node:assert/strict';
import test from 'node:test';
import { websocketTicketResponse } from '../src/websocket-ticket-response.ts';
import { verifyWebSocketTicket } from '../src/websocket-ticket.ts';

test('ticket response carries only the opaque ticket and expiry', () => {
  const result = websocketTicketResponse({
    actorType: 'staff_user',
    actorUserId: 'user',
    auctionId: 'auction',
    secret: 'secret',
    tenantId: 'tenant',
  });
  assert.deepEqual(Object.keys(result).sort(), ['expires_at', 'ticket']);
  assert.equal(verifyWebSocketTicket(result.ticket, 'secret').actorType, 'staff_user');
});
