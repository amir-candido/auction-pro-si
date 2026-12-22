// Disposable synthetic browser verification only; never point this at deployed data.
import express from 'express';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.ts';
import { createFixture } from './support.ts';
import { localImageStorage } from '../src/image-storage.ts';

const fixture = await createFixture({
  seedRegistrationData: false,
  browserDatabase: process.env.BROWSER_DATABASE ?? 'auction_browser',
});
const admin = await fixture.adminConnection();
const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
const identity = await admin.query(
  'SELECT account_id FROM auction_app.account_identity WHERE provider = $1 AND pool = $2 AND subject = $3',
  ['cognito', issuer, 'synthetic-staff'],
);
const account = identity.rows[0]?.account_id ?? randomUUID();
if (!identity.rowCount) {
  await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [account]);
  await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
    'cognito',
    issuer,
    'synthetic-staff',
    account,
  ]);
  await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [account]);
}
const staffPool = new pg.Pool({
  connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
});
const publicPool = new pg.Pool({
  connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
});
const api = createApp({
  ...fixture.config,
  auctions: {
    staffPool,
    publicPool,
    issuer,
    clientId: fixture.config.clientId,
    getKey: fixture.config.getKey,
    imageStorage: localImageStorage(`tmp/browser-images/${process.env.BROWSER_DATABASE ?? 'auction_browser'}`),
  },
}).listen(Number(process.env.BROWSER_API_PORT ?? 3000), '127.0.0.1');
const auth = express();
auth.use(express.urlencoded({ extended: false }));
const refreshTokens = new Set<string>();
auth.get('/oauth2/authorize', (req, res) => {
  if (
    req.query.redirect_uri !== 'http://127.0.0.1:5173/staff/auth/callback' ||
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
auth.post('/oauth2/token', async (req, res) => {
  res.set('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
  if (req.body.grant_type === 'refresh_token' && !refreshTokens.delete(req.body.refresh_token)) {
    res.status(400).json({ error: 'invalid_grant' });
    return;
  }
  if (req.body.grant_type !== 'authorization_code' && req.body.grant_type !== 'refresh_token') {
    res.status(400).json({ error: 'unsupported_grant_type' });
    return;
  }
  const refreshToken = randomUUID();
  refreshTokens.add(refreshToken);
  res.json({
    access_token: await fixture.token('synthetic-staff', {}, { issuer }),
    refresh_token: refreshToken,
  });
});
auth.post('/oauth2/revoke', (req, res) => {
  res.set('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
  refreshTokens.delete(req.body.token);
  res.sendStatus(200);
});
const authServer = auth.listen(Number(process.env.BROWSER_AUTH_PORT ?? 3101), '127.0.0.1', () =>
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
