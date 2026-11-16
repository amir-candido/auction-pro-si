import test from 'node:test';
import assert from 'node:assert/strict';
import { createStaffApiClient, safeApiErrorMessage } from '../src/api-client.ts';
import { startLotLoad } from '../src/lots-contract.ts';

const tick = () => new Promise(resolve => setImmediate(resolve));

test('lot reads use the selected tenant, auction and staff credentials, including an empty list', async () => {
  let request: { url: string; authorization: string } | undefined;
  const api = createStaffApiClient('https://api.example.test', 'staff-token', async (url, init) => {
    request = { url: String(url), authorization: (init?.headers as Record<string, string>).authorization };
    return new Response(JSON.stringify({ lots: [] }));
  }, () => 'request');
  const result = await new Promise<unknown>((resolve, reject) => startLotLoad(api, 'tenant/a', 'auction/b', resolve, reject));
  assert.deepEqual(request, { url: 'https://api.example.test/staff/tenants/tenant%2Fa/auctions/auction%2Fb/lots', authorization: 'Bearer staff-token' });
  assert.deepEqual(result, []);
});

test('cancelled reads cannot replace a newer tenant or auction, even on failure', async () => {
  const pending: { resolve: (response: Response) => void; reject: (error: Error) => void }[] = [];
  const api = createStaffApiClient('', 'token', () => new Promise<Response>((resolve, reject) => pending.push({ resolve, reject })), () => 'request');
  const values: unknown[] = [];
  const cancelOld = startLotLoad(api, 'tenant-a', 'auction-a', value => values.push(value), error => values.push(error));
  startLotLoad(api, 'tenant-b', 'auction-b', value => values.push(value), error => values.push(error));
  cancelOld();
  pending[1].resolve(new Response(JSON.stringify({ lots: [{ lotId: 'b' }] })));
  await tick();
  pending[0].resolve(new Response(JSON.stringify({ lots: [{ lotId: 'a' }] })));
  await tick();
  assert.deepEqual(values, [[{ lotId: 'b' }]]);
  const late: unknown[] = [];
  const cancelFailure = startLotLoad(api, 'tenant-a', 'auction-a', value => late.push(value), error => late.push(error));
  cancelFailure();
  pending[2].reject(new Error('late failure'));
  await tick();
  assert.deepEqual(late, []);
});

test('denied and unavailable lot reads surface safe errors', async () => {
  for (const status of [403, 503]) {
    const api = createStaffApiClient('', 'token', async () => new Response(JSON.stringify({ error: 'failure' }), { status }), () => 'request');
    const message = await new Promise<string>((resolve, reject) => startLotLoad(api, 'tenant', 'auction', () => reject(new Error('unexpected success')), error => resolve(safeApiErrorMessage(error))));
    assert.match(message, status === 403 ? /cannot access/ : /temporarily unavailable/);
  }
});
