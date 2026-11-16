import assert from 'node:assert/strict';
import test from 'node:test';
import { handler } from '../src/websocket-authorizer.ts';
import { issueWebSocketTicket } from '../src/websocket-ticket.ts';

test('the connect authorizer returns only safe, server-signed connection context', async () => {
  process.env.WEBSOCKET_TICKET_SECRET = 'test-secret';
  const ticket = issueWebSocketTicket(
    { actorType: 'bidder', actorUserId: 'user-1', auctionId: 'auction-1', tenantId: 'tenant-1' },
    'test-secret',
  ).ticket;

  const result = await handler({
    headers: { 'Sec-WebSocket-Protocol': ticket },
    methodArn: 'arn:aws:execute-api:ca-central-1:123456789012:api/dev/$connect',
  });

  assert.equal(result.policyDocument.Statement[0].Effect, 'Allow');
  assert.deepEqual(Object.keys(result.context).sort(), [
    'actor_type',
    'actor_user_id',
    'auction_id',
    'expires_at',
    'tenant_id',
  ]);
  assert.equal(result.context.tenant_id, 'tenant-1');
  delete process.env.WEBSOCKET_TICKET_SECRET;
});

test('the connect authorizer denies an absent ticket without exposing a credential', async () => {
  const result = await handler({
    methodArn: 'arn:aws:execute-api:ca-central-1:123456789012:api/dev/$connect',
  });

  assert.equal(result.policyDocument.Statement[0].Effect, 'Deny');
  assert.deepEqual(result.context, {});
});
