import assert from 'node:assert/strict';
import test from 'node:test';
import { createBroadcastWorkerHandler } from '../src/broadcast-worker.ts';

const row = {
  attempt_count: 0,
  auction_id: '00000000-0000-4000-8000-000000000011',
  created_at: '2026-07-23T00:00:00.000Z',
  event_type: 'lot_state_changed',
  id: '00000000-0000-4000-8000-000000000012',
  lot_id: '00000000-0000-4000-8000-000000000013',
  payload: {},
  tenant_id: '00000000-0000-4000-8000-000000000010',
};

function workerHarness(
  claimedRows: (typeof row)[],
  options: {
    gone?: string;
    sendError?: { name: string };
    sender?: (connectionId: string) => Promise<void>;
    subscribers?: string[];
  } = {},
) {
  const queries: string[] = [];
  const deleted: string[] = [];
  const sent: string[] = [];
  const bodies: string[] = [];
  const client = {
    connect: async () => undefined,
    end: async () => undefined,
    query: async <T = Record<string, unknown>>(queryText: string): Promise<{ rows: T[] }> => {
      queries.push(queryText);
      if (queryText.includes('recover_stale_broadcast'))
        return { rows: [{ recovered_count: 0 } as T] };
      if (queryText.includes('claim_broadcast')) return { rows: claimedRows.splice(0, 1) as T[] };
      if (queryText.includes('operational_counts'))
        return {
          rows: [
            {
              backlog_count: 0,
              failed_count: 0,
              oldest_ready_age_seconds: 0,
              processing_stuck_count: 0,
            } as T,
          ],
        };
      if (queryText.includes('purge_terminal')) return { rows: [{ purged_count: 2 } as T] };
      if (queryText.includes('mark_broadcast_outbox_retrying'))
        return { rows: [{ status: 'pending' } as T] };
      return { rows: [{ marked: true } as T] };
    },
  };
  const handler = createBroadcastWorkerHandler({
    clientFactory: () => client,
    connectionStringProvider: async () => 'postgres://worker',
    registry: {
      deleteConnection: async (connectionId) => {
        deleted.push(connectionId);
      },
      subscribersForBroadcast: async () =>
        (options.subscribers || ['auction-subscription', 'lot-subscription']).map(
          (connectionId) => ({ connectionId }),
        ),
    },
    sender: {
      post: async (connectionId, body) => {
        sent.push(connectionId);
        bodies.push(Buffer.from(body).toString('utf8'));
        if (options.sender) return options.sender(connectionId);
        if (connectionId === options.gone) throw { name: 'GoneException' };
        if (options.sendError) throw options.sendError;
      },
    },
  });
  return { bodies, deleted, handler, queries, sent };
}

test('broadcast refresh hints do not expose the stored event payload', async () => {
  const marker = 'private review note that must not be broadcast';
  const harness = workerHarness([{ ...row, payload: { nested: { note: marker } } }]);
  await harness.handler({ batchLimit: 1 }, { awsRequestId: 'payload-test' });
  assert.equal(harness.bodies.length, 2);
  for (const body of harness.bodies) {
    assert.equal(body.includes(marker), false);
    assert.deepEqual(JSON.parse(body), {
      auction_id: row.auction_id,
      event_id: row.id,
      event_type: row.event_type,
      lot_id: row.lot_id,
      occurred_at: row.created_at,
      tenant_id: row.tenant_id,
      version: 1,
    });
  }
});

test('broadcast worker delivers one ordered event, marks it delivered, and purges terminal rows', async () => {
  const harness = workerHarness([{ ...row }]);
  const summary = await harness.handler({ batchLimit: 2 }, { awsRequestId: 'request-1' });
  assert.equal(summary.claimed_count, 1);
  assert.equal(summary.delivered_count, 1);
  assert.equal(summary.target_delivered_count, 2);
  assert.equal(summary.purged_count, 2);
  assert.deepEqual(harness.sent.sort(), ['auction-subscription', 'lot-subscription']);
  assert.ok(harness.queries.some((query) => query.includes('mark_broadcast_outbox_delivered')));
  assert.ok(harness.queries.some((query) => query.includes('purge_terminal_broadcast_outbox')));
});

test('broadcast worker removes gone connections and still delivers the event', async () => {
  const harness = workerHarness([{ ...row }], { gone: 'lot-subscription' });
  const summary = await harness.handler({}, { awsRequestId: 'request-2' });
  assert.equal(summary.gone_count, 1);
  assert.equal(summary.delivered_count, 1);
  assert.deepEqual(harness.deleted, ['lot-subscription']);
});

test('broadcast worker retries transient delivery failures through its narrow database function', async () => {
  const harness = workerHarness([{ ...row }], { sendError: { name: 'ThrottlingException' } });
  const summary = await harness.handler({}, { awsRequestId: 'request-3' });
  assert.equal(summary.retried_count, 1);
  assert.ok(harness.queries.some((query) => query.includes('mark_broadcast_outbox_retrying')));
});

test('broadcast worker keeps 500-recipient fan-out bounded to 25 concurrent sends', async () => {
  let active = 0;
  let maximumActive = 0;
  const harness = workerHarness([{ ...row }], {
    sender: async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      active -= 1;
    },
    subscribers: Array.from({ length: 500 }, (_, index) => `connection-${index}`),
  });
  const summary = await harness.handler({}, { awsRequestId: 'request-4' });
  assert.equal(summary.target_attempted_count, 500);
  assert.equal(summary.target_delivered_count, 500);
  assert.equal(maximumActive, 25);
});

test('broadcast worker completes claimed rows in order, tolerating duplicate refresh hints', async () => {
  const harness = workerHarness([
    { ...row, id: '00000000-0000-4000-8000-000000000012' },
    { ...row, id: '00000000-0000-4000-8000-000000000012' },
  ]);
  const summary = await harness.handler({ batchLimit: 2 }, { awsRequestId: 'request-5' });
  assert.equal(summary.claimed_count, 2);
  assert.deepEqual(harness.sent, [
    'auction-subscription',
    'lot-subscription',
    'auction-subscription',
    'lot-subscription',
  ]);
  assert.equal(
    harness.queries.filter((query) => query.includes('mark_broadcast_outbox_delivered')).length,
    2,
  );
});
