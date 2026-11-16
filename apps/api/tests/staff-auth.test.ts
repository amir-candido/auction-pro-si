import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { test } from 'node:test';
import {
  authenticateStaff,
  staffCognitoJwtVerifier,
  type StaffJwtVerifier,
} from '../src/staff-auth.ts';

const originalFetch = globalThis.fetch;
const originalConsoleWarn = console.warn;

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  console.warn = originalConsoleWarn;
});

test('staff auth requires explicit local/test bypass opt-in and emits a secret-free warning', async () => {
  const warnings: string[] = [];
  console.warn = (message: string) => warnings.push(message);
  const verifier: StaffJwtVerifier = {
    async verify() {
      return {
        clientId: 'staff-client-id',
        cognitoSub: 'verified-staff-sub',
        provider: 'cognito',
        tokenUse: 'access',
        userPoolId: 'us-east-1_staffPool',
      };
    },
  };
  const env = {
    APP_ENV: 'test',
    STAFF_AUTH_TEST_BEARER_TOKEN: 'local-test-staff-token',
    STAFF_AUTH_TEST_COGNITO_SUB: 'local-test-staff-sub',
    STAFF_COGNITO_APP_CLIENT_ID: 'staff-client-id',
    STAFF_COGNITO_ISSUER: 'https://example.test/staff',
    STAFF_COGNITO_USER_POOL_ID: 'us-east-1_staffPool',
  };

  assert.equal(
    (await authenticateStaff({ authorization: 'Bearer local-test-staff-token' }, { env, verifier }))
      .cognitoSub,
    'verified-staff-sub',
  );
  assert.equal(
    (
      await authenticateStaff(
        { authorization: 'Bearer local-test-staff-token' },
        { env: { ...env, ENABLE_TEST_AUTH_BYPASS: '1' }, verifier },
      )
    ).cognitoSub,
    'local-test-staff-sub',
  );
  assert.equal(warnings.join('').includes('local-test-staff-token'), false);
  assert.deepEqual(
    warnings.map((warning) => JSON.parse(warning)),
    [{ action: 'test_auth_bypass_used', auth_subject: 'staff', environment: 'test' }],
  );
});

test('staff Cognito verifier fails closed when JWKS retrieval times out', async () => {
  globalThis.fetch = async (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    });

  // The mocked fetch has no socket, and AbortSignal.timeout() does not keep Node alive.
  const keepAlive = setTimeout(() => undefined, 2_500);
  try {
    await assert.rejects(
      staffCognitoJwtVerifier.verify(
        'eyJhbGciOiJSUzI1NiIsImtpZCI6InRpbWVvdXQta2V5In0.eyJzdWIiOiJzdGFmZiJ9.signature',
        {
          appClientId: 'staff-client-id',
          appEnv: 'dev',
          issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staffTimeout',
          userPoolId: 'us-east-1_staffTimeout',
        },
      ),
      /staff_auth_invalid/,
    );
  } finally {
    clearTimeout(keepAlive);
  }
});

test('staff Cognito verifier refreshes JWKS once when cached keys miss token kid', async () => {
  const oldKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const newKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const oldJwk = oldKey.publicKey.export({ format: 'jwk' });
  const newJwk = newKey.publicKey.export({ format: 'jwk' });
  const now = Math.floor(Date.now() / 1000);
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staffRotated';
  const oldToken = signedJwt(
    { alg: 'RS256', kid: 'staff-old-key', typ: 'JWT' },
    {
      client_id: 'staff-client-id',
      exp: now + 300,
      iss: issuer,
      sub: 'old-key-staff-sub',
      token_use: 'access',
    },
    oldKey.privateKey,
  );
  const newToken = signedJwt(
    { alg: 'RS256', kid: 'staff-new-key', typ: 'JWT' },
    {
      client_id: 'staff-client-id',
      exp: now + 300,
      iss: issuer,
      sub: 'new-key-staff-sub',
      token_use: 'access',
    },
    newKey.privateKey,
  );
  const responses = [[{ ...oldJwk, kid: 'staff-old-key' }], [{ ...newJwk, kid: 'staff-new-key' }]];
  let fetchCount = 0;

  globalThis.fetch = async (url) => {
    assert.equal(String(url), `${issuer}/.well-known/jwks.json`);
    const keys = responses[fetchCount];
    fetchCount += 1;

    return jwksResponse(keys);
  };

  await staffCognitoJwtVerifier.verify(oldToken, {
    appClientId: 'staff-client-id',
    appEnv: 'dev',
    issuer,
    userPoolId: 'us-east-1_staffRotated',
  });

  const principal = await staffCognitoJwtVerifier.verify(newToken, {
    appClientId: 'staff-client-id',
    appEnv: 'dev',
    issuer,
    userPoolId: 'us-east-1_staffRotated',
  });

  assert.equal(principal.cognitoSub, 'new-key-staff-sub');
  assert.equal(fetchCount, 2);
});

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
