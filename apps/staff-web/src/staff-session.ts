export type StaffRequest = (path: string, init?: RequestInit) => Promise<Response>;

type Environment = {
  domain?: string;
  clientId?: string;
  redirect: string;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  search: () => string;
  currentPath?: () => string;
  cleanUrl: (path?: string) => void;
  navigate: (url: string) => void;
  fetch: typeof fetch;
  crypto: Crypto;
};
const key = 'auctionpro-signin';
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

export function createStaffSession(env: Environment) {
  let token = '';
  let onExpired = () => {};
  const request: StaffRequest = async (path, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token}`);
    headers.set('content-type', 'application/json');
    const response = await env.fetch(`/api${path}`, { ...init, headers });
    if (response.status === 401) {
      token = '';
      onExpired();
      throw new Error('Your session expired. Please sign in again.');
    }
    return response;
  };
  return {
    request,
    onExpired: (callback: () => void) => {
      onExpired = callback;
    },
    async signIn() {
      if (!env.domain || !env.clientId) throw new Error('Staff sign-in is not configured.');
      const verifier = encode(env.crypto.getRandomValues(new Uint8Array(32)));
      const state = encode(env.crypto.getRandomValues(new Uint8Array(32)));
      const challenge = encode(
        new Uint8Array(
          await env.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
        ),
      );
      const path = env.currentPath?.();
      env.storage.setItem(key, JSON.stringify({ verifier, state, path }));
      const url = new URL('/oauth2/authorize', env.domain);
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: env.clientId,
        redirect_uri: env.redirect,
        scope: 'openid',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }).toString();
      env.navigate(url.toString());
    },
    async finishSignIn() {
      const params = new URLSearchParams(env.search());
      const code = params.get('code');
      if (!code && !params.has('error')) return false;
      env.cleanUrl();
      const stored = env.storage.getItem(key);
      env.storage.removeItem(key);
      if (params.has('error')) throw new Error('Sign-in could not be completed. Please try again.');
      if (!stored || !env.domain || !env.clientId)
        throw new Error('Sign-in session expired. Please sign in again.');
      let saved: { verifier: string; state: string; path?: string };
      try {
        saved = JSON.parse(stored) as typeof saved;
      } catch {
        throw new Error('Sign-in session expired. Please sign in again.');
      }
      if (!saved.state || !saved.verifier || params.get('state') !== saved.state)
        throw new Error('Sign-in session did not match. Please sign in again.');
      const response = await env.fetch(new URL('/oauth2/token', env.domain), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: env.clientId,
          code: code!,
          redirect_uri: env.redirect,
          code_verifier: saved.verifier,
        }),
      });
      if (!response.ok) throw new Error('Sign-in could not be completed.');
      const result = (await response.json()) as { access_token?: string };
      if (!result.access_token) throw new Error('Sign-in could not be completed.');
      token = result.access_token;
      if (saved.path === '/staff/auctions' || saved.path === '/staff/settings') env.cleanUrl(saved.path);
      return true;
    },
    signOut() {
      token = '';
      env.storage.removeItem(key);
      if (env.domain && env.clientId) {
        const url = new URL('/logout', env.domain);
        url.search = new URLSearchParams({
          client_id: env.clientId,
          logout_uri: env.redirect,
        }).toString();
        env.navigate(url.toString());
      }
    },
  };
}
