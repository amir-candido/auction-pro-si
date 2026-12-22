import express from 'express';
import { randomUUID } from 'node:crypto';
import { authenticate } from '../auth/authenticate.ts';
import { withIdentity } from '../db/identity-transaction.ts';
import { parseImage } from '../image-validation.ts';
import type { AuctionRoutesConfig } from './routes.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function auctionImageRoutes(config: AuctionRoutesConfig) {
  const router = express.Router();
  const staffPath = '/staff/auctions/:id/featured-image';
  const publicPath = '/auctions/:id/featured-image';
  const identity = (subject: string) => ({ provider: 'cognito' as const, pool: config.issuer, subject });
  async function discard(key: string | null) {
    if (!key || !config.imageStorage) return;
    try { await config.imageStorage.remove(key); }
    catch { console.error(JSON.stringify({ event: 'auction_image_cleanup_failed' })); }
  }
  async function sendImage(res: express.Response, row: { featured_image_key: string | null; featured_image_type: string | null } | undefined) {
    if (!row?.featured_image_key || !row.featured_image_type) { res.sendStatus(404); return; }
    if (!config.imageStorage) { res.sendStatus(503); return; }
    const bytes = await config.imageStorage.get(row.featured_image_key);
    if (!bytes) { res.sendStatus(404); return; }
    res.set('Content-Type', row.featured_image_type).set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff').send(bytes);
  }
  router.get(publicPath, async (req, res) => {
    if (!uuid.test(req.params.id)) { res.sendStatus(404); return; }
    try {
      const result = await config.publicPool.query('SELECT featured_image_key, featured_image_type FROM auction_app.auction WHERE id = $1', [req.params.id]);
      await sendImage(res, result.rows[0]);
    } catch { res.sendStatus(503); }
  });
  router.use(staffPath, authenticate(config));
  router.get(staffPath, async (req, res) => {
    if (!uuid.test(req.params.id)) { res.sendStatus(404); return; }
    try {
      const row = await withIdentity(config.staffPool, identity(res.locals.subject), 'read', async (client) => {
        if (!(await client.query('SELECT account_id FROM auction_app.staff_account')).rowCount) {
          const error = new Error('denied') as Error & { code: string }; error.code = '42501'; throw error;
        }
        return (await client.query('SELECT featured_image_key, featured_image_type FROM auction_app.auction WHERE id = $1', [req.params.id])).rows[0];
      });
      await sendImage(res, row);
    } catch (error) { res.sendStatus((error as { code?: string }).code === '42501' ? 403 : 503); }
  });
  router.use(staffPath, express.json({ limit: '3mb' }));
  router.put(staffPath, async (req, res) => {
    if (!uuid.test(req.params.id) || !Number.isInteger(req.body?.version) || req.body.version < 0 || Object.keys(req.body).sort().join(',') !== 'image,version') { res.sendStatus(400); return; }
    const image = parseImage(req.body.image);
    if (!image) { res.sendStatus(400); return; }
    if (!config.imageStorage) { res.sendStatus(503); return; }
    let key: string | undefined;
    try {
      // Check current staff access before writing bytes; the mutation checks it again.
      await withIdentity(config.staffPool, identity(res.locals.subject), 'read', async (client) => {
        if (!(await client.query('SELECT account_id FROM auction_app.staff_account')).rowCount) {
          const error = new Error('denied') as Error & { code: string }; error.code = '42501'; throw error;
        }
      });
      key = randomUUID();
      await config.imageStorage.put(key, image.bytes);
      const result = await withIdentity(config.staffPool, identity(res.locals.subject), 'write', (client) => client.query(
        'SELECT * FROM auction_app.set_auction_featured_image($1, $2, $3, $4)', [req.params.id, req.body.version, key, image.type],
      ));
      await discard(result.rows[0].previous_key);
      res.json({ version: result.rows[0].new_version });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (key && (code === '42501' || code === '40001')) await discard(key);
      res.sendStatus(code === '42501' ? 403 : code === '40001' ? 409 : 503);
    }
  });
  router.delete(staffPath, async (req, res) => {
    if (!uuid.test(req.params.id) || !Number.isInteger(req.body?.version) || req.body.version < 0 || Object.keys(req.body).join(',') !== 'version') { res.sendStatus(400); return; }
    try {
      const result = await withIdentity(config.staffPool, identity(res.locals.subject), 'write', (client) => client.query(
        'SELECT * FROM auction_app.set_auction_featured_image($1, $2, NULL, NULL)', [req.params.id, req.body.version],
      ));
      await discard(result.rows[0].previous_key);
      res.json({ version: result.rows[0].new_version });
    } catch (error) {
      const code = (error as { code?: string }).code;
      res.sendStatus(code === '42501' ? 403 : code === '40001' ? 409 : 503);
    }
  });
  return router;
}
