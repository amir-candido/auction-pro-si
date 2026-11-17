import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createLotRefresh } from '../src/ui/lot-refresh.ts';
import type { PublicLotDetailState } from '../src/index.ts';

test('refresh publishes the latest result and ignores a late older response', async () => {
  const pending: Array<(value: PublicLotDetailState) => void> = [];
  const published: PublicLotDetailState[] = [];
  const controller = createLotRefresh(() => new Promise(resolve => pending.push(resolve)), value => published.push(value));
  const first = controller.refresh();
  const second = controller.refresh();
  pending[1]({ status: 'ready', requestId: 'new' });
  await second;
  pending[0]({ status: 'error', error: 'old failure' });
  await first;
  assert.deepEqual(published, [{ status: 'ready', requestId: 'new' }]);
});

test('failed refresh is visible, recovery succeeds and disposed requests are ignored', async () => {
  const published: PublicLotDetailState[] = [];
  let fail = true;
  const controller = createLotRefresh(async () => {
    if (fail) throw new Error('offline');
    return { status: 'ready' };
  }, value => published.push(value));
  await controller.refresh();
  fail = false;
  await controller.refresh();
  controller.dispose();
  await controller.refresh();
  assert.equal(published[0].status, 'error');
  assert.equal(published[1].status, 'ready');
  assert.equal(published.length, 2);
});
