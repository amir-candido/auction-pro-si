import assert from 'node:assert/strict';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import test from 'node:test';
import {
  createEmailWorkerHandler,
  createSesNotificationHandler,
  emailWorkerDatabaseConnectionString,
  resetEmailWorkerDatabaseConnectionStringCacheForTests,
  renderEmail,
  type ClaimedEmailRow,
  type EmailSender,
} from '../src/email-worker.ts';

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
  resetEmailWorkerDatabaseConnectionStringCacheForTests();
});

function row(overrides: Partial<ClaimedEmailRow> = {}): ClaimedEmailRow {
  return {
    dedupe_key: 'outbid:tenant:auction:lot:registration:bid',
    id: '00000000-0000-4000-8000-000000000101',
    payload: {
      auctionTitle: 'Summer Auction',
      lotTitle: 'Lot <One>',
      nextRequiredBidAmount: '130.00',
    },
    recipient_email: 'bidder@example.test',
    retry_count: 0,
    template_key: 'outbid_notification',
    tenant_id: '00000000-0000-4000-8000-000000000001',
    ...overrides,
  };
}

function stubClient(options: {
  claimed?: ClaimedEmailRow[];
  claimedBatches?: ClaimedEmailRow[][];
  recoveredCount?: number;
  markRetryingStatus?: string;
  markSent?: boolean;
  operationalMetrics?: {
    failed_count: number;
    processing_stuck_count: number;
    retry_backlog_count: number;
  };
  queries?: StubQuery[];
}) {
  const queries = options.queries || [];
  let claimBatchIndex = 0;
  return {
    async connect() {},
    async end() {},
    async query<T = Record<string, unknown>>(
      queryText: string,
      values?: unknown[],
    ): Promise<{ rows: T[] }> {
      queries.push({ queryText, values });

      if (queryText.includes('recover_stale_email_outbox_processing')) {
        return { rows: [{ recovered_count: options.recoveredCount || 0 } as T] };
      }
      if (queryText.includes('claim_email_outbox_batch')) {
        const claimed = options.claimedBatches
          ? (options.claimedBatches[claimBatchIndex++] ?? [])
          : claimBatchIndex++ === 0
            ? options.claimed || []
            : [];
        return { rows: claimed as T[] };
      }
      if (queryText.includes('email_outbox_operational_counts')) {
        return {
          rows: [
            (options.operationalMetrics || {
              failed_count: 0,
              processing_stuck_count: 0,
              retry_backlog_count: 0,
            }) as T,
          ],
        };
      }
      if (queryText.includes('mark_email_outbox_sent')) {
        return { rows: [{ marked: options.markSent ?? true } as T] };
      }
      if (queryText.includes('mark_email_outbox_retrying')) {
        return { rows: [{ status: options.markRetryingStatus || 'retrying' } as T] };
      }
      if (
        queryText.includes('mark_email_outbox_failed') ||
        queryText.includes('mark_email_outbox_bounced') ||
        queryText.includes('mark_email_outbox_complained')
      ) {
        return { rows: [{ marked: true } as T] };
      }

      throw new Error(`Unexpected query: ${queryText}`);
    },
  };
}

test('email worker sends claimed rows and marks them sent through worker function', async () => {
  const logs: Record<string, unknown>[] = [];
  const queries: StubQuery[] = [];
  const sentMessages: unknown[] = [];
  const sender: EmailSender = {
    async sendEmail(message) {
      sentMessages.push(message);
      return { messageId: 'ses-message-1' };
    },
  };
  const handler = createEmailWorkerHandler({
    clientFactory: () => stubClient({ claimed: [row()], queries }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: sender,
    log: (entry) => logs.push(entry),
    now: (() => {
      const values = [1000, 1042];
      return () => values.shift() ?? 1042;
    })(),
  });

  const result = await handler(
    { batchLimit: 5, request_id: 'email-worker-success' },
    {
      awsRequestId: 'lambda-request',
    },
  );

  assert.deepEqual(
    queries.map((query) => query.queryText),
    [
      'select recover_stale_email_outbox_processing($1, $2) as recovered_count',
      'select * from claim_email_outbox_batch($1, $2)',
      'select mark_email_outbox_sent($1::uuid, $2::uuid, now()) as marked',
      `
    select retry_backlog_count, processing_stuck_count, failed_count
    from email_outbox_operational_counts()
    `,
    ],
  );
  assert.deepEqual(queries[0].values, [5, 300]);
  assert.deepEqual(queries[1].values, [5, 'email-worker-success']);
  assert.equal(sentMessages.length, 1);
  assert.equal(result.sent_count, 1);
  assert.equal(result.claimed_count, 1);
  assert.equal(
    logs.some((entry) => entry.ses_message_id === 'ses-message-1'),
    true,
  );
  const metricsLog = logs.find((entry) => '_aws' in entry) as
    | {
        _aws?: {
          CloudWatchMetrics?: Array<{ Metrics: Array<{ Name: string }>; Namespace: string }>;
        };
        [key: string]: unknown;
      }
    | undefined;
  assert.notEqual(metricsLog, undefined);
  assert.deepEqual(metricsLog?._aws?.CloudWatchMetrics?.map((metric) => metric.Namespace).sort(), [
    'AuctionPro/EmailOutbox',
    'AuctionPro/EmailWorker',
  ]);
  assert.deepEqual(
    metricsLog?._aws?.CloudWatchMetrics?.flatMap((metric) =>
      metric.Metrics.map((item) => item.Name),
    ).sort(),
    [
      'email_outbox.failed.count',
      'email_outbox.processing.stuck.count',
      'email_outbox.retry_backlog.count',
      'email_worker.claimed.count',
      'email_worker.duration_ms',
      'email_worker.failed.count',
      'email_worker.recovered.count',
      'email_worker.retrying.count',
      'email_worker.sent.count',
      'email_worker.time_budget_exhausted.count',
    ],
  );
  assert.equal(metricsLog?.['email_outbox.retry_backlog.count'], 0);
  assert.equal(metricsLog?.['email_outbox.processing.stuck.count'], 0);
  assert.equal(metricsLog?.['email_outbox.failed.count'], 0);
  assert.equal(JSON.stringify(logs).includes('bidder@example.test'), false);
  assert.equal(JSON.stringify(logs).includes('Lot <One>'), false);
});

test('email worker recovers stale processing rows before claiming and emits recovery telemetry', async () => {
  const logs: Record<string, unknown>[] = [];
  const queries: StubQuery[] = [];
  const handler = createEmailWorkerHandler({
    clientFactory: () => stubClient({ recoveredCount: 2, queries }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: {
      async sendEmail() {
        return {};
      },
    },
    log: (entry) => logs.push(entry),
  });

  const result = await handler({}, { awsRequestId: 'email-worker-recovery' });

  assert.equal(result.recovered_count, 2);
  assert.equal(queries[0].queryText.includes('recover_stale_email_outbox_processing'), true);
  assert.equal(queries[1].queryText.includes('claim_email_outbox_batch'), true);
  assert.equal(
    logs.some((entry) => entry.recovered_count === 2),
    true,
  );
  const metrics = logs.find((entry) => '_aws' in entry);
  assert.equal(metrics?.['email_worker.recovered.count'], 2);
});

test('email worker stops before claiming when Lambda time is inside the safety buffer', async () => {
  const logs: Record<string, unknown>[] = [];
  const queries: StubQuery[] = [];
  const handler = createEmailWorkerHandler({
    clientFactory: () => stubClient({ claimed: [row()], queries }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: {
      async sendEmail() {
        return {};
      },
    },
    log: (entry) => logs.push(entry),
  });

  const result = await handler(
    { batchLimit: 12 },
    {
      awsRequestId: 'email-worker-time-budget',
      getRemainingTimeInMillis: () => 10_000,
    },
  );

  assert.equal(result.claimed_count, 0);
  assert.equal(result.time_budget_exhausted_count, 1);
  assert.equal(
    queries.some((query) => query.queryText.includes('claim_email_outbox_batch')),
    false,
  );
  const metrics = logs.find((entry) => '_aws' in entry);
  assert.equal(metrics?.['email_worker.time_budget_exhausted.count'], 1);
});

test('email worker claims work in five-row chunks up to the requested batch limit', async () => {
  const queries: StubQuery[] = [];
  const firstChunk = Array.from({ length: 5 }, (_, index) =>
    row({ id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}` }),
  );
  const secondChunk = Array.from({ length: 5 }, (_, index) =>
    row({ id: `00000000-0000-4000-8000-0000000002${String(index).padStart(2, '0')}` }),
  );
  const handler = createEmailWorkerHandler({
    clientFactory: () => stubClient({ claimedBatches: [firstChunk, secondChunk], queries }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: {
      async sendEmail() {
        return {};
      },
    },
    log: () => {},
  });

  const result = await handler({ batchLimit: 10 }, { awsRequestId: 'email-worker-chunks' });

  assert.equal(result.claimed_count, 10);
  assert.equal(result.sent_count, 10);
  assert.deepEqual(
    queries
      .filter((query) => query.queryText.includes('claim_email_outbox_batch'))
      .map((query) => query.values),
    [
      [5, 'email-worker-chunks'],
      [5, 'email-worker-chunks'],
    ],
  );
});

test('email worker leaves later chunks unclaimed when its time budget is exhausted', async () => {
  const queries: StubQuery[] = [];
  const firstChunk = Array.from({ length: 5 }, (_, index) =>
    row({ id: `00000000-0000-4000-8000-0000000003${String(index).padStart(2, '0')}` }),
  );
  let timeBudgetChecks = 0;
  const handler = createEmailWorkerHandler({
    clientFactory: () => stubClient({ claimedBatches: [firstChunk], queries }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: {
      async sendEmail() {
        return {};
      },
    },
    log: () => {},
  });

  const result = await handler(
    { batchLimit: 10 },
    {
      awsRequestId: 'email-worker-chunk-time-budget',
      getRemainingTimeInMillis: () => (timeBudgetChecks++ === 0 ? 60_000 : 10_000),
    },
  );

  assert.equal(result.claimed_count, 5);
  assert.equal(result.sent_count, 5);
  assert.equal(result.time_budget_exhausted_count, 1);
  assert.equal(
    queries.filter((query) => query.queryText.includes('claim_email_outbox_batch')).length,
    1,
  );
});

test('email worker maps transient SES failures to retrying with backoff function', async () => {
  const logs: Record<string, unknown>[] = [];
  const queries: StubQuery[] = [];
  const sender: EmailSender = {
    async sendEmail() {
      const error = new Error('too many requests') as Error & { name: string };
      error.name = 'ThrottlingException';
      throw error;
    },
  };
  const handler = createEmailWorkerHandler({
    clientFactory: () =>
      stubClient({
        claimed: [row()],
        operationalMetrics: {
          failed_count: 0,
          processing_stuck_count: 0,
          retry_backlog_count: 4,
        },
        queries,
      }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: sender,
    log: (entry) => logs.push(entry),
  });

  const result = await handler({}, { awsRequestId: 'lambda-request' });

  assert.equal(result.retrying_count, 1);
  assert.equal(
    queries.some((query) => query.queryText.includes('mark_email_outbox_retrying')),
    true,
  );
  const metricsLog = logs.find((entry) => '_aws' in entry);
  assert.equal(metricsLog?.['email_outbox.retry_backlog.count'], 4);
  assert.equal(metricsLog?.['email_outbox.failed.count'], 0);
  const retryQuery = queries.find((query) =>
    query.queryText.includes('mark_email_outbox_retrying'),
  );
  assert.deepEqual(retryQuery?.values?.slice(2), ['ThrottlingException', 5, 60]);
});

test('email worker logs allowlisted AWS response metadata without error message contents', async () => {
  const logs: Record<string, unknown>[] = [];
  const sender: EmailSender = {
    async sendEmail() {
      const error = new Error('denied for bidder@example.test: private policy detail') as Error & {
        $metadata: Record<string, unknown>;
        name: string;
      };
      error.name = 'AccessDenied';
      error.$metadata = {
        cfId: 'do-not-log-cloudfront-id',
        extendedRequestId: 'do-not-log-extended-id',
        httpStatusCode: 403,
        requestId: 'ses-request-123',
      };
      throw error;
    },
  };
  const handler = createEmailWorkerHandler({
    clientFactory: () => stubClient({ claimed: [row()], queries: [] }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: sender,
    log: (entry) => logs.push(entry),
  });

  const result = await handler({}, { awsRequestId: 'lambda-access-denied' });

  assert.equal(result.retrying_count, 1);
  const rowLog = logs.find((entry) => entry.action === 'email_worker.row');
  assert.equal(rowLog?.error_code, 'AccessDenied');
  assert.equal(rowLog?.aws_http_status_code, 403);
  assert.equal(rowLog?.aws_request_id, 'ses-request-123');
  const serializedLogs = JSON.stringify(logs);
  assert.equal(serializedLogs.includes('bidder@example.test'), false);
  assert.equal(serializedLogs.includes('private policy detail'), false);
  assert.equal(serializedLogs.includes('do-not-log-cloudfront-id'), false);
  assert.equal(serializedLogs.includes('do-not-log-extended-id'), false);
});

test('email worker maps permanent SES failures to failed', async () => {
  const logs: Record<string, unknown>[] = [];
  const queries: StubQuery[] = [];
  const sender: EmailSender = {
    async sendEmail() {
      const error = new Error('message rejected') as Error & { name: string };
      error.name = 'MessageRejected';
      throw error;
    },
  };
  const handler = createEmailWorkerHandler({
    clientFactory: () =>
      stubClient({
        claimed: [row()],
        operationalMetrics: {
          failed_count: 7,
          processing_stuck_count: 2,
          retry_backlog_count: 0,
        },
        queries,
      }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: sender,
    log: (entry) => logs.push(entry),
  });

  const result = await handler({}, { awsRequestId: 'lambda-request' });

  assert.equal(result.failed_count, 1);
  assert.equal(
    queries.some((query) => query.queryText.includes('mark_email_outbox_failed')),
    true,
  );
  const metricsLog = logs.find((entry) => '_aws' in entry);
  assert.equal(metricsLog?.['email_outbox.retry_backlog.count'], 0);
  assert.equal(metricsLog?.['email_outbox.processing.stuck.count'], 2);
  assert.equal(metricsLog?.['email_outbox.failed.count'], 7);
});

test('email worker counts max-attempt retry transition that flips to failed', async () => {
  const sender: EmailSender = {
    async sendEmail() {
      const error = new Error('temporary') as Error & { name: string };
      error.name = 'ServiceUnavailable';
      throw error;
    },
  };
  const handler = createEmailWorkerHandler({
    clientFactory: () =>
      stubClient({
        claimed: [row({ retry_count: 4 })],
        markRetryingStatus: 'failed',
      }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: sender,
    log: () => {},
  });

  const result = await handler({}, { awsRequestId: 'lambda-request' });
  assert.equal(result.failed_count, 1);
  assert.equal(result.retrying_count, 0);
});

test('email worker does not send another email when mark sent reports already final', async () => {
  const handler = createEmailWorkerHandler({
    clientFactory: () => stubClient({ claimed: [row()], markSent: false }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: {
      async sendEmail() {
        return { messageId: 'ses-message-duplicate' };
      },
    },
    log: () => {},
  });

  const result = await handler({}, { awsRequestId: 'lambda-request' });
  assert.equal(result.skipped_count, 1);
  assert.equal(result.sent_count, 0);
});

test('email renderer creates safe simple bodies for supported templates', () => {
  const rendered = renderEmail(row());
  assert.equal(rendered.to, 'bidder@example.test');
  assert.match(rendered.subject, /outbid/);
  assert.equal(rendered.htmlBody.includes('<One>'), false);
  assert.equal(rendered.htmlBody.includes('&lt;One&gt;'), true);

  assert.match(renderEmail(row({ template_key: 'lot_sold_winner' })).textBody, /won/);
  assert.match(renderEmail(row({ template_key: 'auction_closed_summary' })).textBody, /closed/);
  assert.match(
    renderEmail(
      row({
        template_key: 'winner_invoice',
        payload: {
          invoiceNumber: '2026-0001',
          auctionTitle: 'Summer Auction',
          currency: 'CAD',
          total: '12.43',
          paymentTerms: 'Pay within 7 days',
          lines: [],
        },
      }),
    ).subject,
    /Invoice 2026-0001/,
  );
  const digest = renderEmail(
    row({
      template_key: 'settlement_staff_digest',
      payload: {
        auctionTitle: 'Summer Auction',
        invoiceCount: 2,
        currency: 'CAD',
      },
    }),
  );
  assert.match(digest.textBody, /2 settlement invoices/);
});

test('email worker loads winner invoice content through the relational snapshot boundary', async () => {
  const queries: StubQuery[] = [];
  const senderMessages: string[] = [];
  const invoiceRow = row({
    template_key: 'invoice_winner',
    invoice_id: '00000000-0000-4000-8000-000000000201',
    payload: { invoiceId: 'untrusted-payload-id' },
  });
  const client = stubClient({ claimed: [invoiceRow], queries });
  const originalQuery = client.query;
  client.query = async <T = Record<string, unknown>>(queryText: string, values?: unknown[]) => {
    if (queryText.includes('load_claimed_invoice_email_snapshot')) {
      queries.push({ queryText, values });
      return {
        rows: [
          {
            snapshot: {
              invoiceNumber: '2026-0002',
              auctionTitle: 'Immutable Auction',
              currency: 'CAD',
              total: '20.00',
              paymentTerms: 'Pay within 7 days',
              lines: [],
            },
          } as T,
        ],
      };
    }
    return originalQuery(queryText, values);
  };
  const handler = createEmailWorkerHandler({
    clientFactory: () => client,
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: {
      async sendEmail(message) {
        senderMessages.push(message.subject);
        return {};
      },
    },
    log: () => {},
  });

  await handler({}, { awsRequestId: 'invoice-snapshot-test' });
  assert.deepEqual(senderMessages, ['Invoice 2026-0002 from Immutable Auction']);
  assert.deepEqual(
    queries.find((query) => query.queryText.includes('load_claimed_invoice_email_snapshot'))
      ?.values,
    [invoiceRow.id],
  );
});

test('email worker records a stable safe category when the claimed invoice snapshot is missing', async () => {
  const queries: StubQuery[] = [];
  const logs: Record<string, unknown>[] = [];
  const invoiceRow = row({
    template_key: 'invoice_winner',
    invoice_id: '00000000-0000-4000-8000-000000000202',
    payload: { invoiceId: 'untrusted-payload-id' },
  });
  const client = stubClient({ claimed: [invoiceRow], queries });
  const originalQuery = client.query;
  client.query = async <T = Record<string, unknown>>(queryText: string, values?: unknown[]) => {
    if (queryText.includes('load_claimed_invoice_email_snapshot')) {
      queries.push({ queryText, values });
      return { rows: [{ snapshot: null } as T] };
    }
    return originalQuery(queryText, values);
  };
  const handler = createEmailWorkerHandler({
    clientFactory: () => client,
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    emailSender: {
      async sendEmail() {
        assert.fail('SES must not be called without a database invoice snapshot');
      },
    },
    log: (entry) => logs.push(entry),
  });

  const result = await handler({}, { awsRequestId: 'missing-invoice-snapshot-test' });

  assert.equal(result.failed_count, 0);
  assert.equal(result.retrying_count, 1);
  assert.equal(
    logs.find((entry) => entry.action === 'email_worker.row')?.error_code,
    'invoice_email_snapshot_unavailable',
  );
  assert.deepEqual(
    queries.find((query) => query.queryText.includes('load_claimed_invoice_email_snapshot'))
      ?.values,
    [invoiceRow.id],
  );
});

test('SES notification handler records bounce and complaint through worker functions', async () => {
  const queries: StubQuery[] = [];
  const handler = createSesNotificationHandler({
    clientFactory: () => stubClient({ queries }),
    connectionStringProvider: async () => 'postgres://worker@example.test/auctionpro',
    log: () => {},
  });

  const result = await handler(
    {
      Records: [
        {
          Sns: {
            Message: JSON.stringify({
              mail: {
                tags: {
                  email_outbox_id: ['00000000-0000-4000-8000-000000000101'],
                  tenant_id: ['00000000-0000-4000-8000-000000000001'],
                },
              },
              notificationType: 'Bounce',
            }),
          },
        },
        {
          Sns: {
            Message: JSON.stringify({
              mail: {
                tags: {
                  email_outbox_id: ['00000000-0000-4000-8000-000000000102'],
                  tenant_id: ['00000000-0000-4000-8000-000000000001'],
                },
              },
              notificationType: 'Complaint',
            }),
          },
        },
      ],
    },
    { awsRequestId: 'ses-notification' },
  );

  assert.equal(result.processed, 2);
  assert.equal(
    queries.some((query) => query.queryText.includes('mark_email_outbox_bounced')),
    true,
  );
  assert.equal(
    queries.some((query) => query.queryText.includes('mark_email_outbox_complained')),
    true,
  );
});

test('email worker database URL reuses secret-derived connection string within TTL', async () => {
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

  const first = await emailWorkerDatabaseConnectionString();
  currentTimeMs += 60_000;
  const second = await emailWorkerDatabaseConnectionString();

  assert.equal(fetchCount, 1);
  assert.equal(first, second);
  assert.match(first, /worker-password-1/);
});

test('email worker database URL refreshes secret-derived connection string after TTL', async () => {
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

  const first = await emailWorkerDatabaseConnectionString();
  currentTimeMs += 5 * 60 * 1000 + 1;
  const second = await emailWorkerDatabaseConnectionString();

  assert.equal(fetchCount, 2);
  assert.notEqual(first, second);
  assert.match(second, /worker-password-2/);
});

test('email worker database URL prefers explicit env URL without reading Secrets Manager', async () => {
  process.env = {
    ...originalEnv,
    APP_ENV: 'dev',
    EMAIL_WORKER_DATABASE_URL: 'postgres://explicit-email-worker@example.test/auctionpro',
  };
  SecretsManagerClient.prototype.send = async () => {
    throw new Error('Secrets Manager should not be called for explicit email worker URL.');
  };

  assert.equal(
    await emailWorkerDatabaseConnectionString(),
    'postgres://explicit-email-worker@example.test/auctionpro',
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
  delete process.env.EMAIL_WORKER_DATABASE_URL;
  delete process.env.WORKER_DATABASE_URL;
}
