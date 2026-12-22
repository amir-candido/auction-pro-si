import express from 'express';
import { randomUUID } from 'node:crypto';
import { authenticate } from '../auth/authenticate.ts';
import { withIdentity } from '../db/identity-transaction.ts';
import { parseImage } from '../image-validation.ts';
import type { ImageStorage } from '../image-storage.ts';
import type { JWTVerifyGetKey } from 'jose';
import type { Pool, PoolClient } from 'pg';

type LotPhotoRoutesConfig = {
  staffPool: Pool;
  issuer: string;
  clientId: string;
  getKey: JWTVerifyGetKey;
  imageStorage?: ImageStorage;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validVersion = (value: unknown) => Number.isInteger(value) && (value as number) > 0 && (value as number) < 2147483647;

export function lotPhotoRoutes(config: LotPhotoRoutesConfig) {
  const router = express.Router();
  const path = '/staff/auctions/:id/lots/:lotId/photos';
  const photoPath = `${path}/:photoId`;
  router.use(path, authenticate(config), express.json({ limit: '3mb' }));
  const valid = (req: express.Request) => typeof req.params.id === 'string' && uuid.test(req.params.id) &&
    typeof req.params.lotId === 'string' && uuid.test(req.params.lotId) &&
    (req.params.photoId === undefined || (typeof req.params.photoId === 'string' && uuid.test(req.params.photoId)));
  const identity = (subject: string) => ({ provider: 'cognito' as const, pool: config.issuer, subject });
  const operation = <T>(subject: string, fn: (client: PoolClient) => Promise<T>) => withIdentity(config.staffPool, identity(subject), 'write', fn);
  const list = (subject: string, auction: string, lot: string) => operation(subject, async (client) =>
    (await client.query('SELECT * FROM auction_app.list_draft_lot_photos($1, $2)', [auction, lot])).rows as Array<{ id: string; image_type: string; ordinal: number }>);
  const fail = (res: express.Response, error: unknown) => {
    const code = (error as { code?: string }).code;
    res.sendStatus(code === '42501' ? 403 : code === '40001' ? 409 : code?.startsWith('22') ? 400 : 503);
  };
  const discard = async (key: string) => {
    try { await config.imageStorage?.remove(key); }
    catch { console.error(JSON.stringify({ event: 'lot_photo_cleanup_failed' })); }
  };
  router.get(path, async (req, res) => {
    if (!valid(req)) { res.sendStatus(400); return; }
    try { res.json(await list(res.locals.subject, req.params.id, req.params.lotId)); } catch (error) { fail(res, error); }
  });
  router.get(photoPath, async (req, res) => {
    if (!valid(req)) { res.sendStatus(400); return; }
    try {
      const rows = await list(res.locals.subject, req.params.id, req.params.lotId);
      const photo = rows.find((row) => row.id === req.params.photoId);
      if (!photo) { res.sendStatus(404); return; }
      if (!config.imageStorage) { res.sendStatus(503); return; }
      const bytes = await config.imageStorage.get(photo.id);
      if (!bytes) { res.sendStatus(404); return; }
      res.set('Content-Type', photo.image_type).set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff').send(bytes);
    } catch (error) { fail(res, error); }
  });
  router.post(path, async (req, res) => {
    if (!valid(req) || !validVersion(req.body?.version) || Object.keys(req.body).sort().join(',') !== 'image,version') { res.sendStatus(400); return; }
    const image = parseImage(req.body.image);
    if (!image) { res.sendStatus(400); return; }
    if (!config.imageStorage) { res.sendStatus(503); return; }
    let key: string | undefined;
    try {
      await list(res.locals.subject, req.params.id, req.params.lotId);
      key = randomUUID();
      await config.imageStorage.put(key, image.bytes);
      const rows = await operation(res.locals.subject, (client) => client.query('SELECT * FROM auction_app.add_draft_lot_photo($1, $2, $3, $4, $5)', [req.params.id, req.params.lotId, req.body.version, key, image.type]));
      res.status(201).json({ id: key, version: rows.rows[0].new_version });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (key && (code === '42501' || code === '40001')) await discard(key);
      fail(res, error);
    }
  });
  router.patch(photoPath, async (req, res) => {
    if (!valid(req) || !validVersion(req.body?.version) || ![-1, 1].includes(req.body?.direction) || Object.keys(req.body).sort().join(',') !== 'direction,version') { res.sendStatus(400); return; }
    try {
      const rows = await operation(res.locals.subject, (client) => client.query('SELECT * FROM auction_app.move_draft_lot_photo($1, $2, $3, $4, $5)', [req.params.id, req.params.lotId, req.body.version, req.params.photoId, req.body.direction]));
      res.json({ version: rows.rows[0].new_version });
    } catch (error) { fail(res, error); }
  });
  router.delete(photoPath, async (req, res) => {
    if (!valid(req) || !validVersion(req.body?.version) || Object.keys(req.body).join(',') !== 'version') { res.sendStatus(400); return; }
    try {
      const rows = await operation(res.locals.subject, (client) => client.query('SELECT * FROM auction_app.remove_draft_lot_photo($1, $2, $3, $4)', [req.params.id, req.params.lotId, req.body.version, req.params.photoId]));
      await discard(req.params.photoId);
      res.json({ version: rows.rows[0].new_version });
    } catch (error) { fail(res, error); }
  });
  return router;
}
