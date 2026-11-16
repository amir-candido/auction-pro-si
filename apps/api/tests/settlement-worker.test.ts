import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSettlementWorkerHandler,
  resetSettlementWorkerDatabaseConnectionStringCacheForTests,
  type ClaimedSettlementJob,
} from '../src/settlement-worker.ts';

test.afterEach(() => resetSettlementWorkerDatabaseConnectionStringCacheForTests());

test('settlement worker recovers, claims, processes, and emits bounded metrics', async () => {
  const queries: Array<{ text: string; values?: unknown[] }> = [];
  const logs: Record<string, unknown>[] = [];
  const job: ClaimedSettlementJob = {
    id: 'job-1',
    tenant_id: 'tenant-1',
    auction_id: 'auction-1',
    attempt_count: 1,
    claim_token: 'token-1',
    lease_expires_at: '2026-09-18T20:00:00.000Z',
  };
  let claimCalls = 0;
  const handler = createSettlementWorkerHandler({
    clientFactory: () => ({
      async connect() {},
      async end() {},
      async query<T>(text: string, values?: unknown[]) {
        queries.push({ text, values });
        if (text.includes('recover_stale'))
          return { rows: [{ recover_stale_settlement_jobs: 2 }] as T[] };
        if (text.includes('claim_settlement')) {
          claimCalls += 1;
          return { rows: (claimCalls === 1 ? [job] : []) as T[] };
        }
        if (text.includes('process_claimed')) {
          return {
            rows: [
              {
                process_claimed_settlement_job: {
                  status: 'completed',
                  invoiceCount: 1,
                  lineCount: 2,
                  winnerCount: 1,
                },
              },
            ] as T[],
          };
        }
        if (text.includes('settlement_job_operational_counts')) {
          return {
            rows: [
              {
                pending_count: 0,
                processing_count: 0,
                stale_processing_count: 0,
                retrying_count: 0,
                completed_count: 1,
                failed_count: 0,
              },
            ] as T[],
          };
        }
        throw new Error(`unexpected query: ${text}`);
      },
    }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: (entry) => logs.push(entry),
  });

  const result = await handler(
    { batchLimit: 10, leaseSeconds: 120, request_id: 'settlement-request' },
    {
      awsRequestId: 'lambda-request',
      getRemainingTimeInMillis: () => 59_000,
    },
  );

  assert.deepEqual(result, {
    claimed_count: 1,
    completed_count: 1,
    failed_count: 0,
    request_id: 'settlement-request',
    recovered_count: 2,
    retrying_count: 0,
    stale_processing_count: 0,
    status: 'completed',
    time_budget_exhausted_count: 0,
    operational_counts: {
      pending_count: 0,
      processing_count: 0,
      stale_processing_count: 0,
      retrying_count: 0,
      completed_count: 1,
      failed_count: 0,
    },
  });
  assert.deepEqual(queries[0], {
    text: 'select recover_stale_settlement_jobs($1) as recover_stale_settlement_jobs',
    values: [10],
  });
  assert.deepEqual(queries[1], {
    text: 'select * from claim_settlement_jobs($1, $2)',
    values: [5, 120],
  });
  assert.deepEqual(queries[2], {
    text: 'select process_claimed_settlement_job($1, $2, $3)',
    values: ['job-1', 'token-1', 'settlement-request'],
  });
  assert.equal(
    logs.some((entry) => entry.action === 'settlement_worker.invoke'),
    true,
  );
  assert.equal(
    logs.some((entry) => entry['settlement_worker.completed.count'] === 1),
    true,
  );
  assert.equal(
    logs.some(
      (entry) =>
        entry.action === 'settlement_worker.job' && entry.lambda_invocation_id === 'lambda-request',
    ),
    true,
  );
});

test('settlement worker retries a failed claimed job without leaking invoice details', async () => {
  const logs: Record<string, unknown>[] = [];
  let claimCalls = 0;
  const handler = createSettlementWorkerHandler({
    clientFactory: () => ({
      async connect() {},
      async end() {},
      async query<T>(text: string) {
        if (text.includes('recover_stale'))
          return { rows: [{ recover_stale_settlement_jobs: 0 }] as T[] };
        if (text.includes('claim_settlement')) {
          claimCalls += 1;
          return {
            rows: (claimCalls === 1
              ? [
                  {
                    id: 'job-1',
                    tenant_id: 'tenant-1',
                    auction_id: 'auction-1',
                    attempt_count: 1,
                    claim_token: 'token-1',
                    lease_expires_at: 'later',
                  },
                ]
              : []) as T[],
          };
        }
        if (text.includes('process_claimed')) {
          throw new Error('invoice total 123.45 must not be logged');
        }
        if (text.includes('retry_settlement'))
          return { rows: [{ retry_settlement_job: 'retrying' }] as T[] };
        if (text.includes('settlement_job_operational_counts'))
          return { rows: [{ stale_processing_count: 0 }] as T[] };
        throw new Error(`unexpected query: ${text}`);
      },
    }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: (entry) => logs.push(entry),
  });

  const result = await handler({}, { awsRequestId: 'lambda-request' });
  assert.equal(result.retrying_count, 1);
  assert.equal(result.failed_count, 0);
  assert.equal(JSON.stringify(logs).includes('123.45'), false);
});

test('settlement worker stops claiming when Lambda time is nearly exhausted', async () => {
  let claimCalled = false;
  const handler = createSettlementWorkerHandler({
    clientFactory: () => ({
      async connect() {},
      async end() {},
      async query<T>(text: string) {
        if (text.includes('recover_stale'))
          return { rows: [{ recover_stale_settlement_jobs: 0 }] as T[] };
        if (text.includes('settlement_job_operational_counts'))
          return { rows: [{ stale_processing_count: 0 }] as T[] };
        claimCalled = true;
        return { rows: [] as T[] };
      },
    }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: () => {},
  });

  const result = await handler(
    {},
    {
      awsRequestId: 'lambda-request',
      getRemainingTimeInMillis: () => 9_999,
    },
  );
  assert.equal(claimCalled, false);
  assert.equal(result.time_budget_exhausted_count, 1);
});
