import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const apiTestDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(apiTestDir, '..', '..', '..');
const apiEntrypoint = path.join(repoRoot, 'apps', 'api', 'src', 'index.ts');
const apiDatabaseUrl =
  process.env.API_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://auctionpro_app:local_password@localhost:5432/auctionpro';
const migratorDatabaseUrl =
  process.env.MIGRATOR_DATABASE_URL ||
  'postgres://auctionpro_migrator:local_migrator_password@localhost:5432/auctionpro';
const testAuctionTitles = [
  'API Public Published A',
  'API Public Published B',
  'API Public Draft A',
];
const forbiddenPublicPayloadTerms = [
  'Authorization',
  'authorization',
  'secret',
  'staff',
  'proof',
  'deposit',
  'tenantId',
  'tenant_id',
  'createdBy',
  'updatedBy',
  'audit',
];
const forbiddenPublicLogTerms = forbiddenPublicPayloadTerms.filter(
  (term) => term !== 'tenant_id' && term !== 'tenantId',
);

function assertNoForbiddenTerms(value, terms = forbiddenPublicPayloadTerms) {
  const serialized = JSON.stringify(value);

  for (const term of terms) {
    assert.equal(serialized.includes(term), false, `public payload leaked ${term}`);
  }
}

function readJsonLine(stream, processHandle, stderrLines, predicate) {
  return new Promise((resolve, reject) => {
    let buffer = '';

    function onData(chunk) {
      buffer += chunk.toString('utf8');

      for (;;) {
        const newlineIndex = buffer.indexOf('\n');

        if (newlineIndex === -1) {
          return;
        }

        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);

        if (!line.trim()) {
          continue;
        }

        let parsed;

        try {
          parsed = JSON.parse(line);
        } catch (error) {
          reject(error);
          return;
        }

        if (predicate(parsed)) {
          cleanup();
          resolve(parsed);
          return;
        }
      }
    }

    function onError(error) {
      cleanup();
      reject(error);
    }

    function onExit(code, signal) {
      cleanup();
      reject(
        new Error(
          `API process exited before expected log line: code=${code} signal=${signal} stderr=${stderrLines.join('')}`,
        ),
      );
    }

    function cleanup() {
      stream.off('data', onData);
      stream.off('error', onError);
      processHandle.off('exit', onExit);
    }

    stream.on('data', onData);
    stream.on('error', onError);
    processHandle.on('exit', onExit);
  });
}

function requestJson(port, requestPath, requestId, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        headers: {
          'x-request-id': requestId,
          ...headers,
        },
        hostname: '127.0.0.1',
        method: 'GET',
        path: requestPath,
        port,
      },
      (response) => {
        let body = '';

        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => {
          try {
            resolve({
              body: JSON.parse(body),
              headers: response.headers,
              statusCode: response.statusCode,
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );

    request.on('error', reject);
    request.end();
  });
}

async function withMigratorDatabaseClient(callback) {
  const client = new Client({ connectionString: migratorDatabaseUrl });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function tenantIds(client) {
  const result = await client.query(`
    select slug, id
    from tenants
    where slug in ('tenant-a', 'tenant-b')
    order by slug
  `);

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before public auction API tests.');

  return new Map(result.rows.map((row) => [row.slug, row.id]));
}

async function setTenantContext(client, tenantId, requestId) {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'system', true),
      set_config('app.current_actor_user_id', '', true),
      set_config('app.current_request_id', $2, true)
    `,
    [tenantId, requestId],
  );
}

async function cleanupPublicAuctionRows(client, tenants) {
  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-public-auctions-cleanup-${slug}`);
      await client.query(
        `
        delete from auctions
        where title = any($1::text[])
        `,
        [testAuctionTitles],
      );
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    }
  }
}

async function seedPublicAuctionRows(client) {
  const tenants = await tenantIds(client);
  await cleanupPublicAuctionRows(client, tenants);

  const publishedAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-public-auctions-seed-published-a',
    status: 'published',
    title: 'API Public Published A',
  });
  const draftAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-public-auctions-seed-draft-a',
    status: 'draft',
    title: 'API Public Draft A',
  });
  const publishedBId = await insertAuction(client, tenants.get('tenant-b'), {
    requestId: 'api-public-auctions-seed-published-b',
    status: 'published',
    title: 'API Public Published B',
  });

  return {
    draftAId,
    publishedAId,
    publishedBId,
    tenants,
  };
}

async function insertAuction(client, tenantId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, fixture.requestId);

    const result = await client.query(
      `
      insert into auctions (
        tenant_id,
        title,
        description,
        timezone,
        currency,
        bidding_opens_at,
        bidding_closes_at,
        status,
        published_at
      )
      values ($1, $2, $3, 'America/Edmonton', 'CAD', $4, $5, $6, $7)
      returning id::text
      `,
      [
        tenantId,
        fixture.title,
        `${fixture.title} description`,
        '2026-08-01T16:00:00.000Z',
        '2026-08-02T16:00:00.000Z',
        fixture.status,
        fixture.status === 'published' ? '2026-07-01T12:00:00.000Z' : null,
      ],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function startApi(envOverrides = {}) {
  const apiProcess = spawn(process.execPath, ['--experimental-strip-types', apiEntrypoint], {
    env: {
      ...process.env,
      API_DATABASE_URL: apiDatabaseUrl,
      APP_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '0',
      ...envOverrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderrLines = [];

  apiProcess.stderr.on('data', (chunk) => {
    stderrLines.push(chunk.toString('utf8'));
  });

  const listenLog = await readJsonLine(
    apiProcess.stdout,
    apiProcess,
    stderrLines,
    (line) => line.action === 'api.listen' && line.result === 'ok',
  );

  return {
    apiProcess,
    port: listenLog.port,
    stderrLines,
    stop() {
      apiProcess.kill();
    },
  };
}

test('GET /public/auctions lists only published auctions for the resolved tenant', async () => {
  await withMigratorDatabaseClient(async (client) => {
    const fixtures = await seedPublicAuctionRows(client);
    const api = await startApi();

    try {
      const logPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === 'GET /public/auctions' &&
          line.request_id === 'api-public-auctions-list-a',
      );
      const response = await requestJson(
        api.port,
        '/public/auctions',
        'api-public-auctions-list-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const log = await logPromise;

      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.equal(response.body.request_id, 'api-public-auctions-list-a');
      const seededAuction = response.body.auctions.find(
        (auction) => auction.auctionId === fixtures.publishedAId,
      );

      assert.ok(seededAuction);
      assert.equal(seededAuction.title, 'API Public Published A');
      assert.equal(seededAuction.status, 'published');
      assert.deepEqual(Object.keys(seededAuction).sort(), [
        'auctionId',
        'biddingClosesAt',
        'biddingOpensAt',
        'currency',
        'description',
        'publishedAt',
        'status',
        'timezone',
        'title',
      ]);
      assert.equal(JSON.stringify(response.body).includes(fixtures.draftAId), false);
      assert.equal(JSON.stringify(response.body).includes(fixtures.publishedBId), false);
      assertNoForbiddenTerms(response.body);
      assertNoForbiddenTerms(log, forbiddenPublicLogTerms);
      assert.equal(log.tenant_id, fixtures.tenants.get('tenant-a'));
      assert.equal(log.status_code, 200);
    } finally {
      api.stop();
      await cleanupPublicAuctionRows(client, fixtures.tenants);
    }
  });
});

test('GET /public/auctions/{auctionId} reads only a published auction for the resolved tenant', async () => {
  await withMigratorDatabaseClient(async (client) => {
    const fixtures = await seedPublicAuctionRows(client);
    const api = await startApi();

    try {
      const published = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAId}`,
        'api-public-auctions-read-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const draft = await requestJson(
        api.port,
        `/public/auctions/${fixtures.draftAId}`,
        'api-public-auctions-read-draft-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const crossTenant = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedBId}`,
        'api-public-auctions-read-b-from-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(published.statusCode, 200);
      assert.equal(published.body.auction.auctionId, fixtures.publishedAId);
      assert.equal(published.body.auction.title, 'API Public Published A');
      assert.equal(published.body.auction.publishedAt, '2026-07-01T12:00:00.000Z');
      assert.equal(draft.statusCode, 404);
      assert.deepEqual(draft.body, {
        error: 'not_found',
        request_id: 'api-public-auctions-read-draft-a',
      });
      assert.equal(crossTenant.statusCode, 404);
      assert.deepEqual(crossTenant.body, {
        error: 'not_found',
        request_id: 'api-public-auctions-read-b-from-a',
      });
    } finally {
      api.stop();
      await cleanupPublicAuctionRows(client, fixtures.tenants);
    }
  });
});

test('public auction routes hide unknown tenants and reject client-supplied tenant context', async () => {
  const api = await startApi();

  try {
    const unknownTenant = await requestJson(
      api.port,
      '/public/auctions',
      'api-public-auctions-unknown-tenant',
      {
        host: 'unknown.auction-pro.test',
      },
    );
    const tenantIdQuery = await requestJson(
      api.port,
      '/public/auctions?tenant_id=00000000-0000-4000-8000-000000000001',
      'api-public-auctions-tenant-id-query',
      {
        host: 'tenant-a.auction-pro.test',
      },
    );
    const invalidAuctionId = await requestJson(
      api.port,
      '/public/auctions/not-a-uuid',
      'api-public-auctions-invalid-id',
      {
        host: 'tenant-a.auction-pro.test',
      },
    );

    assert.equal(unknownTenant.statusCode, 404);
    assert.deepEqual(unknownTenant.body, {
      error: 'not_found',
      request_id: 'api-public-auctions-unknown-tenant',
    });
    assert.equal(tenantIdQuery.statusCode, 400);
    assert.deepEqual(tenantIdQuery.body, {
      error: 'invalid_request',
      request_id: 'api-public-auctions-tenant-id-query',
    });
    assert.equal(invalidAuctionId.statusCode, 404);
    assert.deepEqual(invalidAuctionId.body, {
      error: 'not_found',
      request_id: 'api-public-auctions-invalid-id',
    });
  } finally {
    api.stop();
  }
});
