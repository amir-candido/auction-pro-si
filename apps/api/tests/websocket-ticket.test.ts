import assert from 'node:assert/strict';
import test from 'node:test';
import {
  issueWebSocketTicket,
  verifyWebSocketTicket,
  WebSocketTicketError,
} from '../src/websocket-ticket.ts';

test('ticket is opaque, signed, and expires after sixty seconds', () => {
  const issued = issueWebSocketTicket(
    { actorType: 'bidder', actorUserId: 'user', auctionId: 'auction', tenantId: 'tenant' },
    'test-secret',
    1_000,
  );
  assert.equal(issued.expiresAt, 1_060);
  assert.equal(verifyWebSocketTicket(issued.ticket, 'test-secret', 1_059).tenantId, 'tenant');
  assert.throws(
    () => verifyWebSocketTicket(issued.ticket, 'test-secret', 1_060),
    WebSocketTicketError,
  );
  assert.throws(
    () => verifyWebSocketTicket(`${issued.ticket}x`, 'test-secret', 1_001),
    WebSocketTicketError,
  );
});
