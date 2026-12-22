import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStaffSession } from '../src/staff-session.ts';

test('an expired access token is refreshed and the staff request succeeds', async () => {
  const storage = new Map([['auctionpro-signin', JSON.stringify({ state: 's', verifier: 'v' })]]);
  const requests: string[] = [];
  let refreshes = 0;
  const session = createStaffSession({
    domain: 'https://auth.example', clientId: 'client', origin: 'https://app.example',
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } },
    search: () => '?code=synthetic&state=s', cleanUrl: () => {}, navigate: () => {}, crypto,
    fetch: async (input, init) => {
      if (String(input).endsWith('/oauth2/token')) {
        const body = init?.body as URLSearchParams;
        if (body.get('grant_type') === 'authorization_code')
          return Response.json({ access_token: 'old-synthetic', refresh_token: 'refresh-synthetic' });
        assert.equal(body.get('grant_type'), 'refresh_token');
        assert.equal(body.get('refresh_token'), 'refresh-synthetic');
        refreshes++;
        return Response.json({ access_token: 'new-synthetic' });
      }
      const authorization = new Headers(init?.headers).get('authorization') ?? '';
      requests.push(authorization);
      return new Response(null, { status: authorization === 'Bearer new-synthetic' ? 200 : 401 });
    },
  });
  assert.equal(await session.finishSignIn(), true);
  assert.equal((await session.request('/staff/auctions')).status, 200);
  assert.deepEqual(requests, ['Bearer old-synthetic', 'Bearer new-synthetic']);
  assert.equal(refreshes, 1);
});

test('sign-out revokes the refresh token before leaving the app', async () => {
  const storage = new Map([['auctionpro-signin', JSON.stringify({ state: 's', verifier: 'v' })]]);
  const events: string[] = [];
  const session = createStaffSession({
    domain: 'https://auth.example', clientId: 'client', origin: 'https://app.example',
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } },
    search: () => '?code=synthetic&state=s', cleanUrl: () => {}, navigate: () => { events.push('logout'); }, crypto,
    fetch: async (input, init) => {
      if (String(input).endsWith('/oauth2/revoke')) {
        assert.equal((init?.body as URLSearchParams).get('token'), 'synthetic-refresh');
        events.push('revoked');
        return new Response(null, { status: 200 });
      }
      return Response.json({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' });
    },
  });
  await session.finishSignIn();
  await session.signOut();
  assert.deepEqual(events, ['revoked', 'logout']);
});

test('a temporary refresh service failure keeps the session available for retry', async () => {
  const storage = new Map([['auctionpro-signin', JSON.stringify({ state: 's', verifier: 'v' })]]);
  let refreshes = 0;
  let expired = false;
  const session = createStaffSession({
    domain: 'https://auth.example', clientId: 'client', origin: 'https://app.example',
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } },
    search: () => '?code=synthetic&state=s', cleanUrl: () => {}, navigate: () => {}, crypto,
    fetch: async (input, init) => {
      if (String(input).endsWith('/oauth2/token')) {
        if ((init?.body as URLSearchParams).get('grant_type') === 'authorization_code')
          return Response.json({ access_token: 'old-synthetic', refresh_token: 'refresh-synthetic' });
        if (++refreshes === 1) return new Response(null, { status: 503 });
        return Response.json({ access_token: 'new-synthetic' });
      }
      return new Response(null, { status: new Headers(init?.headers).get('authorization') === 'Bearer new-synthetic' ? 200 : 401 });
    },
  });
  await session.finishSignIn();
  session.onExpired(() => { expired = true; });
  await assert.rejects(session.request('/staff/auctions'), /temporarily unavailable/i);
  assert.equal(expired, false);
  assert.equal((await session.request('/staff/auctions')).status, 200);
});

test('simultaneous expired requests share one refresh and use the rotated token later', async () => {
  const storage = new Map([['auctionpro-signin', JSON.stringify({ state: 's', verifier: 'v' })]]);
  let refreshes = 0;
  let generation = 0;
  const session = createStaffSession({
    domain: 'https://auth.example', clientId: 'client', origin: 'https://app.example',
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } },
    search: () => '?code=synthetic&state=s', cleanUrl: () => {}, navigate: () => {}, crypto,
    fetch: async (input, init) => {
      if (String(input).endsWith('/oauth2/token')) {
        const body = init?.body as URLSearchParams;
        if (body.get('grant_type') === 'authorization_code') return Response.json({ access_token: 'access-0', refresh_token: 'refresh-0' });
        assert.equal(body.get('refresh_token'), `refresh-${refreshes}`);
        refreshes++;
        await new Promise((resolve) => setImmediate(resolve));
        return Response.json({ access_token: `access-${refreshes}`, refresh_token: `refresh-${refreshes}` });
      }
      const token = new Headers(init?.headers).get('authorization');
      return new Response(null, { status: token === `Bearer access-${generation}` ? 401 : 200 });
    },
  });
  await session.finishSignIn();
  assert.deepEqual((await Promise.all([session.request('/staff/auctions'), session.request('/staff/settings')])).map(r => r.status), [200, 200]);
  assert.equal(refreshes, 1);
  generation = 1;
  assert.equal((await session.request('/staff/auctions')).status, 200);
  assert.equal(refreshes, 2);
});

test('a revoked refresh token ends the session without retrying the protected request', async () => {
  const storage = new Map([['auctionpro-signin', JSON.stringify({ state: 's', verifier: 'v' })]]);
  let expired = false;
  let apiCalls = 0;
  const session = createStaffSession({
    domain: 'https://auth.example', clientId: 'client', origin: 'https://app.example',
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } },
    search: () => '?code=synthetic&state=s', cleanUrl: () => {}, navigate: () => {}, crypto,
    fetch: async (input, init) => {
      if (String(input).endsWith('/oauth2/token')) {
        if ((init?.body as URLSearchParams).get('grant_type') === 'authorization_code')
          return Response.json({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' });
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      apiCalls++;
      return new Response(null, { status: 401 });
    },
  });
  await session.finishSignIn();
  session.onExpired(() => { expired = true; });
  await assert.rejects(session.request('/staff/auctions'), /session expired/i);
  assert.equal(expired, true);
  assert.equal(apiCalls, 1);
});

test('sign-in returns to the requested staff page after a valid callback', async () => {
  const storage = new Map<string, string>();
  let search = '';
  let cleaned = '';
  const session = createStaffSession({
    domain: 'https://auth.example', clientId: 'client',
    origin: 'https://app.example',
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } },
    search: () => search, currentPath: () => '/staff/auctions/11111111-1111-1111-1111-111111111111/lots/22222222-2222-2222-2222-222222222222/edit',
    cleanUrl: (path: string) => { cleaned = path; }, navigate: (url) => { assert.equal(new URL(url).searchParams.get('redirect_uri'), 'https://app.example/staff/auth/callback'); }, crypto,
    fetch: async (_input, init) => {
      assert.equal((init?.body as URLSearchParams).get('redirect_uri'), 'https://app.example/staff/auth/callback');
      return Response.json({ access_token: 'synthetic' });
    },
  });
  await session.signIn();
  const stored = JSON.parse(storage.get('auctionpro-signin')!);
  search = `?code=synthetic&state=${stored.state}`;
  assert.equal(await session.finishSignIn(), true);
  assert.equal(cleaned, '/staff/auctions/11111111-1111-1111-1111-111111111111/lots/22222222-2222-2222-2222-222222222222/edit');
});

test('rejects a mismatched callback before exchanging its code and clears the callback', async () => {
  const storage = new Map([
    ['auctionpro-signin', JSON.stringify({ state: 'expected', verifier: 'verifier' })],
  ]);
  let cleaned = false;
  let exchanged = false;
  const session = createStaffSession({
    domain: 'https://auth.example',
    clientId: 'client',
    origin: 'https://app.example',
    storage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => {
        storage.set(k, v);
      },
      removeItem: (k) => {
        storage.delete(k);
      },
    },
    search: () => '?code=synthetic&state=wrong',
    cleanUrl: () => {
      cleaned = true;
    },
    navigate: () => {},
    fetch: async () => {
      exchanged = true;
      return Response.json({});
    },
    crypto,
  });
  await assert.rejects(session.finishSignIn(), /did not match/);
  assert.equal(cleaned, true);
  assert.equal(exchanged, false);
  assert.equal(storage.size, 0);
});

test('sign-in uses PKCE and the callback verifier, and a 401 expires the session', async () => {
  const storage = new Map<string, string>();
  let search = '';
  let destination = '';
  let exchange: URLSearchParams | undefined;
  let expired = false;
  let apiAuthorization = '';
  const session = createStaffSession({
    domain: 'https://auth.example',
    clientId: 'client',
    origin: 'https://app.example',
    storage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => {
        storage.set(k, v);
      },
      removeItem: (k) => {
        storage.delete(k);
      },
    },
    search: () => search,
    cleanUrl: () => {
      search = '';
    },
    navigate: (url) => {
      destination = url;
    },
    crypto,
    fetch: async (input, init) => {
      if (String(input).endsWith('/oauth2/token')) {
        exchange = init?.body as URLSearchParams;
        return Response.json({ access_token: 'synthetic-access-token' });
      }
      apiAuthorization = new Headers(init?.headers).get('authorization') ?? '';
      return new Response(null, { status: 401 });
    },
  });
  await session.signIn();
  const authorization = new URL(destination);
  const stored = JSON.parse(storage.get('auctionpro-signin')!);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stored.verifier)),
  );
  assert.equal(
    authorization.searchParams.get('code_challenge'),
    Buffer.from(digest).toString('base64url'),
  );
  search = `?code=synthetic&state=${stored.state}`;
  assert.equal(await session.finishSignIn(), true);
  assert.equal(exchange?.get('code_verifier'), stored.verifier);
  session.onExpired(() => {
    expired = true;
  });
  await assert.rejects(session.request('/staff/auctions'), /session expired/i);
  assert.equal(apiAuthorization, 'Bearer synthetic-access-token');
  assert.equal(expired, true);
  session.signOut();
  assert.equal(new URL(destination).pathname, '/logout');
  assert.equal(
    new URL(destination).searchParams.get('logout_uri'),
    'https://app.example/staff/auth/callback',
  );
});
