import assert from 'node:assert/strict';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import test from 'node:test';
import {
  closeWorkerDatabaseConnectionString,
  createCloseWorkerHandler,
  resetCloseWorkerDatabaseConnectionStringCacheForTests,
  type CloseDueLotsSummary,
} from '../src/close-worker.ts';

interface StubQuery {
  queryText: string;
  values?: unknown[];
}

const originalEnv = { ...process.env };
const originalDateNow = Date.now;
const originalSecretsSend = SecretsManagerClient.prototype.send;

test.afterEach(() => {
  process.env = { ...originalEnv };
  Date.now = originalDateNow;
  SecretsManagerClient.prototype.send = originalSecretsSend;
  resetCloseWorkerDatabaseConnectionStringCacheForTests();
});

function stubClient(summary: CloseDueLotsSummary, queries: StubQuery[] = []) {
  return {
    async connect() {},
    async end() {},
    async query(queryText: string, values?: unknown[]) {
      queries.push({ queryText, values });

      return {
        rows: [{ close_due_lots: summary }],
      };
    },
  };
}

test('close worker calls close_due_lots once and logs success metrics', async () => {
  const logs: Record<string, unknown>[] = [];
  const queries: StubQuery[] = [];
  const summary: CloseDueLotsSummary = {
    failed: 0,
    passed: 1,
    processed: 2,
    requestId: 'worker-request',
    results: [
      {
        auctionId: 'auction-id',
        effectiveCloseAt: '2026-07-14T20:00:00.000Z',
        lotId: 'lot-id',
        result: {
          status: 'sold',
          winnerAuctionRegistrationId: 'registration-id',
          winnerBidderProfileId: 'profile-id',
        },
        tenantId: 'tenant-id',
      },
    ],
    skipped: 0,
    sold: 1,
    status: 'completed',
    overdueOpenLots: 2,
  };
  const handler = createCloseWorkerHandler({
    clientFactory: () => stubClient(summary, queries),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: (entry) => logs.push(entry),
    now: (() => {
      const values = [1000, 1042];
      return () => values.shift() ?? 1042;
    })(),
  });

  const result = await handler(
    { request_id: 'worker-request', batchLimit: 25 },
    {
      awsRequestId: 'lambda-request',
    },
  );

  assert.equal(result, summary);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].queryText, 'select close_due_lots($1, $2) as close_due_lots');
  assert.deepEqual(queries[0].values, [25, 'worker-request']);
  assert.equal(
    logs.some((entry) => entry.action === 'close_worker.lot_result'),
    true,
  );
  assert.equal(
    logs.some((entry) => entry['lots.close.processed.count'] === 2),
    true,
  );
  assert.equal(
    logs.some((entry) => entry['lots.open.overdue.count'] === 2),
    true,
  );
});

test('close worker keeps partial failures visible without throwing', async () => {
  const logs: Record<string, unknown>[] = [];
  const summary: CloseDueLotsSummary = {
    failed: 1,
    passed: 0,
    processed: 2,
    requestId: 'partial-request',
    results: [
      {
        auctionId: 'auction-id',
        lotId: 'lot-id',
        result: {
          message: 'inconsistent lot current leader state',
          status: 'failed',
        },
        tenantId: 'tenant-id',
      },
    ],
    skipped: 0,
    sold: 1,
    status: 'completed',
  };
  const handler = createCloseWorkerHandler({
    clientFactory: () => stubClient(summary),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: (entry) => logs.push(entry),
  });

  const result = await handler(
    { requestId: 'partial-request' },
    { awsRequestId: 'lambda-request' },
  );

  assert.equal(result.failed, 1);
  assert.equal(
    logs.some(
      (entry) => entry.action === 'close_worker.invoke' && entry.result === 'partial_failure',
    ),
    true,
  );
});

test('close worker propagates full invocation failures after structured logging', async () => {
  const logs: Record<string, unknown>[] = [];
  const handler = createCloseWorkerHandler({
    clientFactory: () => ({
      async connect() {
        throw new Error('database unavailable');
      },
      async end() {},
      async query() {
        throw new Error('unreachable');
      },
    }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: (entry) => logs.push(entry),
  });

  await assert.rejects(
    handler({ request_id: 'failed-request' }, { awsRequestId: 'lambda-request' }),
    /database unavailable/,
  );
  assert.equal(
    logs.some(
      (entry) =>
        entry.action === 'close_worker.invoke' &&
        entry.result === 'error' &&
        entry.request_id === 'failed-request',
    ),
    true,
  );
  assert.equal(
    logs.some((entry) => entry['lots.close.failed.count'] === 1),
    true,
  );
});

test('close worker uses invocation id as request id fallback and caps batch limit', async () => {
  const queries: StubQuery[] = [];
  const summary: CloseDueLotsSummary = {
    failed: 0,
    passed: 0,
    processed: 0,
    requestId: 'lambda-request',
    skipped: 0,
    sold: 0,
    status: 'completed',
  };
  const handler = createCloseWorkerHandler({
    clientFactory: () => stubClient(summary, queries),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: () => {},
  });

  await handler({ batchLimit: 500 }, { awsRequestId: 'lambda-request' });

  assert.deepEqual(queries[0].values, [50, 'lambda-request']);
});

test('close worker database URL reuses secret-derived connection string within TTL', async () => {
  useDeployedDatabaseEnv();
  let currentTimeMs = 1_000;
  let fetchCount = 0;
  Date.now = () => currentTimeMs;
  SecretsManagerClient.prototype.send = async () => {
    fetchCount += 1;
    return {
      SecretString: JSON.stringify({
        password: `worker-password-${fetchCount}`,
        username: 'auctionpro_worker',
      }),
    } as never;
  };

  const first = await closeWorkerDatabaseConnectionString();
  currentTimeMs += 60_000;
  const second = await closeWorkerDatabaseConnectionString();

  assert.equal(fetchCount, 1);
  assert.equal(first, second);
  assert.match(first, /worker-password-1/);
});

test('close worker database URL refreshes secret-derived connection string after TTL', async () => {
  useDeployedDatabaseEnv();
  let currentTimeMs = 1_000;
  let fetchCount = 0;
  Date.now = () => currentTimeMs;
  SecretsManagerClient.prototype.send = async () => {
    fetchCount += 1;
    return {
      SecretString: JSON.stringify({
        password: `worker-password-${fetchCount}`,
        username: 'auctionpro_worker',
      }),
    } as never;
  };

  const first = await closeWorkerDatabaseConnectionString();
  currentTimeMs += 5 * 60 * 1000 + 1;
  const second = await closeWorkerDatabaseConnectionString();

  assert.equal(fetchCount, 2);
  assert.notEqual(first, second);
  assert.match(second, /worker-password-2/);
});

test('close worker database URL prefers explicit env URL without reading Secrets Manager', async () => {
  process.env = {
    ...originalEnv,
    APP_ENV: 'dev',
    CLOSE_WORKER_DATABASE_URL: 'postgres://explicit-close-worker@example.test/auctionpro',
  };
  SecretsManagerClient.prototype.send = async () => {
    throw new Error('Secrets Manager should not be called for explicit close worker URL.');
  };

  assert.equal(
    await closeWorkerDatabaseConnectionString(),
    'postgres://explicit-close-worker@example.test/auctionpro',
  );
});

function useDeployedDatabaseEnv(): void {
  process.env = {
    ...originalEnv,
    APP_ENV: 'dev',
    DB_NAME: 'auctionpro',
    DB_PORT: '5432',
    DB_PROXY_ENDPOINT: 'proxy.example.test',
    DB_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:worker',
  };
  delete process.env.CLOSE_WORKER_DATABASE_URL;
  delete process.env.WORKER_DATABASE_URL;
}
