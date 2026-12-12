import express from 'express';
import type { JWTVerifyGetKey } from 'jose';
import { authenticate } from '../auth/authenticate.ts';
import { withIdentity } from '../db/identity-transaction.ts';
import * as auctions from './queries.ts';
import { parsePublish, parseSave } from './contract.ts';
import type { Pool, PoolClient } from 'pg';

export type PublicationConfig = {
  staffPool: Pool;
  publicPool: Pool;
  issuer: string;
  clientId: string;
  getKey: JWTVerifyGetKey;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function publicationRoutes(config: PublicationConfig) {
  const router = express.Router();
  router.get('/auctions', async (_req, res) => {
    try {
      res.json(await auctions.listPublic(config.publicPool));
    } catch {
      console.error(JSON.stringify({ event: 'public_auction_read_failed' }));
      res.sendStatus(503);
    }
  });
  router.get('/auctions/:id', async (req, res) => {
    if (typeof req.params.id !== 'string' || !uuid.test(req.params.id)) {
      res.sendStatus(404);
      return;
    }
    try {
      const auction = await auctions.readPublic(config.publicPool, req.params.id);
      if (!auction) {
        res.sendStatus(404);
        return;
      }
      res.json(auction);
    } catch {
      console.error(JSON.stringify({ event: 'public_auction_read_failed' }));
      res.sendStatus(503);
    }
  });
  router.use('/staff/auctions', express.json({ limit: '64kb' }), authenticate(config));
  const operation =
    (action: (client: PoolClient, req: express.Request) => Promise<unknown>, status = 200) =>
    async (req: express.Request, res: express.Response) => {
      try {
        const result = await withIdentity(
          config.staffPool,
          { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
          'write',
          (client) => action(client, req),
        );
        res.status(status).json(result);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === '42501') {
          res.sendStatus(403);
          return;
        }
        if (code === '40001') {
          res.status(409).json({ error: 'Auction changed or is unavailable' });
          return;
        }
        if (code?.startsWith('22') || code === '23514') {
          res.status(400).json({
            code: 'invalid_publication_details',
            error: 'Publication details are incomplete or invalid',
          });
          return;
        }
        console.error(JSON.stringify({ event: 'publication_operation_failed' }));
        res.sendStatus(503);
      }
    };
  router.get(
    '/staff/auctions',
    operation((client) => auctions.listStaff(client)),
  );
  router.post(
    '/staff/auctions',
    operation(async (client, req) => {
      if (
        req.body === undefined ||
        (req.body && !Array.isArray(req.body) && Object.keys(req.body).length === 0)
      )
        return auctions.createDraft(client);
      const body = parseSave(req.body);
      const { id } = await auctions.createDraft(client);
      const { version } = await auctions.saveDraft(client, id, body.version, body);
      return { id, version };
    }, 201),
  );
  router.put(
    '/staff/auctions/:id',
    operation(async (client, req) => {
      if (typeof req.params.id !== 'string' || !uuid.test(req.params.id)) {
        const e = new Error('invalid') as Error & { code: string };
        e.code = '22023';
        throw e;
      }
      const body = parseSave(req.body);
      return auctions.saveDraft(client, req.params.id, body.version, body);
    }),
  );
  router.delete(
    '/staff/auctions/:id',
    operation(async (client, req) => {
      if (typeof req.params.id !== 'string' || !uuid.test(req.params.id)) {
        const e = new Error('invalid') as Error & { code: string };
        e.code = '22023';
        throw e;
      }
      return auctions.deleteDraft(client, req.params.id, parsePublish(req.body).version);
    }),
  );
  router.post(
    '/staff/auctions/:id/publish',
    operation(async (client, req) => {
      if (typeof req.params.id !== 'string' || !uuid.test(req.params.id)) {
        const e = new Error('invalid') as Error & { code: string };
        e.code = '22023';
        throw e;
      }
      const body = parsePublish(req.body);
      return auctions.publishDraft(client, req.params.id, body.version);
    }),
  );
  return router;
}
