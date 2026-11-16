import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebSocketConnectionTicket } from '../src/websocket-ticket-service.ts';

const id = '11111111-1111-4111-8111-111111111111';
test('ticket service accepts only server-resolved UUID context', () => {
  assert.ok(
    createWebSocketConnectionTicket({
      actorType: 'bidder',
      actorUserId: id,
      auctionId: id,
      secret: 'secret',
      tenantId: id,
    }).ticket,
  );
  assert.throws(
    () =>
      createWebSocketConnectionTicket({
        actorType: 'bidder',
        actorUserId: id,
        auctionId: 'client-value',
        secret: 'secret',
        tenantId: id,
      }),
    /websocket_ticket_context_invalid/,
  );
});
