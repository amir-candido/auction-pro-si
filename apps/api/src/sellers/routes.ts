import express from 'express';
import { authenticate } from '../auth/authenticate.ts';
import { withIdentity } from '../db/identity-transaction.ts';
import type { JWTVerifyGetKey } from 'jose';
import type { Pool } from 'pg';

type SellerRoutesConfig = { staffPool: Pool; issuer: string; clientId: string; getKey: JWTVerifyGetKey };

const fields = ['name', 'contactPerson', 'email', 'phone', 'mailingAddress', 'notes'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function valid(data: Record<string, unknown> | null) {
  return (
    !!data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    Object.keys(data).length === fields.length &&
    fields.every((key) => key in data) &&
    typeof data.name === 'string' &&
    !!data.name.trim() &&
    fields.slice(1).every((key) => data[key] === null || typeof data[key] === 'string')
  );
}

export function sellerRoutes(config: SellerRoutesConfig) {
  const router = express.Router();
  router.use('/staff/sellers', express.json({ limit: '64kb' }), authenticate(config));
  router.get('/staff/sellers', async (_req, res) => {
    try {
      const rows = await withIdentity(
        config.staffPool,
        { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
        'write',
        async (client) => {
          if (!(await client.query('SELECT account_id FROM auction_app.staff_account')).rowCount) {
            const error = new Error('denied') as Error & { code: string };
            error.code = '42501';
            throw error;
          }
          return (
            await client.query(
              'SELECT id, name, contact_person AS "contactPerson", email, phone, mailing_address AS "mailingAddress", notes FROM auction_app.seller ORDER BY name, id',
            )
          ).rows;
        },
      );
      res.json(rows);
    } catch (error) {
      if ((error as { code?: string }).code === '42501') {
        res.sendStatus(403);
        return;
      }
      console.error(JSON.stringify({ event: 'seller_operation_failed' }));
      res.sendStatus(503);
    }
  });
  router.post('/staff/sellers', async (req, res) => {
    const data = req.body as Record<string, unknown> | null;
    if (!valid(data)) {
      res.sendStatus(400);
      return;
    }
    try {
      const id = await withIdentity(
        config.staffPool,
        { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
        'write',
        async (client) =>
          (
            await client.query('SELECT auction_app.create_seller($1::jsonb) AS id', [
              JSON.stringify(data),
            ])
          ).rows[0].id,
      );
      res.status(201).json({ id });
    } catch (error) {
      if ((error as { code?: string }).code === '42501') {
        res.sendStatus(403);
        return;
      }
      console.error(JSON.stringify({ event: 'seller_operation_failed' }));
      res.sendStatus(503);
    }
  });
  router.put('/staff/sellers/:id', async (req, res) => {
    if (typeof req.params.id !== 'string' || !uuid.test(req.params.id) || !valid(req.body)) {
      res.sendStatus(400);
      return;
    }
    try {
      await withIdentity(
        config.staffPool,
        { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
        'write',
        async (client) => {
          await client.query('SELECT auction_app.edit_seller($1, $2::jsonb)', [
            req.params.id,
            JSON.stringify(req.body),
          ]);
        },
      );
      res.json({ updated: true });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.sendStatus(403);
        return;
      }
      if (code === '40001') {
        res.sendStatus(409);
        return;
      }
      console.error(JSON.stringify({ event: 'seller_operation_failed', code }));
      res.sendStatus(503);
    }
  });
  return router;
}
