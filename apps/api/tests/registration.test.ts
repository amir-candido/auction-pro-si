import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import pg from 'pg';
import { createRemoteJWKSet, customFetch, errors, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../src/app.ts';
import { readRegistration } from '../src/db/registration-read.ts';
import { createSigningKeyResolver } from '../src/auth/cognito.ts';
import { createRuntime } from '../src/runtime.ts';
import { readConfig } from '../src/config.ts';
import { migrate } from '../src/db/migrate.ts';
import { assertSyntheticInstance, createFixture } from './support.ts';

test('an authenticated bidder can read their own registration', async () => {
  const fixture = await createFixture();
  const server = createApp(fixture.config).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(
      `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`,
      {
        headers: { authorization: `Bearer ${await fixture.token()}` },
      },
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'pending' });
    const second = await fetch(
      `http://127.0.0.1:${address.port}/registrations/${fixture.secondRegistrationId}`,
      {
        headers: { authorization: `Bearer ${await fixture.token()}` },
      },
    );
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), {
      status: 'rejected',
      rejectionReason: 'Please clarify',
      missingRequirements: [],
      nextAction: 'Submit details',
    });
  } finally {
    server.close();
    await fixture.close();
  }
});

test('the test setup refuses an unmarked database before provisioning', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const database = `auction_guard_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(fixture.adminDatabaseUrl);
  url.pathname = `/${database}`;
  let unmarked: pg.Client | undefined;
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    unmarked = new pg.Client({ connectionString: url.toString() });
    await unmarked.connect();
    await assert.rejects(
      assertSyntheticInstance(unmarked),
      /not marked as the disposable synthetic instance/,
    );
  } finally {
    await unmarked?.end();
    await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    await fixture.close();
  }
});

test('runtime startup connects as the restricted role and uses the Cognito key resolver', async () => {
  const fixture = await createFixture();
  const makeConfig = (databaseUrl: string) =>
    readConfig({
      DATABASE_URL: databaseUrl,
      COGNITO_ISSUER: fixture.config.issuer,
      COGNITO_CLIENT_ID: fixture.config.clientId,
      TRUSTED_HOSTS: '127.0.0.1',
    });
  try {
    await assert.rejects(
      createRuntime(makeConfig(fixture.adminDatabaseUrl)),
      /unsafe database role/,
    );
    const runtime = await createRuntime(makeConfig(fixture.databaseUrl), async () =>
      Response.json({ keys: [fixture.jwk] }),
    );
    const server = runtime.app.listen(0);
    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const response = await fetch(
        `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`,
        {
          headers: { authorization: `Bearer ${await fixture.token()}` },
        },
      );
      assert.equal(response.status, 200);
    } finally {
      server.close();
      await runtime.close();
    }
  } finally {
    await fixture.close();
  }
});

test('runtime startup refuses a login with inherited database-wide read access', async () => {
  const fixture = await createFixture();
  try {
    await fixture.grantBroadRole();
    const config = readConfig({
      DATABASE_URL: fixture.databaseUrl,
      COGNITO_ISSUER: fixture.config.issuer,
      COGNITO_CLIENT_ID: fixture.config.clientId,
      TRUSTED_HOSTS: '127.0.0.1',
    });
    const result = await createRuntime(config).then(
      async (runtime) => {
        await runtime.close();
        return 'accepted';
      },
      (error: unknown) => String(error),
    );
    assert.match(result, /unsafe database role/);
  } finally {
    await fixture.revokeBroadRole();
    await fixture.close();
  }
});

test('runtime startup refuses a login with database-creation authority', async () => {
  const fixture = await createFixture();
  try {
    await fixture.setRuntimeCreateDatabase(true);
    const config = readConfig({
      DATABASE_URL: fixture.databaseUrl,
      COGNITO_ISSUER: fixture.config.issuer,
      COGNITO_CLIENT_ID: fixture.config.clientId,
      TRUSTED_HOSTS: '127.0.0.1',
    });
    const result = await createRuntime(config).then(
      async (runtime) => {
        await runtime.close();
        return 'accepted';
      },
      (error: unknown) => String(error),
    );
    assert.match(result, /unsafe database role/);
  } finally {
    await fixture.setRuntimeCreateDatabase(false);
    await fixture.close();
  }
});

test('an idle database connection failure is logged without crashing the API', async (t) => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const logs: string[] = [];
  t.mock.method(console, 'error', (entry: string) => {
    logs.push(entry);
  });
  const config = readConfig({
    DATABASE_URL: fixture.databaseUrl,
    COGNITO_ISSUER: fixture.config.issuer,
    COGNITO_CLIENT_ID: fixture.config.clientId,
    TRUSTED_HOSTS: '127.0.0.1',
  });
  const runtime = await createRuntime(config);
  try {
    const { rows } = await admin.query(`SELECT pid FROM pg_catalog.pg_stat_activity
      WHERE datname = current_database() AND usename = 'bidder_read'
        AND application_name = 'auctionpro-api'`);
    assert.equal(rows.length, 1);
    await admin.query('SELECT pg_catalog.pg_terminate_backend($1)', [rows[0].pid]);
    for (let i = 0; i < 100 && logs.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(
      logs.map((entry) => JSON.parse(entry)),
      [{ event: 'database_pool_error' }],
    );
  } finally {
    await runtime.close();
    await admin.end();
    await fixture.close();
  }
});

test('runtime startup refuses protected tables owned by an unexpected login', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  try {
    await admin.query('ALTER TABLE auction_app.registration OWNER TO postgres');
    const config = readConfig({
      DATABASE_URL: fixture.databaseUrl,
      COGNITO_ISSUER: fixture.config.issuer,
      COGNITO_CLIENT_ID: fixture.config.clientId,
      TRUSTED_HOSTS: '127.0.0.1',
    });
    const result = await createRuntime(config).then(
      async (runtime) => {
        await runtime.close();
        return 'accepted';
      },
      (error: unknown) => String(error),
    );
    assert.match(result, /unsafe database role/);
  } finally {
    await admin.end();
    await fixture.close();
  }
});

test('runtime startup refuses protected tables without forced RLS', async () => {
  const fixture = await createFixture();
  const owner = await fixture.ownerConnection();
  try {
    await owner.query('ALTER TABLE auction_app.registration NO FORCE ROW LEVEL SECURITY');
    const config = readConfig({
      DATABASE_URL: fixture.databaseUrl,
      COGNITO_ISSUER: fixture.config.issuer,
      COGNITO_CLIENT_ID: fixture.config.clientId,
      TRUSTED_HOSTS: '127.0.0.1',
    });
    const result = await createRuntime(config).then(
      async (runtime) => {
        await runtime.close();
        return 'accepted';
      },
      (error: unknown) => String(error),
    );
    assert.match(result, /unsafe database role/);
  } finally {
    await owner.end();
    await fixture.close();
  }
});

test('the API process starts with a restricted synthetic database and shuts down', async () => {
  const fixture = await createFixture();
  const reservation = createServer();
  await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );
  const child = spawn(process.execPath, ['apps/api/src/server.ts'], {
    env: {
      ...process.env,
      DATABASE_URL: fixture.databaseUrl,
      COGNITO_ISSUER: fixture.config.issuer,
      COGNITO_CLIENT_ID: fixture.config.clientId,
      TRUSTED_HOSTS: '127.0.0.1',
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('API startup timed out')), 5000);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('API exited before startup')));
      child.stdout.once('data', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    assert.equal(
      (await fetch(`http://127.0.0.1:${port}/registrations/${fixture.registrationId}`)).status,
      401,
    );
  } finally {
    child.kill('SIGTERM');
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise<void>((resolve) => child.once('exit', () => resolve()));
    }
    await fixture.close();
  }
});

test('a request with an untrusted Host is rejected', async () => {
  const fixture = await createFixture();
  const server = createApp(fixture.config).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: address.port,
          path: `/registrations/${fixture.registrationId}`,
          headers: { host: 'untrusted.example', 'x-forwarded-host': '127.0.0.1' },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 400);
    const forwarded = await fetch(
      `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`,
      {
        headers: {
          'x-forwarded-host': 'untrusted.example',
          authorization: `Bearer ${await fixture.token()}`,
        },
      },
    );
    assert.equal(forwarded.status, 200);
  } finally {
    server.close();
    await fixture.close();
  }
});

test('ownership, inactive accounts and missing registrations share the same denial', async () => {
  const fixture = await createFixture();
  const server = createApp(fixture.config).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/registrations/`;
    for (const [id, subject] of [
      [fixture.otherRegistrationId, 'bidder-one'],
      [fixture.registrationId, 'inactive'],
      [fixture.registrationId, 'unmapped'],
      ['00000000-0000-0000-0000-000000000000', 'bidder-one'],
    ]) {
      const response = await fetch(url + id, {
        headers: { authorization: `Bearer ${await fixture.token(subject)}` },
      });
      assert.equal(response.status, 404);
      assert.equal(await response.text(), 'Not Found');
    }
  } finally {
    server.close();
    await fixture.close();
  }
});

test('identity headers cannot override the verified token', async () => {
  const fixture = await createFixture();
  const server = createApp(fixture.config).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(
      `http://127.0.0.1:${address.port}/registrations/${fixture.otherRegistrationId}`,
      {
        headers: {
          authorization: `Bearer ${await fixture.token()}`,
          'x-subject': 'bidder-two',
          'x-provider': 'cognito',
          'x-pool': fixture.config.issuer,
        },
      },
    );
    assert.equal(response.status, 404);
  } finally {
    server.close();
    await fixture.close();
  }
});

test('a contaminated pooled connection is discarded before another bidder read', async () => {
  const fixture = await createFixture();
  const client = await fixture.config.pool.connect();
  await client.query("SELECT set_config('auctionpro.subject', 'other', false)");
  client.release();
  const server = createApp(fixture.config).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`;
    const headers = { authorization: `Bearer ${await fixture.token()}` };
    assert.equal((await fetch(url, { headers })).status, 503);
    assert.equal((await fetch(url, { headers })).status, 200);
  } finally {
    server.close();
    await fixture.close();
  }
});

test('a failed registration query discards its connection and identity context', async () => {
  const fixture = await createFixture();
  const pool = fixture.config.pool;
  try {
    const before = (await pool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await assert.rejects(
      readRegistration(
        pool,
        {
          provider: 'cognito',
          pool: fixture.config.issuer,
          subject: 'bidder-one',
        },
        'invalid-uuid',
      ),
      { code: '22P02' },
    );
    const after = await pool.query(`SELECT pg_backend_pid() AS pid,
      current_setting('auctionpro.subject', true) AS subject`);
    assert.notEqual(after.rows[0].pid, before);
    assert.ok(after.rows[0].subject === null || after.rows[0].subject === '');
    assert.equal((await pool.query('SELECT id FROM auction_app.registration')).rowCount, 0);
  } finally {
    await fixture.close();
  }
});

test('an error before identity setup discards the pooled connection', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const pool = fixture.config.pool;
  try {
    const before = (await pool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await admin.query(
      'REVOKE EXECUTE ON FUNCTION pg_catalog.current_setting(text, boolean) FROM PUBLIC',
    );
    await assert.rejects(
      readRegistration(
        pool,
        {
          provider: 'cognito',
          pool: fixture.config.issuer,
          subject: 'bidder-one',
        },
        fixture.registrationId,
      ),
      { code: '42501' },
    );
    await admin.query(
      'GRANT EXECUTE ON FUNCTION pg_catalog.current_setting(text, boolean) TO PUBLIC',
    );
    const after = await pool.query(`SELECT pg_backend_pid() AS pid,
      current_setting('auctionpro.subject', true) AS subject`);
    assert.notEqual(after.rows[0].pid, before);
    assert.ok(after.rows[0].subject === null || after.rows[0].subject === '');
  } finally {
    await admin.end();
    await fixture.close();
  }
});

for (const mode of ['cancellation', 'timeout'] as const) {
  test(`a blocked registration query discards the connection after ${mode}`, async () => {
    const fixture = await createFixture();
    const owner = await fixture.ownerConnection();
    const pool = fixture.config.pool;
    try {
      await owner.query('BEGIN');
      await owner.query('LOCK TABLE auction_app.registration IN ACCESS EXCLUSIVE MODE');
      const client = await pool.connect();
      if (mode === 'timeout') await client.query("SET statement_timeout = '1s'");
      const pid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      client.release();
      const failed = assert.rejects(
        readRegistration(
          pool,
          {
            provider: 'cognito',
            pool: fixture.config.issuer,
            subject: 'bidder-one',
          },
          fixture.registrationId,
        ),
        { code: '57014' },
      );
      let waiting = false;
      for (let i = 0; i < 100 && !waiting; i++) {
        waiting = (
          await owner.query(
            `SELECT EXISTS (SELECT FROM pg_catalog.pg_locks
          WHERE pid = $1 AND locktype = 'relation' AND NOT granted) AS waiting`,
            [pid],
          )
        ).rows[0].waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.equal(waiting, true, 'the protected read must wait for the table lock');
      if (mode === 'cancellation') await fixture.cancelQuery(pid);
      await failed;
      await owner.query('ROLLBACK');
      const after = await pool.query(`SELECT pg_backend_pid() AS pid,
        current_setting('auctionpro.subject', true) AS subject`);
      assert.notEqual(after.rows[0].pid, pid);
      assert.ok(after.rows[0].subject === null || after.rows[0].subject === '');
      assert.equal((await pool.query('SELECT id FROM auction_app.registration')).rowCount, 0);
    } finally {
      await owner.end();
      await fixture.close();
    }
  });
}

test('a suspension committed before the next read denies an existing token', async () => {
  const fixture = await createFixture();
  const server = createApp(fixture.config).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`;
    const headers = { authorization: `Bearer ${await fixture.token()}` };
    assert.equal((await fetch(url, { headers })).status, 200);
    await fixture.suspendBidder();
    assert.equal((await fetch(url, { headers })).status, 404);
  } finally {
    server.close();
    await fixture.close();
  }
});

test('an in-flight read uses one snapshot while a suspension commits', async () => {
  const fixture = await createFixture();
  const blocker = await fixture.fixtureConnection();
  const reader = await fixture.config.pool.connect();
  try {
    await blocker.query('SELECT pg_advisory_lock(20261206)');
    await reader.query('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');
    await reader.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      ['cognito', fixture.config.issuer, 'bidder-one'],
    );
    const pid = (await reader.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const reading = reader.query(
      `WITH barrier AS MATERIALIZED (SELECT pg_advisory_xact_lock(20261206))
      SELECT registration.review_status FROM auction_app.registration AS registration, barrier
      WHERE registration.id = $1`,
      [fixture.registrationId],
    );
    let waiting = false;
    for (let i = 0; i < 100 && !waiting; i++) {
      waiting = (
        await blocker.query(
          `SELECT EXISTS (SELECT FROM pg_locks
        WHERE pid = $1 AND locktype = 'advisory' AND NOT granted) AS waiting`,
          [pid],
        )
      ).rows[0].waiting;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(waiting, true, 'read must reach the barrier before suspension');
    await fixture.suspendBidder();
    await blocker.query('SELECT pg_advisory_unlock(20261206)');
    assert.deepEqual((await reading).rows, [{ review_status: 'pending' }]);
    assert.equal(
      (
        await reader.query('SELECT id FROM auction_app.registration WHERE id = $1', [
          fixture.registrationId,
        ])
      ).rowCount,
      0,
    );
    await reader.query('COMMIT');
  } finally {
    reader.release(true);
    await blocker.end();
    await fixture.close();
  }
});

test('an ownership transfer affects new reads and preserves the in-flight snapshot', async () => {
  const fixture = await createFixture();
  const blocker = await fixture.fixtureConnection();
  const reader = await fixture.config.pool.connect();
  try {
    await blocker.query('SELECT pg_advisory_lock(20261207)');
    await reader.query('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');
    await reader.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      ['cognito', fixture.config.issuer, 'bidder-one'],
    );
    const pid = (await reader.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const reading = reader.query(
      `WITH barrier AS MATERIALIZED (SELECT pg_advisory_xact_lock(20261207))
      SELECT registration.review_status FROM auction_app.registration AS registration, barrier
      WHERE registration.id = $1`,
      [fixture.secondRegistrationId],
    );
    let waiting = false;
    for (let i = 0; i < 100 && !waiting; i++) {
      waiting = (
        await blocker.query(
          `SELECT EXISTS (SELECT FROM pg_locks
        WHERE pid = $1 AND locktype = 'advisory' AND NOT granted) AS waiting`,
          [pid],
        )
      ).rows[0].waiting;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(waiting, true, 'read must reach the barrier before transfer');
    await fixture.transferSecondRegistration();
    await blocker.query('SELECT pg_advisory_unlock(20261207)');
    assert.deepEqual((await reading).rows, [{ review_status: 'rejected' }]);
    assert.equal(
      (
        await reader.query('SELECT id FROM auction_app.registration WHERE id = $1', [
          fixture.secondRegistrationId,
        ])
      ).rowCount,
      0,
    );
    await reader.query('COMMIT');
    await reader.query('BEGIN READ ONLY');
    await reader.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      ['cognito', fixture.config.issuer, 'bidder-two'],
    );
    assert.equal(
      (
        await reader.query('SELECT id FROM auction_app.registration WHERE id = $1', [
          fixture.secondRegistrationId,
        ])
      ).rowCount,
      1,
    );
    await reader.query('COMMIT');
  } finally {
    reader.release(true);
    await blocker.end();
    await fixture.close();
  }
});

test('the runtime role is restricted by RLS and column grants', async () => {
  const fixture = await createFixture();
  const client = await fixture.config.pool.connect();
  try {
    const role = await client.query(`SELECT rolname, rolsuper, rolbypassrls,
      pg_has_role(current_user, 'auction_owner', 'MEMBER') AS owner_member
      FROM pg_roles WHERE rolname = current_user`);
    assert.deepEqual(role.rows, [
      {
        rolname: 'bidder_read',
        rolsuper: false,
        rolbypassrls: false,
        owner_member: false,
      },
    ]);
    const grants = await client.query(`SELECT
      has_schema_privilege(current_user, 'auction_app', 'USAGE') AS schema_usage,
      has_schema_privilege(current_user, 'auction_app', 'CREATE') AS schema_create,
      has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
      has_table_privilege(current_user, 'auction_app.registration', 'SELECT') AS table_select,
      has_table_privilege(current_user, 'auction_app.registration', 'INSERT,UPDATE,DELETE') AS table_write,
      has_column_privilege(current_user, 'auction_app.registration', 'id', 'SELECT') AS id_select,
      has_column_privilege(current_user, 'auction_app.registration', 'auction_id', 'SELECT') AS auction_select,
      has_function_privilege(current_user, 'pg_catalog.pg_read_file(text)', 'EXECUTE') AS file_read`);
    assert.deepEqual(grants.rows, [
      {
        schema_usage: true,
        schema_create: false,
        public_create: false,
        table_select: false,
        table_write: false,
        id_select: true,
        auction_select: false,
        file_read: false,
      },
    ]);
    assert.equal(
      (await client.query('SELECT subject FROM auction_app.account_identity')).rowCount,
      0,
    );
    assert.equal((await client.query('SELECT id FROM auction_app.account')).rowCount, 0);
    assert.equal((await client.query('SELECT id FROM auction_app.registration')).rowCount, 0);
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      ['cognito', fixture.config.issuer, 'bidder-one'],
    );
    assert.deepEqual(
      (await client.query('SELECT subject FROM auction_app.account_identity')).rows,
      [{ subject: 'bidder-one' }],
    );
    assert.equal((await client.query('SELECT id FROM auction_app.account')).rowCount, 1);
    const visible = await client.query('SELECT id FROM auction_app.registration');
    assert.deepEqual(
      visible.rows.map((row) => row.id).sort(),
      [fixture.registrationId, fixture.secondRegistrationId].sort(),
    );
    await client.query('COMMIT');
    assert.equal((await client.query('SELECT id FROM auction_app.registration')).rowCount, 0);
    await assert.rejects(client.query('SELECT auction_id FROM auction_app.registration'), {
      code: '42501',
    });
    await assert.rejects(client.query('DELETE FROM auction_app.registration'), { code: '42501' });
    await assert.rejects(client.query('SET ROLE auction_owner'), { code: '42501' });
    await assert.rejects(
      client.query("SELECT pg_catalog.pg_read_file('/no-such-auctionpro-test-file')"),
      { code: '42501' },
    );
    await assert.rejects(client.query('CREATE TABLE public.unauthorized (id integer)'), {
      code: '42501',
    });
  } finally {
    client.release();
    await fixture.close();
  }
});

test('empty and unmatched identity context cannot read protected rows', async () => {
  const fixture = await createFixture();
  const client = await fixture.config.pool.connect();
  try {
    for (const values of [
      ['', '', ''],
      ['cognito', fixture.config.issuer, ''],
      ['cognito', fixture.config.issuer, 'malformed or unknown'],
    ]) {
      await client.query('BEGIN READ ONLY');
      await client.query(
        `SELECT set_config('auctionpro.provider', $1, true),
        set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
        values,
      );
      for (const relation of ['account_identity', 'account', 'registration']) {
        assert.equal((await client.query(`SELECT 1 FROM auction_app.${relation}`)).rowCount, 0);
      }
      await client.query('ROLLBACK');
    }
  } finally {
    client.release(true);
    await fixture.close();
  }
});

test('the migration login can assume the non-login schema owner without giving that power to runtime', async () => {
  const fixture = await createFixture();
  const migrator = await fixture.migratorConnection();
  try {
    await migrator.query('SET ROLE auction_owner');
    const result = await migrator.query('SELECT current_user AS role, session_user AS login');
    assert.deepEqual(result.rows, [{ role: 'auction_owner', login: 'auction_migrator' }]);
  } finally {
    await migrator.end();
    await fixture.close();
  }
});

test('reapplying an already-applied migration leaves the registration intact', async () => {
  const fixture = await createFixture();
  const migrator = await fixture.migratorConnection();
  try {
    await migrate(migrator);
    await migrate(migrator);
    const visible = await readRegistration(
      fixture.config.pool,
      {
        provider: 'cognito',
        pool: fixture.config.issuer,
        subject: 'bidder-one',
      },
      fixture.registrationId,
    );
    assert.equal(visible?.review_status, 'pending');
  } finally {
    await migrator.end();
    await fixture.close();
  }
});

test('the migration runner rejects a privileged bootstrap login', async () => {
  const fixture = await createFixture();
  const admin = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  await admin.connect();
  try {
    await assert.rejects(migrate(admin), /unsafe migration role/);
  } finally {
    await admin.end();
    await fixture.close();
  }
});

test('the migration runner rejects unrelated role membership', async () => {
  const fixture = await createFixture();
  const migrator = await fixture.migratorConnection();
  try {
    await fixture.grantBroadMigratorRole();
    await assert.rejects(migrate(migrator), /unsafe migration role/);
  } finally {
    await fixture.revokeBroadMigratorRole();
    await migrator.end();
    await fixture.close();
  }
});

test('the migration runner refuses a changed migration history', async () => {
  const fixture = await createFixture();
  const owner = await fixture.ownerConnection();
  const migrator = await fixture.migratorConnection();
  try {
    await owner.query(
      "UPDATE auction_migrations.history SET sha256 = 'changed' WHERE name = '001_registration.sql'",
    );
    await assert.rejects(migrate(migrator), /Applied migration has changed: 001_registration\.sql/);
  } finally {
    await owner.end();
    await migrator.end();
    await fixture.close();
  }
});

test('the migration command uses the separate synthetic migrator login', async () => {
  const fixture = await createFixture();
  try {
    const run = promisify(execFile);
    const { stdout } = await run(process.execPath, ['apps/api/src/migrate-cli.ts'], {
      env: {
        ...process.env,
        MIGRATOR_DATABASE_URL: fixture.databaseUrl.replace('bidder_read@', 'auction_migrator@'),
      },
    });
    assert.match(stdout, /migrations_complete/);
  } finally {
    await fixture.close();
  }
});

test('removing a cross-table policy grant fails closed', async () => {
  const fixture = await createFixture();
  const owner = await fixture.ownerConnection();
  const reader = await fixture.config.pool.connect();
  try {
    await owner.query(
      'REVOKE SELECT (account_id) ON auction_app.account_identity FROM bidder_read',
    );
    await reader.query('BEGIN READ ONLY');
    await reader.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      ['cognito', fixture.config.issuer, 'bidder-one'],
    );
    await assert.rejects(reader.query('SELECT id FROM auction_app.registration'), {
      code: '42501',
    });
    await reader.query('ROLLBACK');
    await owner.query('GRANT SELECT (account_id) ON auction_app.account_identity TO bidder_read');
    assert.equal((await reader.query('SELECT id FROM auction_app.registration')).rowCount, 0);
  } finally {
    reader.release(true);
    await owner.end();
    await fixture.close();
  }
});

test('the RLS predicate remains effective without a same-table policy-column grant', async () => {
  const fixture = await createFixture();
  const owner = await fixture.ownerConnection();
  const reader = await fixture.config.pool.connect();
  try {
    await owner.query(
      'REVOKE SELECT (bidder_account_id) ON auction_app.registration FROM bidder_read',
    );
    await reader.query('BEGIN READ ONLY');
    await reader.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      ['cognito', fixture.config.issuer, 'bidder-one'],
    );
    const visible = await reader.query('SELECT id FROM auction_app.registration');
    assert.deepEqual(
      visible.rows.map((row) => row.id).sort(),
      [fixture.registrationId, fixture.secondRegistrationId].sort(),
    );
    await reader.query('ROLLBACK');
  } finally {
    reader.release(true);
    await owner.end();
    await fixture.close();
  }
});

test('one bidder cannot have two registrations for the same auction', async () => {
  const fixture = await createFixture();
  const writer = await fixture.fixtureConnection();
  try {
    await assert.rejects(
      writer.query(
        `INSERT INTO auction_app.registration
      (id, bidder_account_id, auction_id, review_status)
      SELECT $1, bidder_account_id, auction_id, 'pending'
      FROM auction_app.registration WHERE id = $2`,
        [randomUUID(), fixture.registrationId],
      ),
      { code: '23505' },
    );
    const visible = await readRegistration(
      fixture.config.pool,
      {
        provider: 'cognito',
        pool: fixture.config.issuer,
        subject: 'bidder-one',
      },
      fixture.registrationId,
    );
    assert.equal(visible?.review_status, 'pending');
  } finally {
    await writer.end();
    await fixture.close();
  }
});

test('identity tuples and registration references enforce their constraints', async () => {
  const fixture = await createFixture();
  const writer = await fixture.fixtureConnection();
  try {
    const params = ['cognito', fixture.config.issuer, 'bidder-one', randomUUID()];
    await assert.rejects(
      writer.query(
        `INSERT INTO auction_app.account_identity
      SELECT $1, $2, '  ', bidder_account_id FROM auction_app.registration WHERE id = $3`,
        [params[0], params[1], fixture.registrationId],
      ),
      { code: '23514' },
    );
    await assert.rejects(
      writer.query(
        `INSERT INTO auction_app.account_identity
      SELECT $1, $2, 'bidder-one', bidder_account_id FROM auction_app.registration WHERE id = $3`,
        [params[0], params[1], fixture.registrationId],
      ),
      { code: '23505' },
    );
    await assert.rejects(
      writer.query(`INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)`, [
        params[0],
        params[1],
        'orphan',
        params[3],
      ]),
      { code: '23503' },
    );
  } finally {
    await writer.end();
    await fixture.close();
  }
});

test('SQL context includes the pool and is a trusted API assertion', async () => {
  const fixture = await createFixture();
  const writer = await fixture.fixtureConnection();
  const reader = await fixture.config.pool.connect();
  try {
    await writer.query(
      `INSERT INTO auction_app.account_identity (provider, pool, subject, account_id)
      SELECT 'cognito', $1, 'bidder-one', bidder_account_id FROM auction_app.registration WHERE id = $2`,
      ['https://cognito-idp.example.test/staff-pool', fixture.otherRegistrationId],
    );
    await reader.query('BEGIN READ ONLY');
    await reader.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      ['cognito', 'https://cognito-idp.example.test/staff-pool', 'bidder-one'],
    );
    const visible = await reader.query('SELECT id FROM auction_app.registration');
    assert.deepEqual(visible.rows, [{ id: fixture.otherRegistrationId }]);
    await reader.query('ROLLBACK');
  } finally {
    reader.release(true);
    await writer.end();
    await fixture.close();
  }
});

test('missing and forged credentials are rejected before a protected read', async () => {
  const fixture = await createFixture();
  const server = createApp(fixture.config).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`;
    assert.equal((await fetch(url)).status, 401);
    assert.equal(
      (await fetch(url, { headers: { authorization: 'Bearer forged.token.value' } })).status,
      401,
    );
    const parts = (await fixture.token()).split('.');
    parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
    assert.equal(
      (await fetch(url, { headers: { authorization: `Bearer ${parts.join('.')}` } })).status,
      401,
    );
    for (const claims of [{ token_use: 'id' }, { client_id: 'other-client' }]) {
      assert.equal(
        (
          await fetch(url, {
            headers: { authorization: `Bearer ${await fixture.token('bidder-one', claims)}` },
          })
        ).status,
        401,
      );
    }
    for (const options of [
      { issuer: 'https://cognito-idp.example.test/staff-pool' },
      { expires: '1 second ago' },
      { expires: false as const },
      { issued: false as const },
    ]) {
      assert.equal(
        (
          await fetch(url, {
            headers: { authorization: `Bearer ${await fixture.token('bidder-one', {}, options)}` },
          })
        ).status,
        401,
      );
    }
    const oldToken = await fixture.token(
      'bidder-one',
      { iat: Math.floor(Date.now() / 1000) - 301 },
      { expires: '1h' },
    );
    assert.equal(
      (await fetch(url, { headers: { authorization: `Bearer ${oldToken}` } })).status,
      401,
    );
    const boundaryToken = await fixture.token(
      'bidder-one',
      { iat: Math.floor(Date.now() / 1000) - 300 },
      { expires: '1h' },
    );
    assert.equal(
      (await fetch(url, { headers: { authorization: `Bearer ${boundaryToken}` } })).status,
      401,
    );
    const futureToken = await fixture.token('bidder-one', {
      iat: Math.floor(Date.now() / 1000) + 60,
    });
    assert.equal(
      (await fetch(url, { headers: { authorization: `Bearer ${futureToken}` } })).status,
      401,
    );
  } finally {
    server.close();
    await fixture.close();
  }
});

test('unavailable signing keys cause a service error without logging credentials', async (t) => {
  const fixture = await createFixture();
  const logs: string[] = [];
  t.mock.method(console, 'error', (entry: string) => {
    logs.push(entry);
  });
  const server = createApp({
    ...fixture.config,
    getKey: async () => {
      throw new errors.JWKSInvalid('synthetic key failure');
    },
  }).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const token = await fixture.token();
    const response = await fetch(
      `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`,
      {
        headers: { authorization: `Bearer ${token}` },
      },
    );
    assert.equal(response.status, 503);
    assert.equal(logs.length, 1);
    assert.deepEqual(JSON.parse(logs[0]), { event: 'authentication_key_unavailable' });
    assert.equal(logs.join('').includes(token), false);
  } finally {
    server.close();
    await fixture.close();
  }
});

test('a JWKS endpoint error is a service error', async () => {
  const fixture = await createFixture();
  const getKey = createRemoteJWKSet(new URL(`${fixture.config.issuer}/.well-known/jwks.json`), {
    [customFetch]: async () => new Response('unavailable', { status: 503 }),
  });
  const server = createApp({ ...fixture.config, getKey }).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(
      `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`,
      {
        headers: { authorization: `Bearer ${await fixture.token()}` },
      },
    );
    assert.equal(response.status, 503);
  } finally {
    server.close();
    await fixture.close();
  }
});

test('the Cognito resolver caches a verified signing key during an endpoint outage', async () => {
  const fixture = await createFixture();
  let requests = 0;
  const getKey = createSigningKeyResolver(fixture.config.issuer, async (url) => {
    assert.equal(url, `${fixture.config.issuer}/.well-known/jwks.json`);
    requests++;
    return requests === 1
      ? Response.json({ keys: [fixture.jwk] })
      : new Response('unavailable', { status: 503 });
  });
  const server = createApp({ ...fixture.config, getKey }).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`;
    const headers = { authorization: `Bearer ${await fixture.token()}` };
    assert.equal((await fetch(url, { headers })).status, 200);
    assert.equal((await fetch(url, { headers })).status, 200);
    assert.equal(requests, 1);
  } finally {
    server.close();
    await fixture.close();
  }
});

test('a rotated Cognito signing key refreshes after the cooldown', async (t) => {
  const fixture = await createFixture();
  const rotated = await generateKeyPair('RS256');
  const rotatedKey = { ...(await exportJWK(rotated.publicKey)), kid: 'rotated-key' };
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let requests = 0;
  const getKey = createSigningKeyResolver(fixture.config.issuer, async () => {
    requests++;
    return Response.json({ keys: requests === 1 ? [fixture.jwk] : [fixture.jwk, rotatedKey] });
  });
  const server = createApp({ ...fixture.config, getKey }).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/registrations/${fixture.registrationId}`;
    const first = { authorization: `Bearer ${await fixture.token()}` };
    assert.equal((await fetch(url, { headers: first })).status, 200);
    const token = await new SignJWT({ token_use: 'access', client_id: fixture.config.clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'rotated-key' })
      .setIssuer(fixture.config.issuer)
      .setSubject('bidder-one')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(rotated.privateKey);
    const headers = { authorization: `Bearer ${token}` };
    assert.equal((await fetch(url, { headers })).status, 503);
    assert.equal(requests, 1);
    now += 31_000;
    assert.equal((await fetch(url, { headers })).status, 200);
    assert.equal(requests, 2);
  } finally {
    server.close();
    await fixture.close();
  }
});
