import { createPublicKey, verify as verifySignature, type webcrypto } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import {
  appEnvironment,
  bidderCognitoConfig,
  isLocalOrTestEnvironment,
  type AppEnvironment,
  type ErrorResponse,
  errorResponse,
} from '../../../packages/shared/src/index.ts';

type JwtClaimValue = boolean | number | string | string[] | undefined;

interface JwtClaims {
  aud?: JwtClaimValue;
  client_id?: JwtClaimValue;
  email?: JwtClaimValue;
  exp?: JwtClaimValue;
  iss?: JwtClaimValue;
  nbf?: JwtClaimValue;
  sub?: JwtClaimValue;
  token_use?: JwtClaimValue;
  username?: JwtClaimValue;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface JwksKey extends webcrypto.JsonWebKey {
  kid?: string;
}

interface JwksResponse {
  keys?: JwksKey[];
}

export interface BidderAuthConfig {
  appClientId: string;
  appEnv: AppEnvironment;
  issuer: string;
  userPoolId: string;
}

export interface BidderPrincipal {
  clientId: string;
  cognitoSub: string;
  email?: string;
  provider: 'cognito';
  tokenUse: 'access' | 'id';
  userPoolId: string;
  username?: string;
}

export interface BidderJwtVerifier {
  verify(token: string, config: BidderAuthConfig): Promise<BidderPrincipal>;
}

export interface AuthenticateBidderOptions {
  env?: NodeJS.ProcessEnv;
  verifier?: BidderJwtVerifier;
}

export class BidderAuthError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode = 401) {
    super(code);
    this.name = 'BidderAuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const bearerPattern = /^Bearer ([A-Za-z0-9._~+/=-]+)$/;
const clockSkewSeconds = 60;
const jwksFetchTimeoutMs = 2_000;
const jwksCacheTtlMs = 60 * 60 * 1000;
const jwksCache = new Map<string, { fetchedAt: number; keys: JwksKey[] }>();

export async function authenticateBidder(
  headers: IncomingHttpHeaders,
  options: AuthenticateBidderOptions = {},
): Promise<BidderPrincipal> {
  const env = options.env || process.env;
  const token = bidderBearerTokenFromHeaders(headers);
  const appEnv = appEnvironment(env);

  if (
    isLocalOrTestEnvironment(appEnv) &&
    env.ENABLE_TEST_AUTH_BYPASS === '1' &&
    token === env.BIDDER_AUTH_TEST_BEARER_TOKEN
  ) {
    logTestAuthBypassUsed('bidder', appEnv);
    return testBidderPrincipal(env, appEnv);
  }

  const verifier = options.verifier || bidderCognitoJwtVerifier;
  return verifier.verify(token, bidderCognitoConfig(env));
}

export function bidderBearerTokenFromHeaders(headers: IncomingHttpHeaders): string {
  const header = headers.authorization;

  if (!header) {
    throw new BidderAuthError('bidder_auth_missing');
  }

  if (Array.isArray(header)) {
    throw new BidderAuthError('bidder_auth_malformed');
  }

  const match = bearerPattern.exec(header.trim());

  if (!match) {
    throw new BidderAuthError('bidder_auth_malformed');
  }

  return match[1];
}

export function bidderAuthErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof BidderAuthError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('bidder_auth_invalid', requestId),
    statusCode: 401,
  };
}

export function bidderAuthErrorCode(error: unknown): string {
  return error instanceof BidderAuthError ? error.code : 'bidder_auth_invalid';
}

function testBidderPrincipal(env: NodeJS.ProcessEnv, appEnv: AppEnvironment): BidderPrincipal {
  if (!env.BIDDER_AUTH_TEST_BEARER_TOKEN) {
    throw new BidderAuthError('bidder_auth_test_disabled');
  }

  return {
    clientId: env.BIDDER_COGNITO_APP_CLIENT_ID || 'local-bidder-app-client-id',
    cognitoSub: env.BIDDER_AUTH_TEST_COGNITO_SUB || 'local-test-bidder-sub',
    email: env.BIDDER_AUTH_TEST_EMAIL,
    provider: 'cognito',
    tokenUse: 'access',
    userPoolId: env.BIDDER_COGNITO_USER_POOL_ID || `local-${appEnv}-bidder-user-pool-id`,
    username: env.BIDDER_AUTH_TEST_USERNAME,
  };
}

export const bidderCognitoJwtVerifier: BidderJwtVerifier = {
  async verify(token, config) {
    const { header, payload, signingInput, signature } = decodeJwt(token);

    if (header.alg !== 'RS256' || !header.kid) {
      throw new BidderAuthError('bidder_auth_invalid');
    }

    const jwk = await jwkForToken(config.issuer, header.kid);
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const validSignature = verifySignature(
      'RSA-SHA256',
      Buffer.from(signingInput),
      publicKey,
      signature,
    );

    if (!validSignature) {
      throw new BidderAuthError('bidder_auth_invalid');
    }

    return principalFromVerifiedClaims(payload, config);
  },
};

function decodeJwt(token: string): {
  header: JwtHeader;
  payload: JwtClaims;
  signature: Buffer;
  signingInput: string;
} {
  const parts = token.split('.');

  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new BidderAuthError('bidder_auth_malformed');
  }

  try {
    return {
      header: JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as JwtHeader,
      payload: JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as JwtClaims,
      signature: Buffer.from(parts[2], 'base64url'),
      signingInput: `${parts[0]}.${parts[1]}`,
    };
  } catch {
    throw new BidderAuthError('bidder_auth_malformed');
  }
}

async function jwkForToken(issuer: string, kid: string): Promise<JwksKey> {
  const cached = jwksCache.get(issuer);
  const cacheFresh = cached && Date.now() - cached.fetchedAt < jwksCacheTtlMs;
  let keys = cacheFresh ? cached.keys : await fetchJwks(issuer);
  let jwk = keys.find((key) => key.kid === kid);

  if (!jwk && cacheFresh) {
    keys = await fetchJwks(issuer);
    jwk = keys.find((key) => key.kid === kid);
  }

  if (!jwk) {
    throw new BidderAuthError('bidder_auth_invalid');
  }

  return jwk;
}

async function fetchJwks(issuer: string): Promise<JwksKey[]> {
  const url = `${issuer.replace(/\/$/, '')}/.well-known/jwks.json`;
  let response: Response;

  try {
    response = await fetch(url, { signal: AbortSignal.timeout(jwksFetchTimeoutMs) });
  } catch {
    throw new BidderAuthError('bidder_auth_invalid');
  }

  if (!response.ok) {
    throw new BidderAuthError('bidder_auth_invalid');
  }

  const body = (await response.json()) as JwksResponse;
  const keys = Array.isArray(body.keys) ? body.keys : [];

  jwksCache.set(issuer, { fetchedAt: Date.now(), keys });
  return keys;
}

function logTestAuthBypassUsed(subject: 'bidder', environment: AppEnvironment): void {
  console.warn(
    JSON.stringify({
      action: 'test_auth_bypass_used',
      auth_subject: subject,
      environment,
    }),
  );
}

function principalFromVerifiedClaims(claims: JwtClaims, config: BidderAuthConfig): BidderPrincipal {
  const issuer = stringClaim(claims.iss);
  const subject = stringClaim(claims.sub);
  const tokenUse = stringClaim(claims.token_use);

  if (issuer !== config.issuer) {
    throw new BidderAuthError('bidder_auth_wrong_issuer');
  }

  validateTimeClaims(claims);

  if (!subject) {
    throw new BidderAuthError('bidder_auth_invalid');
  }

  if (tokenUse === 'access') {
    const clientId = stringClaim(claims.client_id);

    if (clientId !== config.appClientId) {
      throw new BidderAuthError('bidder_auth_wrong_client');
    }

    return {
      clientId,
      cognitoSub: subject,
      email: stringClaim(claims.email),
      provider: 'cognito',
      tokenUse,
      userPoolId: config.userPoolId,
      username: stringClaim(claims.username),
    };
  }

  if (tokenUse === 'id') {
    const audience = audienceClaim(claims.aud);

    if (audience !== config.appClientId) {
      throw new BidderAuthError('bidder_auth_wrong_client');
    }

    return {
      clientId: audience,
      cognitoSub: subject,
      email: stringClaim(claims.email),
      provider: 'cognito',
      tokenUse,
      userPoolId: config.userPoolId,
      username: stringClaim(claims.username),
    };
  }

  throw new BidderAuthError('bidder_auth_wrong_token_use');
}

function validateTimeClaims(claims: JwtClaims): void {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = numberClaim(claims.exp);
  const notBefore = numberClaim(claims.nbf);

  if (!expiresAt || expiresAt + clockSkewSeconds < now) {
    throw new BidderAuthError('bidder_auth_expired');
  }

  if (notBefore && notBefore - clockSkewSeconds > now) {
    throw new BidderAuthError('bidder_auth_invalid');
  }
}

function stringClaim(value: JwtClaimValue): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function numberClaim(value: JwtClaimValue): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function audienceClaim(value: JwtClaimValue): string | undefined {
  if (typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value) && value.length === 1) {
    return value[0];
  }

  return undefined;
}
