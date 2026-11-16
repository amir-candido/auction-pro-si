import assert from 'node:assert/strict';
import test from 'node:test';
import { publishBroadcastWakeups } from '../src/broadcast-wakeup.ts';

test('broadcast wakeups are a no-op without a configured event bus', async () => {
  const previous = process.env.BROADCAST_EVENT_BUS_NAME;
  delete process.env.BROADCAST_EVENT_BUS_NAME;
  const logs: Record<string, unknown>[] = [];
  await publishBroadcastWakeups(['outbox-id'], 'request-id', (entry) => logs.push(entry));
  assert.deepEqual(logs, []);
  if (previous) process.env.BROADCAST_EVENT_BUS_NAME = previous;
});
