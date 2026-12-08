import express from 'express';
import { authenticate, type AuthenticationConfig } from '../auth/authenticate.ts';
import type { Pool } from 'pg';
import { readRegistration } from '../db/registration-read.ts';
export type RegistrationDependencies = AuthenticationConfig & {
  pool: Pool;
};

export function registrationRoutes(config: RegistrationDependencies) {
  const router = express.Router();
  router.get<{ id: string }>('/registrations/:id', authenticate(config), async (req, res) => {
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
          subject: res.locals.subject,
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
