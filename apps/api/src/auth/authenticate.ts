import type { RequestHandler } from 'express';
import { errors, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type AuthenticationConfig = {
  issuer: string;
  clientId: string;
  getKey: JWTVerifyGetKey;
};

export function authenticate(config: AuthenticationConfig): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer ([^\s]+)$/.exec(req.header('authorization') ?? '')?.[1];
    if (!token) {
      res.sendStatus(401);
      return;
    }
    try {
      const { payload } = await jwtVerify(token, config.getKey, {
        issuer: config.issuer,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'iat', 'sub'],
        maxTokenAge: 299,
      });
      if (
        payload.token_use !== 'access' ||
        payload.client_id !== config.clientId ||
        typeof payload.sub !== 'string' ||
        !payload.sub.trim()
      ) {
        res.sendStatus(401);
        return;
      }
      res.locals.subject = payload.sub;
      next();
    } catch (error) {
      if (
        error instanceof errors.JWTExpired ||
        error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JWTInvalid ||
        error instanceof errors.JWSInvalid ||
        error instanceof errors.JWSSignatureVerificationFailed ||
        error instanceof errors.JOSENotSupported ||
        error instanceof errors.JWKSNoMatchingKey
      ) {
        res.sendStatus(401);
        return;
      }
      console.error(JSON.stringify({ event: 'authentication_key_unavailable' }));
      res.sendStatus(503);
    }
  };
}
