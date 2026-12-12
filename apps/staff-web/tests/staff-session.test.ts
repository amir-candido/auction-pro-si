import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStaffSession } from '../src/staff-session.ts';

test('sign-in returns to the requested staff page after a valid callback', async () => {
  const storage = new Map<string, string>();
  let search = '';
  let cleaned = '';
  const session = createStaffSession({
    domain: 'https://auth.example', clientId: 'client',
    redirect: 'https://app.example/publication',
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } },
    search: () => search, currentPath: () => '/staff/settings',
    cleanUrl: (path: string) => { cleaned = path; }, navigate: () => {}, crypto,
    fetch: async () => Response.json({ access_token: 'synthetic' }),
  });
  await session.signIn();
  const stored = JSON.parse(storage.get('auctionpro-signin')!);
  search = `?code=synthetic&state=${stored.state}`;
  assert.equal(await session.finishSignIn(), true);
  assert.equal(cleaned, '/staff/settings');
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
    redirect: 'https://app.example/publication',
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
    redirect: 'https://app.example/publication',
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
    'https://app.example/publication',
  );
});
