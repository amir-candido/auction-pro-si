import express from 'express';
import { errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Pool } from 'pg';
import { readRegistration } from '../db/registration-read.ts';

export type AppConfig = {
  pool: Pool;
  issuer: string;
  clientId: string;
  getKey: JWTVerifyGetKey;
  trustedHosts: readonly string[];
};

export function registrationRoutes(config: AppConfig) {
  const router = express.Router();
  router.get('/registrations/:id', async (req, res) => {
    const token = /^Bearer ([^\s]+)$/.exec(req.header('authorization') ?? '')?.[1];
    if (!token) {
      res.sendStatus(401);
      return;
    }
    let subject: string;
    try {
      const { payload } = await jwtVerify(token, config.getKey, {
        issuer: config.issuer,
        algorithms: ['RS256'],
        // jose rejects ages greater than this value; 299 excludes the 300-second boundary.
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
      subject = payload.sub;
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
      return;
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
      res.sendStatus(404);
      return;
    }
    try {
      const row = await readRegistration(
        config.pool,
        {
          provider: 'cognito',
          pool: config.issuer,
          subject,
        },
        req.params.id,
      );
      if (!row) {
        res.sendStatus(404);
        return;
      }
      res.json({
        status: row.review_status,
        ...(row.rejection_reason !== null && { rejectionReason: row.rejection_reason }),
        ...(row.missing_requirements !== null && { missingRequirements: row.missing_requirements }),
        ...(row.next_action !== null && { nextAction: row.next_action }),
      });
    } catch {
      console.error(JSON.stringify({ event: 'registration_read_failed' }));
      res.sendStatus(503);
    }
  });
  return router;
}
