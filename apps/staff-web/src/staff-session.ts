export type StaffRequest = (path: string, init?: RequestInit) => Promise<Response>;

type Environment = {
  domain?: string;
  clientId?: string;
  origin: string;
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
  const redirect = `${env.origin}/staff/auth/callback`;
  let token = '';
  let refreshToken = '';
  let refreshing: Promise<boolean> | undefined;
  let signingOut = false;
  let onExpired = () => {};
  async function refresh() {
    if (!refreshToken || !env.domain || !env.clientId) return false;
    let response: Response;
    try {
      response = await env.fetch(new URL('/oauth2/token', env.domain), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env.clientId, refresh_token: refreshToken }),
      });
    } catch {
      throw new Error('Sign-in service temporarily unavailable. Please try again.');
    }
    if (!response.ok) {
      if (response.status === 400) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        if (body.error === 'invalid_grant') return false;
      }
      throw new Error('Sign-in service temporarily unavailable. Please try again.');
    }
    const result = (await response.json()) as { access_token?: string; refresh_token?: string };
    if (!result.access_token) return false;
    token = result.access_token;
    if (result.refresh_token) refreshToken = result.refresh_token;
    return true;
  }
  const request: StaffRequest = async (path, init = {}) => {
    if (signingOut) throw new Error('Sign-out is in progress.');
    const headers = new Headers(init.headers);
    const usedToken = token;
    headers.set('authorization', `Bearer ${token}`);
    headers.set('content-type', 'application/json');
    let response = await env.fetch(`/api${path}`, { ...init, headers });
    if (response.status === 401 && refreshToken) {
      if (token === usedToken) {
        refreshing ??= refresh().finally(() => { refreshing = undefined; });
        await refreshing;
      }
      if (signingOut) throw new Error('Sign-out is in progress.');
      if (token && token !== usedToken) {
        headers.set('authorization', `Bearer ${token}`);
        response = await env.fetch(`/api${path}`, { ...init, headers });
      }
    }
    if (response.status === 401) {
      token = '';
      refreshToken = '';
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
        redirect_uri: redirect,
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
          redirect_uri: redirect,
          code_verifier: saved.verifier,
        }),
      });
      if (!response.ok) throw new Error('Sign-in could not be completed.');
      const result = (await response.json()) as { access_token?: string; refresh_token?: string };
      if (!result.access_token) throw new Error('Sign-in could not be completed.');
      token = result.access_token;
      refreshToken = result.refresh_token ?? '';
      if (typeof saved.path === 'string' && /^\/staff\/(?:settings|sellers|auctions(?:\/new|\/[0-9a-f-]{36}\/edit|\/[0-9a-f-]{36}\/lots(?:\/new|\/[0-9a-f-]{36}\/edit)?)?)$/i.test(saved.path)) env.cleanUrl(saved.path);
      return true;
    },
    async signOut() {
      signingOut = true;
      try {
        if (refreshing) await refreshing;
        if (refreshToken && env.domain && env.clientId) {
          const response = await env.fetch(new URL('/oauth2/revoke', env.domain), {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ client_id: env.clientId, token: refreshToken }),
          });
          if (!response.ok) throw new Error('Sign-out could not be completed. Please try again.');
        }
      } catch {
        signingOut = false;
        throw new Error('Sign-out could not be completed. Please try again.');
      }
      token = '';
      refreshToken = '';
      env.storage.removeItem(key);
      if (env.domain && env.clientId) {
        const url = new URL('/logout', env.domain);
        url.search = new URLSearchParams({
          client_id: env.clientId,
          logout_uri: redirect,
        }).toString();
        env.navigate(url.toString());
      }
    },
  };
}
