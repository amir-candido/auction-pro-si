import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { migrate } from '../src/db/migrate.ts';

export async function assertSyntheticInstance(client: pg.Client) {
  try {
    const result = await client.query(
      "SELECT name FROM auctionpro_synthetic_guard.marker WHERE name = 'auctionpro-disposable-postgres-v1'",
    );
    if (result.rowCount !== 1) throw new Error('missing marker');
  } catch {
    throw new Error('The local database is not marked as the disposable synthetic instance');
  }
}

export async function createFixture({
  seedRegistrationData = true,
  browserDatabase,
}: { seedRegistrationData?: boolean; browserDatabase?: string } = {}) {
  if (browserDatabase && !/^auction_browser(?:_test_[0-9a-f]{32})?$/.test(browserDatabase))
    throw new Error('Invalid synthetic browser database name');
  const db = browserDatabase ?? `auction_test_${randomUUID().replaceAll('-', '')}`;
  const connection = { host: '127.0.0.1', port: 55432 };
  const admin = new pg.Client({ ...connection, user: 'postgres', database: 'auctionpro_test' });
  await admin.connect();
  try {
    await assertSyntheticInstance(admin);
  } catch (error) {
    await admin.end();
    throw error;
  }
  // The Compose instance is disposable and dedicated to synthetic tests.
  const roles = await admin.query(`SELECT rolname FROM pg_catalog.pg_roles
    WHERE rolname IN ('auction_owner', 'auction_migrator', 'bidder_read')`);
  if (roles.rowCount === 0) {
    await admin.query(await readFile(new URL('../role-provisioning.sql', import.meta.url), 'utf8'));
  } else if (roles.rowCount !== 3) {
    throw new Error('Incomplete synthetic role provisioning');
  }
  // Existing disposable clusters may predate the staff runtime role.
  await admin.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'staff_runtime') THEN
      CREATE ROLE staff_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'public_read') THEN
      CREATE ROLE public_read LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    END IF;
  END $$`);
  await admin.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auction_fixture') THEN CREATE ROLE auction_fixture NOLOGIN; END IF;
  END $$`);
  const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [db]);
  const fresh = existing.rowCount === 0;
  if (fresh) {
    await admin.query(`CREATE DATABASE "${db}"`);
    await admin.query(`GRANT CREATE ON DATABASE "${db}" TO auction_owner`);
  }
  const migrator = new pg.Client({ ...connection, user: 'auction_migrator', database: db });
  await migrator.connect();
  await migrate(migrator);
  if (fresh) {
    await migrator.query('SET ROLE auction_owner');
    await migrator.query(`GRANT USAGE ON SCHEMA auction_app TO auction_fixture;
    GRANT INSERT, SELECT, UPDATE ON ALL TABLES IN SCHEMA auction_app TO auction_fixture;
    CREATE POLICY fixture_identity ON auction_app.account_identity TO auction_fixture USING (true) WITH CHECK (true);
    CREATE POLICY fixture_account ON auction_app.account TO auction_fixture USING (true) WITH CHECK (true);
    CREATE POLICY fixture_auction ON auction_app.auction TO auction_fixture USING (true) WITH CHECK (true);
    CREATE POLICY fixture_registration ON auction_app.registration TO auction_fixture USING (true) WITH CHECK (true);`);
  }
  await migrator.end();
  const setup = new pg.Client({ ...connection, user: 'postgres', database: db });
  await setup.connect();
  await setup.query('SET ROLE auction_fixture');
  const account = randomUUID(),
    otherAccount = randomUUID(),
    inactiveAccount = randomUUID();
  const auction = randomUUID(),
    otherAuction = randomUUID(),
    registrationId = randomUUID();
  const otherRegistrationId = randomUUID(),
    secondRegistrationId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_synthetic';
  if (fresh) {
    await setup.query('INSERT INTO auction_app.account VALUES ($1, true)', [account]);
    await setup.query('INSERT INTO auction_app.account VALUES ($1, true), ($2, false)', [
      otherAccount,
      inactiveAccount,
    ]);
    await setup.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      issuer,
      'bidder-one',
      account,
    ]);
    await setup.query(
      'INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4), ($1, $2, $5, $6)',
      ['cognito', issuer, 'bidder-two', otherAccount, 'inactive', inactiveAccount],
    );
    if (seedRegistrationData) {
      await setup.query('INSERT INTO auction_app.auction VALUES ($1), ($2)', [
        auction,
        otherAuction,
      ]);
      await setup.query(
        'INSERT INTO auction_app.registration (id, bidder_account_id, auction_id, review_status) VALUES ($1, $2, $3, $4)',
        [registrationId, account, auction, 'pending'],
      );
      await setup.query(
        'INSERT INTO auction_app.registration (id, bidder_account_id, auction_id, review_status) VALUES ($1, $2, $3, $4)',
        [otherRegistrationId, otherAccount, auction, 'approved'],
      );
      await setup.query(
        `INSERT INTO auction_app.registration
      (id, bidder_account_id, auction_id, review_status, rejection_reason, missing_requirements, next_action)
      VALUES ($1, $2, $3, 'rejected', 'Please clarify', $4, $5)`,
        [secondRegistrationId, account, otherAuction, [], 'Submit details'],
      );
    }
  }
  await setup.end();
  const pool = new pg.Pool({ ...connection, user: 'bidder_read', database: db, max: 1 });
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-key';
  const getKey = createLocalJWKSet({ keys: [jwk] });
  const clientId = 'synthetic-client';
  async function fixtureConnection() {
    const client = new pg.Client({ ...connection, user: 'postgres', database: db });
    await client.connect();
    await client.query('SET ROLE auction_fixture');
    return client;
  }
  async function ownerConnection() {
    const client = new pg.Client({ ...connection, user: 'postgres', database: db });
    await client.connect();
    await client.query('SET ROLE auction_owner');
    return client;
  }
  async function migratorConnection() {
    const client = new pg.Client({ ...connection, user: 'auction_migrator', database: db });
    await client.connect();
    return client;
  }
  async function adminConnection() {
    const client = new pg.Client({ ...connection, user: 'postgres', database: db });
    await client.connect();
    return client;
  }
  return {
    config: { pool, issuer, clientId, getKey, trustedHosts: ['127.0.0.1'] },
    jwk,
    registrationId,
    otherRegistrationId,
    secondRegistrationId,
    databaseUrl: `postgresql://bidder_read@127.0.0.1:55432/${db}`,
    adminDatabaseUrl: `postgresql://postgres@127.0.0.1:55432/${db}`,
    cancelQuery: async (pid: number) => {
      await admin.query('SELECT pg_catalog.pg_cancel_backend($1)', [pid]);
    },
    grantBroadRole: async () => {
      await admin.query('GRANT pg_read_all_data TO bidder_read');
    },
    revokeBroadRole: async () => {
      await admin.query('REVOKE pg_read_all_data FROM bidder_read');
    },
    grantBroadMigratorRole: async () => {
      await admin.query('GRANT pg_read_all_data TO auction_migrator');
    },
    revokeBroadMigratorRole: async () => {
      await admin.query('REVOKE pg_read_all_data FROM auction_migrator');
    },
    setRuntimeCreateDatabase: async (enabled: boolean) => {
      await admin.query(`ALTER ROLE bidder_read ${enabled ? 'CREATEDB' : 'NOCREATEDB'}`);
    },
    fixtureConnection,
    ownerConnection,
    migratorConnection,
    adminConnection,
    suspendBidder: async () => {
      const writer = await fixtureConnection();
      try {
        await writer.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [
          account,
        ]);
      } finally {
        await writer.end();
      }
    },
    transferSecondRegistration: async () => {
      const writer = await fixtureConnection();
      try {
        await writer.query(
          `UPDATE auction_app.registration
           SET bidder_account_id = $1 WHERE id = $2`,
          [otherAccount, secondRegistrationId],
        );
      } finally {
        await writer.end();
      }
    },
    token: (
      subject = 'bidder-one',
      claims: Record<string, unknown> = {},
      options: { issuer?: string; expires?: string | false; issued?: false } = {},
    ) => {
      const jwt = new SignJWT({ token_use: 'access', client_id: clientId, ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer(options.issuer ?? issuer)
        .setSubject(subject);
      if (claims.iat === undefined && options.issued !== false) jwt.setIssuedAt();
      if (options.expires !== false) jwt.setExpirationTime(options.expires ?? '5m');
      return jwt.sign(privateKey);
    },
    close: async () => {
      await pool.end();
      if (!browserDatabase) await admin.query(`DROP DATABASE "${db}"`);
      await admin.end();
    },
  };
}
