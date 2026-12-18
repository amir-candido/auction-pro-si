import { createRemoteJWKSet, customFetch, errors, type FetchImplementation } from 'jose';

// Cognito publishes signing keys at this issuer-specific URL. Keys remain cached for ten
// minutes; unknown keys trigger refresh at most once per 30 seconds to limit fetch abuse.
export function createSigningKeyResolver(issuer: string, fetchKeys?: FetchImplementation) {
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
    timeoutDuration: 5000,
    cooldownDuration: 30000,
    cacheMaxAge: 600000,
    ...(fetchKeys && { [customFetch]: fetchKeys }),
  });
  return async (...args: Parameters<typeof jwks>) => {
    const coolingDown = jwks.coolingDown;
    try {
      return await jwks(...args);
    } catch (error) {
      // A newly rotated key may be absent from a still-cooling cache. Treat the
      // key as unavailable until a refresh can resolve it, rather than as invalid.
      if (coolingDown && error instanceof errors.JWKSNoMatchingKey) {
        throw new Error('Signing key unavailable', { cause: error });
      }
      throw error;
    }
  };
}
