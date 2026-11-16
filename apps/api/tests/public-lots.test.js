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
  'API Public Lots Published A',
  'API Public Lots Published B',
  'API Public Lots Draft A',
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
  'current_leading',
  'bidder',
  'registration',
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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before public lot API tests.');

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

async function cleanupPublicLotRows(client, tenants) {
  for (const [slug, tenantId] of tenants) {
    await client.query('begin');

    try {
      await setTenantContext(client, tenantId, `api-public-lots-cleanup-${slug}`);
      await client.query(
        `
        delete from lots
        where auction_id in (
          select id
          from auctions
          where tenant_id = $1
            and title = any($2::text[])
        )
        `,
        [tenantId, testAuctionTitles],
      );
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

async function seedPublicLotRows(client) {
  const tenants = await tenantIds(client);
  await cleanupPublicLotRows(client, tenants);

  const publishedAuctionAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-public-lots-seed-published-auction-a',
    status: 'published',
    title: 'API Public Lots Published A',
  });
  const draftAuctionAId = await insertAuction(client, tenants.get('tenant-a'), {
    requestId: 'api-public-lots-seed-draft-auction-a',
    status: 'draft',
    title: 'API Public Lots Draft A',
  });
  const publishedAuctionBId = await insertAuction(client, tenants.get('tenant-b'), {
    requestId: 'api-public-lots-seed-published-auction-b',
    status: 'published',
    title: 'API Public Lots Published B',
  });

  const publishedLotAId = await insertLot(client, tenants.get('tenant-a'), publishedAuctionAId, {
    lotNumber: '001',
    requestId: 'api-public-lots-seed-published-lot-a',
    status: 'published',
    title: 'API Public Published Lot A',
  });
  const draftLotAId = await insertLot(client, tenants.get('tenant-a'), publishedAuctionAId, {
    lotNumber: '002',
    requestId: 'api-public-lots-seed-draft-lot-a',
    status: 'draft',
    title: 'API Public Draft Lot A',
  });
  const publishedLotUnderDraftAuctionId = await insertLot(
    client,
    tenants.get('tenant-a'),
    draftAuctionAId,
    {
      lotNumber: '001',
      requestId: 'api-public-lots-seed-lot-under-draft-auction-a',
      status: 'published',
      title: 'API Public Lot Under Draft Auction A',
    },
  );
  const publishedLotBId = await insertLot(client, tenants.get('tenant-b'), publishedAuctionBId, {
    lotNumber: '001',
    requestId: 'api-public-lots-seed-published-lot-b',
    status: 'published',
    title: 'API Public Published Lot B',
  });

  return {
    draftAuctionAId,
    draftLotAId,
    publishedAuctionAId,
    publishedAuctionBId,
    publishedLotAId,
    publishedLotBId,
    publishedLotUnderDraftAuctionId,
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

async function insertLot(client, tenantId, auctionId, fixture) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, fixture.requestId);

    const result = await client.query(
      `
      insert into lots (
        tenant_id,
        auction_id,
        lot_number,
        title,
        description,
        category,
        opening_bid_amount,
        minimum_bid_increment,
        current_bid_amount,
        scheduled_close_at,
        effective_close_at,
        status
      )
      values ($1, $2, $3, $4, $5, 'Tractors', 100.00, 10.00, 150.00, $6, $6, $7)
      returning id::text
      `,
      [
        tenantId,
        auctionId,
        fixture.lotNumber,
        fixture.title,
        `${fixture.title} description`,
        '2026-08-02T16:00:00.000Z',
        fixture.status,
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

test('GET /public/auctions/{auctionId}/lots lists only published lots under a published auction', async () => {
  await withMigratorDatabaseClient(async (client) => {
    const fixtures = await seedPublicLotRows(client);
    const api = await startApi();

    try {
      const logPromise = readJsonLine(
        api.apiProcess.stdout,
        api.apiProcess,
        api.stderrLines,
        (line) =>
          line.action === `GET /public/auctions/${fixtures.publishedAuctionAId}/lots` &&
          line.request_id === 'api-public-lots-list-a',
      );
      const response = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAuctionAId}/lots`,
        'api-public-lots-list-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const log = await logPromise;

      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.equal(response.body.request_id, 'api-public-lots-list-a');
      assert.equal(response.body.lots.length, 1);
      assert.equal(response.body.lots[0].lotId, fixtures.publishedLotAId);
      assert.equal(response.body.lots[0].auctionId, fixtures.publishedAuctionAId);
      assert.equal(response.body.lots[0].title, 'API Public Published Lot A');
      assert.equal(response.body.lots[0].status, 'published');
      assert.deepEqual(Object.keys(response.body.lots[0]).sort(), [
        'auctionId',
        'category',
        'currentBidAmount',
        'currentBidIncrement',
        'description',
        'effectiveCloseAt',
        'lotId',
        'lotNumber',
        'minimumBidIncrement',
        'nextRequiredBid',
        'openingBidAmount',
        'scheduledCloseAt',
        'status',
        'title',
      ]);
      assert.equal(JSON.stringify(response.body).includes(fixtures.draftLotAId), false);
      assert.equal(JSON.stringify(response.body).includes(fixtures.publishedLotBId), false);
      assertNoForbiddenTerms(response.body);
      assertNoForbiddenTerms(log, forbiddenPublicLogTerms);
      assert.equal(log.tenant_id, fixtures.tenants.get('tenant-a'));
      assert.equal(log.status_code, 200);
    } finally {
      api.stop();
      await cleanupPublicLotRows(client, fixtures.tenants);
    }
  });
});

test('GET /public/auctions/{auctionId}/lots/{lotId} reads only a published lot under a published auction', async () => {
  await withMigratorDatabaseClient(async (client) => {
    const fixtures = await seedPublicLotRows(client);
    const api = await startApi();

    try {
      const published = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAuctionAId}/lots/${fixtures.publishedLotAId}`,
        'api-public-lots-read-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const draftLot = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAuctionAId}/lots/${fixtures.draftLotAId}`,
        'api-public-lots-read-draft-lot-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const draftAuction = await requestJson(
        api.port,
        `/public/auctions/${fixtures.draftAuctionAId}/lots/${fixtures.publishedLotUnderDraftAuctionId}`,
        'api-public-lots-read-draft-auction-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const crossTenant = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAuctionBId}/lots/${fixtures.publishedLotBId}`,
        'api-public-lots-read-b-from-a',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(published.statusCode, 200);
      assert.equal(published.body.lot.lotId, fixtures.publishedLotAId);
      assert.equal(published.body.lot.currentBidAmount, '150.00');
      assert.equal(draftLot.statusCode, 404);
      assert.deepEqual(draftLot.body, {
        error: 'not_found',
        request_id: 'api-public-lots-read-draft-lot-a',
      });
      assert.equal(draftAuction.statusCode, 404);
      assert.deepEqual(draftAuction.body, {
        error: 'not_found',
        request_id: 'api-public-lots-read-draft-auction-a',
      });
      assert.equal(crossTenant.statusCode, 404);
      assert.deepEqual(crossTenant.body, {
        error: 'not_found',
        request_id: 'api-public-lots-read-b-from-a',
      });
    } finally {
      api.stop();
      await cleanupPublicLotRows(client, fixtures.tenants);
    }
  });
});

test('public lot routes hide unknown tenants, unknown auctions, and client tenant context', async () => {
  await withMigratorDatabaseClient(async (client) => {
    const fixtures = await seedPublicLotRows(client);
    const api = await startApi();

    try {
      const unknownTenant = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAuctionAId}/lots`,
        'api-public-lots-unknown-tenant',
        {
          host: 'unknown.auction-pro.test',
        },
      );
      const unknownAuction = await requestJson(
        api.port,
        '/public/auctions/00000000-0000-4000-8000-000000000001/lots',
        'api-public-lots-unknown-auction',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const tenantIdQuery = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAuctionAId}/lots?tenant_id=00000000-0000-4000-8000-000000000001`,
        'api-public-lots-tenant-id-query',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );
      const invalidLotId = await requestJson(
        api.port,
        `/public/auctions/${fixtures.publishedAuctionAId}/lots/not-a-uuid`,
        'api-public-lots-invalid-id',
        {
          host: 'tenant-a.auction-pro.test',
        },
      );

      assert.equal(unknownTenant.statusCode, 404);
      assert.deepEqual(unknownTenant.body, {
        error: 'not_found',
        request_id: 'api-public-lots-unknown-tenant',
      });
      assert.equal(unknownAuction.statusCode, 404);
      assert.deepEqual(unknownAuction.body, {
        error: 'not_found',
        request_id: 'api-public-lots-unknown-auction',
      });
      assert.equal(tenantIdQuery.statusCode, 400);
      assert.deepEqual(tenantIdQuery.body, {
        error: 'invalid_request',
        request_id: 'api-public-lots-tenant-id-query',
      });
      assert.equal(invalidLotId.statusCode, 404);
      assert.deepEqual(invalidLotId.body, {
        error: 'not_found',
        request_id: 'api-public-lots-invalid-id',
      });
    } finally {
      api.stop();
      await cleanupPublicLotRows(client, fixtures.tenants);
    }
  });
});
