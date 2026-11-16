import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { localSyntheticEnabled } from '../../../packages/shared/src/local-synthetic.ts';

test('synthetic UI requires explicit development mode and loopback browser and API', () => {
  const safe = { dev: true, mode: '1', hostname: 'localhost', apiBaseUrl: '', browserOrigin: 'http://localhost:5174' };
  assert.equal(localSyntheticEnabled(safe), true);
  for (const change of [{ dev: false }, { mode: undefined }, { hostname: 'example.com' }, { apiBaseUrl: 'https://example.com' }, { apiBaseUrl: 'javascript:alert(1)' }, { browserOrigin: 'bad' }]) {
    assert.equal(localSyntheticEnabled({ ...safe, ...change }), false);
  }
  assert.equal(localSyntheticEnabled({ ...safe, apiBaseUrl: 'http://127.0.0.1:3000' }), true);
});

test('public host override is not sent in deployed environments', async () => {
  const { loadPublicTenant } = await import('../src/index.ts');
  for (const appEnv of ['dev', 'staging', 'production'] as const) {
    let headers: Record<string, string> = {};
    await assert.rejects(() => loadPublicTenant({ apiBaseUrl: '', appEnv, publicHost: 'tenant-a.auction-pro.test' }, async (_url, init) => {
      headers = init.headers;
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    assert.equal(headers['x-auctionpro-public-host'], undefined);
  }
});
