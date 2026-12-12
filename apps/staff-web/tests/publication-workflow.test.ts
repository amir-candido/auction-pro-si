import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeThenRefresh } from '../src/publication/publication-workflow.ts';

test('a successful write remains successful when the list refresh fails', async () => {
  const result = await writeThenRefresh(
    async () => ({ version: 4 }),
    async () => {
      throw new Error('offline');
    },
  );
  assert.deepEqual(result, { result: { version: 4 }, refresh: { status: 'failed' } });
});

test('a failed write does not attempt a refresh', async () => {
  let refreshed = false;
  await assert.rejects(
    writeThenRefresh(
      async () => {
        throw new Error('conflict');
      },
      async () => {
        refreshed = true;
      },
    ),
    /conflict/,
  );
  assert.equal(refreshed, false);
});
