// Disposable synthetic browser verification only; never point this at deployed data.
import express from 'express';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.ts';
import { createFixture } from './support.ts';

const fixture = await createFixture();
const admin = await fixture.adminConnection();
const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
const account = randomUUID();
await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [account]);
await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
  'cognito',
  issuer,
  'synthetic-staff',
  account,
]);
await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [account]);
const staffPool = new pg.Pool({
  connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
});
const publicPool = new pg.Pool({
  connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
});
const api = createApp({
  ...fixture.config,
  publication: {
    staffPool,
    publicPool,
    issuer,
    clientId: fixture.config.clientId,
    getKey: fixture.config.getKey,
  },
}).listen(3000, '127.0.0.1');
const auth = express();
auth.get('/oauth2/authorize', (req, res) => {
  if (
    req.query.redirect_uri !== 'http://127.0.0.1:5173/publication' ||
    typeof req.query.state !== 'string'
  ) {
    res.sendStatus(400);
    return;
  }
  const callback = new URL(req.query.redirect_uri);
  callback.searchParams.set('code', 'synthetic');
  callback.searchParams.set('state', req.query.state);
  res.redirect(callback.toString());
});
auth.post('/oauth2/token', async (_req, res) => {
  res.set('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
  res.json({ access_token: await fixture.token('synthetic-staff', {}, { issuer }) });
});
const authServer = auth.listen(3101, '127.0.0.1', () =>
  console.log('Synthetic browser harness ready'),
);
async function close() {
  api.close();
  authServer.close();
  await staffPool.end();
  await publicPool.end();
  await admin.end();
  await fixture.close();
}
process.once('SIGTERM', () => void close());
process.once('SIGINT', () => void close());
