import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { test } from 'node:test';
import {
  authenticateBidder,
  bidderAuthErrorResponse,
  bidderBearerTokenFromHeaders,
  bidderCognitoJwtVerifier,
  BidderAuthError,
  type BidderAuthConfig,
  type BidderJwtVerifier,
} from '../src/bidder-auth.ts';

const baseEnv = {
  APP_ENV: 'test',
  BIDDER_COGNITO_APP_CLIENT_ID: 'bidder-client-id',
  BIDDER_COGNITO_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderPool',
  BIDDER_COGNITO_USER_POOL_ID: 'us-east-1_bidderPool',
};

const originalFetch = globalThis.fetch;
const originalDateNow = Date.now;
const originalConsoleWarn = console.warn;

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  Date.now = originalDateNow;
  console.warn = originalConsoleWarn;
});

test('bidder bearer token extraction rejects missing and malformed authorization headers', () => {
  assert.throws(() => bidderBearerTokenFromHeaders({}), /bidder_auth_missing/);
  assert.throws(
    () => bidderBearerTokenFromHeaders({ authorization: 'Basic abc' }),
    /bidder_auth_malformed/,
  );
  assert.throws(
    () => bidderBearerTokenFromHeaders({ authorization: 'Bearer token with spaces' }),
    /bidder_auth_malformed/,
  );
  assert.throws(
    () =>
      bidderBearerTokenFromHeaders({
        authorization: ['Bearer one', 'Bearer two'],
      } as unknown as IncomingHttpHeaders),
    /bidder_auth_malformed/,
  );
});

test('bidder bearer token extraction accepts a single bearer token', () => {
  assert.equal(
    bidderBearerTokenFromHeaders({ authorization: 'Bearer header.payload.signature' }),
    'header.payload.signature',
  );
});

test('bidder auth accepts explicit local/test bearer token fixture without Cognito network calls', async () => {
  const principal = await authenticateBidder(
    {
      authorization: 'Bearer local-test-bidder-token',
    },
    {
      env: {
        ...baseEnv,
        BIDDER_AUTH_TEST_BEARER_TOKEN: 'local-test-bidder-token',
        BIDDER_AUTH_TEST_COGNITO_SUB: 'local-test-bidder-sub',
        BIDDER_AUTH_TEST_EMAIL: 'bidder-user-a@example.test',
        ENABLE_TEST_AUTH_BYPASS: '1',
      },
      verifier: verifierThatThrows(),
    },
  );

  assert.deepEqual(principal, {
    clientId: 'bidder-client-id',
    cognitoSub: 'local-test-bidder-sub',
    email: 'bidder-user-a@example.test',
    provider: 'cognito',
    tokenUse: 'access',
    userPoolId: 'us-east-1_bidderPool',
    username: undefined,
  });
});

test('bidder auth requires the explicit test bypass opt-in and logs no token material', async () => {
  const warnings: string[] = [];
  console.warn = (message: string) => warnings.push(message);
  const env = {
    ...baseEnv,
    BIDDER_AUTH_TEST_BEARER_TOKEN: 'local-test-bidder-token',
    BIDDER_AUTH_TEST_COGNITO_SUB: 'local-test-bidder-sub',
  };

  const verified = await authenticateBidder(
    { authorization: 'Bearer local-test-bidder-token' },
    { env, verifier: verifierThatReturns(testBidderPrincipal()) },
  );
  assert.equal(verified.cognitoSub, 'verified-bidder-sub');
  assert.deepEqual(warnings, []);

  const bypassed = await authenticateBidder(
    { authorization: 'Bearer local-test-bidder-token' },
    { env: { ...env, ENABLE_TEST_AUTH_BYPASS: '1' }, verifier: verifierThatThrows() },
  );
  assert.equal(bypassed.cognitoSub, 'local-test-bidder-sub');
  assert.deepEqual(
    warnings.map((warning) => JSON.parse(warning)),
    [
      {
        action: 'test_auth_bypass_used',
        auth_subject: 'bidder',
        environment: 'test',
      },
    ],
  );
  assert.equal(warnings.join('').includes('local-test-bidder-token'), false);
});

test('bidder auth does not honor local/test bearer fixture outside local and test environments', async () => {
  const verifier = verifierThatReturns({
    clientId: 'bidder-client-id',
    cognitoSub: 'verified-bidder-sub',
    provider: 'cognito',
    tokenUse: 'access',
    userPoolId: 'us-east-1_bidderPool',
  });

  const principal = await authenticateBidder(
    { authorization: 'Bearer local-test-bidder-token' },
    {
      env: {
        ...baseEnv,
        APP_ENV: 'dev',
        BIDDER_AUTH_TEST_BEARER_TOKEN: 'local-test-bidder-token',
      },
      verifier,
    },
  );

  assert.equal(principal.cognitoSub, 'verified-bidder-sub');
});

test('bidder auth uses deployed bidder Cognito config and returns normalized principal', async () => {
  let seenToken = '';
  let seenConfig: BidderAuthConfig | undefined;
  const verifier: BidderJwtVerifier = {
    async verify(token, config) {
      seenToken = token;
      seenConfig = config;

      return {
        clientId: config.appClientId,
        cognitoSub: 'cognito-bidder-sub-123',
        email: 'bidder@example.test',
        provider: 'cognito',
        tokenUse: 'access',
        userPoolId: config.userPoolId,
      };
    },
  };

  const principal = await authenticateBidder(
    { authorization: 'Bearer valid.jwt.token' },
    { env: { ...baseEnv, APP_ENV: 'dev' }, verifier },
  );

  assert.equal(seenToken, 'valid.jwt.token');
  assert.deepEqual(seenConfig, {
    appClientId: 'bidder-client-id',
    appEnv: 'dev',
    hostedUiBaseUrl: undefined,
    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderPool',
    userPoolId: 'us-east-1_bidderPool',
  });
  assert.deepEqual(principal, {
    clientId: 'bidder-client-id',
    cognitoSub: 'cognito-bidder-sub-123',
    email: 'bidder@example.test',
    provider: 'cognito',
    tokenUse: 'access',
    userPoolId: 'us-east-1_bidderPool',
  });
});

test('bidder auth rejects invalid tokens with stable safe error responses', async () => {
  await assert.rejects(
    authenticateBidder(
      { authorization: 'Bearer expired.jwt.token' },
      {
        env: { ...baseEnv, APP_ENV: 'dev' },
        verifier: verifierThatRejects('bidder_auth_expired'),
      },
    ),
    /bidder_auth_expired/,
  );

  const failure = bidderAuthErrorResponse(
    new BidderAuthError('bidder_auth_wrong_client'),
    'request-1',
  );

  assert.deepEqual(failure, {
    body: {
      error: 'bidder_auth_wrong_client',
      request_id: 'request-1',
    },
    statusCode: 401,
  });
});

test('bidder Cognito verifier validates RS256 JWTs against issuer JWKS and client claims', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const publicJwk = publicKey.export({ format: 'jwk' });
  const kid = 'bidder-test-key';
  const now = Math.floor(Date.now() / 1000);
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderVerifier';
  const token = signedJwt(
    {
      alg: 'RS256',
      kid,
      typ: 'JWT',
    },
    {
      client_id: 'bidder-client-id',
      exp: now + 300,
      iss: issuer,
      sub: 'real-bidder-verifier-sub',
      token_use: 'access',
      username: 'bidder-user-a',
    },
    privateKey,
  );

  globalThis.fetch = async (url) => {
    assert.equal(String(url), `${issuer}/.well-known/jwks.json`);

    return new Response(
      JSON.stringify({
        keys: [{ ...publicJwk, kid }],
      }),
      {
        headers: { 'content-type': 'application/json' },
        status: 200,
      },
    );
  };

  const principal = await bidderCognitoJwtVerifier.verify(token, {
    appClientId: 'bidder-client-id',
    appEnv: 'dev',
    issuer,
    userPoolId: 'us-east-1_bidderVerifier',
  });

  assert.deepEqual(principal, {
    clientId: 'bidder-client-id',
    cognitoSub: 'real-bidder-verifier-sub',
    email: undefined,
    provider: 'cognito',
    tokenUse: 'access',
    userPoolId: 'us-east-1_bidderVerifier',
    username: 'bidder-user-a',
  });
});

test('bidder Cognito verifier reuses fresh cached JWKS for matching kid', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const publicJwk = publicKey.export({ format: 'jwk' });
  const kid = 'bidder-cache-key';
  const now = Math.floor(Date.now() / 1000);
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderCache';
  const token = signedJwt(
    { alg: 'RS256', kid, typ: 'JWT' },
    {
      client_id: 'bidder-client-id',
      exp: now + 300,
      iss: issuer,
      sub: 'cached-bidder-sub',
      token_use: 'access',
    },
    privateKey,
  );
  let fetchCount = 0;

  globalThis.fetch = async (url) => {
    fetchCount += 1;
    assert.equal(String(url), `${issuer}/.well-known/jwks.json`);

    return jwksResponse([{ ...publicJwk, kid }]);
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const principal = await bidderCognitoJwtVerifier.verify(token, {
      appClientId: 'bidder-client-id',
      appEnv: 'dev',
      issuer,
      userPoolId: 'us-east-1_bidderCache',
    });

    assert.equal(principal.cognitoSub, 'cached-bidder-sub');
  }

  assert.equal(fetchCount, 1);
});

test('bidder Cognito verifier refreshes JWKS once when cached keys miss token kid', async () => {
  const oldKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const newKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const oldJwk = oldKey.publicKey.export({ format: 'jwk' });
  const newJwk = newKey.publicKey.export({ format: 'jwk' });
  const now = Math.floor(Date.now() / 1000);
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderRotated';
  const oldToken = signedJwt(
    { alg: 'RS256', kid: 'bidder-old-key', typ: 'JWT' },
    {
      client_id: 'bidder-client-id',
      exp: now + 300,
      iss: issuer,
      sub: 'old-key-bidder-sub',
      token_use: 'access',
    },
    oldKey.privateKey,
  );
  const newToken = signedJwt(
    { alg: 'RS256', kid: 'bidder-new-key', typ: 'JWT' },
    {
      client_id: 'bidder-client-id',
      exp: now + 300,
      iss: issuer,
      sub: 'new-key-bidder-sub',
      token_use: 'access',
    },
    newKey.privateKey,
  );
  const responses = [
    [{ ...oldJwk, kid: 'bidder-old-key' }],
    [{ ...newJwk, kid: 'bidder-new-key' }],
  ];
  let fetchCount = 0;

  globalThis.fetch = async (url) => {
    assert.equal(String(url), `${issuer}/.well-known/jwks.json`);
    const keys = responses[fetchCount];
    fetchCount += 1;

    return jwksResponse(keys);
  };

  await bidderCognitoJwtVerifier.verify(oldToken, {
    appClientId: 'bidder-client-id',
    appEnv: 'dev',
    issuer,
    userPoolId: 'us-east-1_bidderRotated',
  });

  const principal = await bidderCognitoJwtVerifier.verify(newToken, {
    appClientId: 'bidder-client-id',
    appEnv: 'dev',
    issuer,
    userPoolId: 'us-east-1_bidderRotated',
  });

  assert.equal(principal.cognitoSub, 'new-key-bidder-sub');
  assert.equal(fetchCount, 2);
});

test('bidder Cognito verifier refreshes JWKS after cache TTL expires', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const publicJwk = publicKey.export({ format: 'jwk' });
  const kid = 'bidder-ttl-key';
  const now = Math.floor(Date.now() / 1000);
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderTtl';
  const token = signedJwt(
    { alg: 'RS256', kid, typ: 'JWT' },
    {
      client_id: 'bidder-client-id',
      exp: now + 300,
      iss: issuer,
      sub: 'ttl-bidder-sub',
      token_use: 'access',
    },
    privateKey,
  );
  let currentTimeMs = 1_000;
  let fetchCount = 0;

  Date.now = () => currentTimeMs;
  globalThis.fetch = async (url) => {
    fetchCount += 1;
    assert.equal(String(url), `${issuer}/.well-known/jwks.json`);

    return jwksResponse([{ ...publicJwk, kid }]);
  };

  await bidderCognitoJwtVerifier.verify(token, {
    appClientId: 'bidder-client-id',
    appEnv: 'dev',
    issuer,
    userPoolId: 'us-east-1_bidderTtl',
  });

  currentTimeMs += 60 * 60 * 1000 + 1;

  await bidderCognitoJwtVerifier.verify(token, {
    appClientId: 'bidder-client-id',
    appEnv: 'dev',
    issuer,
    userPoolId: 'us-east-1_bidderTtl',
  });

  assert.equal(fetchCount, 2);
});

test('bidder Cognito verifier fails closed when JWKS retrieval times out', async () => {
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderTimeout';
  globalThis.fetch = async (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    });

  // AbortSignal.timeout() uses an unref'd timer. Keep the test process alive until it fires.
  const keepAlive = setTimeout(() => undefined, 2_500);
  try {
    await assert.rejects(
      bidderCognitoJwtVerifier.verify(
        'eyJhbGciOiJSUzI1NiIsImtpZCI6InRpbWVvdXQta2V5In0.eyJzdWIiOiJiaWRkZXIifQ.signature',
        {
          appClientId: 'bidder-client-id',
          appEnv: 'dev',
          issuer,
          userPoolId: 'us-east-1_bidderTimeout',
        },
      ),
      /bidder_auth_invalid/,
    );
  } finally {
    clearTimeout(keepAlive);
  }
});

test('bidder Cognito verifier rejects wrong issuer and wrong client claims', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const publicJwk = publicKey.export({ format: 'jwk' });
  const kid = 'bidder-claims-key';
  const now = Math.floor(Date.now() / 1000);
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_bidderClaims';

  globalThis.fetch = async (url) => {
    assert.equal(String(url), `${issuer}/.well-known/jwks.json`);

    return new Response(
      JSON.stringify({
        keys: [{ ...publicJwk, kid }],
      }),
      {
        headers: { 'content-type': 'application/json' },
        status: 200,
      },
    );
  };

  await assert.rejects(
    bidderCognitoJwtVerifier.verify(
      signedJwt(
        { alg: 'RS256', kid, typ: 'JWT' },
        {
          client_id: 'bidder-client-id',
          exp: now + 300,
          iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_wrongPool',
          sub: 'wrong-issuer-sub',
          token_use: 'access',
        },
        privateKey,
      ),
      {
        appClientId: 'bidder-client-id',
        appEnv: 'dev',
        issuer,
        userPoolId: 'us-east-1_bidderClaims',
      },
    ),
    /bidder_auth_wrong_issuer/,
  );

  await assert.rejects(
    bidderCognitoJwtVerifier.verify(
      signedJwt(
        { alg: 'RS256', kid, typ: 'JWT' },
        {
          client_id: 'other-client-id',
          exp: now + 300,
          iss: issuer,
          sub: 'wrong-client-sub',
          token_use: 'access',
        },
        privateKey,
      ),
      {
        appClientId: 'bidder-client-id',
        appEnv: 'dev',
        issuer,
        userPoolId: 'us-east-1_bidderClaims',
      },
    ),
    /bidder_auth_wrong_client/,
  );
});

function verifierThatThrows(): BidderJwtVerifier {
  return {
    async verify() {
      throw new Error('Verifier should not be called for local/test fixture.');
    },
  };
}

function verifierThatRejects(code: string): BidderJwtVerifier {
  return {
    async verify() {
      throw new BidderAuthError(code);
    },
  };
}

function verifierThatReturns(
  principal: Awaited<ReturnType<BidderJwtVerifier['verify']>>,
): BidderJwtVerifier {
  return {
    async verify() {
      return principal;
    },
  };
}

function testBidderPrincipal() {
  return {
    clientId: 'bidder-client-id',
    cognitoSub: 'verified-bidder-sub',
    provider: 'cognito' as const,
    tokenUse: 'access' as const,
    userPoolId: 'us-east-1_bidderPool',
  };
}

function signedJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: KeyObject,
): string {
  const encodedHeader = base64UrlJson(header);
  const encodedPayload = base64UrlJson(payload);
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');

  return `${signingInput}.${signature}`;
}

function base64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function jwksResponse(keys: Record<string, unknown>[]): Response {
  return new Response(JSON.stringify({ keys }), {
    headers: { 'content-type': 'application/json' },
    status: 200,
  });
}
