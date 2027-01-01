import express from 'express';
import type { JWTVerifyGetKey } from 'jose';
import { authenticate } from '../auth/authenticate.ts';
import { withIdentity } from '../db/identity-transaction.ts';
import * as auctions from './queries.ts';
import { parsePublish, parseSave } from './contract.ts';
import type { Pool, PoolClient } from 'pg';
import type { ImageStorage } from '../image-storage.ts';

export type AuctionRoutesConfig = {
  staffPool: Pool;
  publicPool: Pool;
  issuer: string;
  clientId: string;
  getKey: JWTVerifyGetKey;
  imageStorage?: ImageStorage;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function auctionRoutes(config: AuctionRoutesConfig) {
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
    <T>(action: (client: PoolClient, req: express.Request) => Promise<T>, status = 200,
      finish?: (result: T) => Promise<unknown>) =>
    async (req: express.Request, res: express.Response) => {
      try {
        const result = await withIdentity(
          config.staffPool,
          { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
          'write',
          (client) => action(client, req),
        );
        res.status(status).json(finish ? await finish(result) : result);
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
      const body = parseSave(req.body, true);
      if (body.defaultOpeningBidCents === null || body.defaultBidIncrementCents === null) {
        const e = new Error('defaults required') as Error & { code: string };
        e.code = '22023';
        throw e;
      }
      const { id } = await auctions.createDraft(client, body.currency);
      const { version } = await auctions.saveAuction(client, id, body.version, body);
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
      return auctions.saveAuction(client, req.params.id, body.version, body);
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
      const version = parsePublish(req.body).version;
      const result = await client.query('SELECT auction_app.delete_draft_with_images($1, $2) AS image_keys', [req.params.id, version]);
      return { imageKeys: result.rows[0].image_keys as string[] };
    }, 200, async (result: { imageKeys: string[] }) => {
      for (const key of result.imageKeys) {
        try { await config.imageStorage?.remove(key); }
        catch { console.error(JSON.stringify({ event: 'auction_image_cleanup_failed' })); }
      }
      return { deleted: true };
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
