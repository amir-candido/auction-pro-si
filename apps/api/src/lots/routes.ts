import express from 'express';
import type { JWTVerifyGetKey } from 'jose';
import type { Pool } from 'pg';
import { authenticate } from '../auth/authenticate.ts';
import { withIdentity } from '../db/identity-transaction.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type LotRoutesConfig = {
  staffPool: Pool;
  issuer: string;
  clientId: string;
  getKey: JWTVerifyGetKey;
};

function validDetails(data: Record<string, unknown>) {
  const amount = (value: unknown, positive: boolean) =>
    typeof value === 'string' &&
    /^(0|[1-9][0-9]*)$/.test(value) &&
    value.length <= 19 &&
    BigInt(value) <= 9223372036854775807n &&
    (!positive || BigInt(value) > 0n);
  return (
    typeof data.title === 'string' &&
    !!data.title.trim() &&
    (data.description === null || typeof data.description === 'string') &&
    amount(data.openingBidCents, false) &&
    amount(data.incrementCents, true)
  );
}

export function lotRoutes(config: LotRoutesConfig) {
  const router = express.Router();
  router.use('/staff/auctions/:id/lots', express.json({ limit: '64kb' }), authenticate(config));
  router.get('/staff/auctions/:id/lots', async (req, res) => {
    if (typeof req.params.id !== 'string' || !uuid.test(req.params.id)) {
      res.sendStatus(400);
      return;
    }
    try {
      const rows = await withIdentity(
        config.staffPool,
        { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
        'write',
        async (client) =>
          (
            await client.query(
              `SELECT id, number, version, title, description,
          opening_bid_cents AS "openingBidCents", increment_cents AS "incrementCents"
          FROM auction_app.list_draft_lots($1)`,
              [req.params.id],
            )
          ).rows,
      );
      res.json(rows);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.sendStatus(403);
        return;
      }
      if (code === '40001') {
        res.status(409).json({ error: 'Draft unavailable' });
        return;
      }
      console.error(JSON.stringify({ event: 'draft_lot_operation_failed' }));
      res.sendStatus(503);
    }
  });
  router.post('/staff/auctions/:id/lots', async (req, res) => {
    const body: unknown = req.body;
    if (
      typeof req.params.id !== 'string' ||
      !uuid.test(req.params.id) ||
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body)
    ) {
      res.sendStatus(400);
      return;
    }
    const data = body as Record<string, unknown>;
    const keys = Object.keys(data).sort().join(',');
    if (keys !== 'description,incrementCents,openingBidCents,title' || !validDetails(data)) {
      res.sendStatus(400);
      return;
    }
    try {
      const row = await withIdentity(
        config.staffPool,
        { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
        'write',
        async (client) =>
          (
            await client.query('SELECT * FROM auction_app.create_draft_lot($1, $2, $3, $4, $5)', [
              req.params.id,
              data.title,
              data.description,
              data.openingBidCents,
              data.incrementCents,
            ])
          ).rows[0],
      );
      res.status(201).json(row);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.sendStatus(403);
        return;
      }
      if (code === '40001') {
        res.status(409).json({ error: 'Draft unavailable' });
        return;
      }
      if (code?.startsWith('22') || code === '23514') {
        res.sendStatus(400);
        return;
      }
      console.error(JSON.stringify({ event: 'draft_lot_operation_failed' }));
      res.sendStatus(503);
    }
  });
  router.put('/staff/auctions/:id/lots/:lotId', async (req, res) => {
    const body: unknown = req.body;
    if (
      typeof req.params.id !== 'string' ||
      !uuid.test(req.params.id) ||
      typeof req.params.lotId !== 'string' ||
      !uuid.test(req.params.lotId) ||
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body)
    ) {
      res.sendStatus(400);
      return;
    }
    const data = body as Record<string, unknown>;
    if (
      Object.keys(data).sort().join(',') !==
        'description,incrementCents,openingBidCents,title,version' ||
      !Number.isInteger(data.version) ||
      (data.version as number) < 1 ||
      (data.version as number) > 2147483647 ||
      !validDetails(data)
    ) {
      res.sendStatus(400);
      return;
    }
    try {
      await withIdentity(
        config.staffPool,
        { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
        'write',
        async (client) => {
          await client.query('SELECT auction_app.edit_draft_lot($1, $2, $3, $4, $5, $6, $7)', [
            req.params.id,
            req.params.lotId,
            data.version,
            data.title,
            data.description,
            data.openingBidCents,
            data.incrementCents,
          ]);
        },
      );
      res.json({ version: (data.version as number) + 1 });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.sendStatus(403);
        return;
      }
      if (code === '40001') {
        res.status(409).json({ error: 'Lot changed or unavailable' });
        return;
      }
      if (code?.startsWith('22') || code === '23514') {
        res.sendStatus(400);
        return;
      }
      console.error(JSON.stringify({ event: 'draft_lot_operation_failed' }));
      res.sendStatus(503);
    }
  });
  return router;
}
