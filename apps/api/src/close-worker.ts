import { randomUUID } from 'node:crypto';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { Client } from 'pg';
import { publishBroadcastWakeups } from './broadcast-wakeup.ts';
import {
  appEnvironment,
  deployedLambdaDatabaseConfig,
  isLocalOrTestEnvironment,
} from '../../../packages/shared/src/index.ts';

interface CloseWorkerEvent {
  batchLimit?: number;
  request_id?: string;
  requestId?: string;
}

interface CloseWorkerContext {
  awsRequestId: string;
}

interface QueryClient {
  connect(): Promise<unknown>;
  end(): Promise<unknown>;
  query(queryText: string, values?: unknown[]): Promise<{ rows: CloseDueLotsRow[] }>;
}

interface CloseDueLotsRow {
  close_due_lots: CloseDueLotsSummary;
}

export interface CloseDueLotsSummary {
  failed: number;
  passed: number;
  processed: number;
  requestId: string;
  results?: CloseLotResult[];
  skipped: number;
  sold: number;
  status: string;
  auctionsClosed?: number;
  overdueOpenLots?: number;
}

export interface CloseLotResult {
  auctionId?: string;
  effectiveCloseAt?: string;
  lotId?: string;
  result?: {
    finalSaleAmount?: string | number;
    message?: string;
    reason?: string;
    status?: string;
    winnerAuctionRegistrationId?: string;
    winnerBidderProfileId?: string;
  };
  tenantId?: string;
}

interface CloseWorkerDependencies {
  clientFactory?: (connectionString: string) => QueryClient;
  connectionStringProvider?: () => Promise<string>;
  log?: (entry: Record<string, unknown>) => void;
  now?: () => number;
}

const namespace = 'AuctionPro/CloseWorker';
const defaultBatchLimit = 50;
const maxBatchLimit = 50;
const connectionStringCacheTtlMs = 5 * 60 * 1000;
const secretsManager = new SecretsManagerClient({});
let cachedConnectionString:
  | {
      connectionString: string;
      fetchedAt: number;
    }
  | undefined;

export async function handler(
  event: CloseWorkerEvent = {},
  context: CloseWorkerContext,
): Promise<CloseDueLotsSummary> {
  return createCloseWorkerHandler()(event, context);
}

export function createCloseWorkerHandler(dependencies: CloseWorkerDependencies = {}) {
  return async (
    event: CloseWorkerEvent = {},
    context: CloseWorkerContext,
  ): Promise<CloseDueLotsSummary> => {
    const startedAt = dependencies.now?.() ?? Date.now();
    const requestId = requestIdFromEvent(event, context);
    const batchLimit = batchLimitFromEvent(event);
    const log = dependencies.log ?? ((entry) => console.log(JSON.stringify(entry)));

    try {
      const connectionString = await (dependencies.connectionStringProvider?.() ??
        closeWorkerDatabaseConnectionString());
      const clientFactory =
        dependencies.clientFactory ??
        ((url: string) => new Client({ connectionString: url }) as QueryClient);
      const client = clientFactory(connectionString);

      try {
        await client.connect();
        const result = await client.query('select close_due_lots($1, $2) as close_due_lots', [
          batchLimit,
          requestId,
        ]);
        const summary = result.rows[0]?.close_due_lots;

        if (!summary) {
          throw new Error('close_due_lots returned no summary');
        }
        await publishBroadcastWakeups(
          (summary.results || []).flatMap((item) => {
            const ids =
              item.result && typeof item.result === 'object'
                ? (item.result as Record<string, unknown>).broadcastOutboxIds
                : [];
            return Array.isArray(ids) ? ids : [];
          }),
          requestId,
          log,
        );

        const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
        logSummary(log, summary, requestId, context.awsRequestId, durationMs);
        logMetrics(log, summary, durationMs);

        return summary;
      } finally {
        await client.end();
      }
    } catch (error) {
      const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
      const errorMessage = error instanceof Error ? error.message : 'unknown close worker error';

      log({
        action: 'close_worker.invoke',
        duration_ms: durationMs,
        error_reason: errorMessage,
        lambda_invocation_id: context.awsRequestId,
        request_id: requestId,
        result: 'error',
      });
      logMetrics(
        log,
        {
          failed: 1,
          passed: 0,
          processed: 0,
          requestId,
          skipped: 0,
          sold: 0,
          status: 'failed',
        },
        durationMs,
        isWinningCountInvariantError(error) ? 1 : 0,
      );

      throw error;
    }
  };
}

function requestIdFromEvent(event: CloseWorkerEvent, context: CloseWorkerContext): string {
  return event.request_id || event.requestId || context.awsRequestId || randomUUID();
}

function batchLimitFromEvent(event: CloseWorkerEvent): number {
  if (event.batchLimit === undefined) {
    return defaultBatchLimit;
  }

  if (!Number.isInteger(event.batchLimit) || event.batchLimit < 1) {
    return defaultBatchLimit;
  }

  return Math.min(event.batchLimit, maxBatchLimit);
}

export async function closeWorkerDatabaseConnectionString(): Promise<string> {
  if (process.env.CLOSE_WORKER_DATABASE_URL) {
    return process.env.CLOSE_WORKER_DATABASE_URL;
  }

  if (process.env.WORKER_DATABASE_URL) {
    return process.env.WORKER_DATABASE_URL;
  }

  if (
    cachedConnectionString &&
    Date.now() - cachedConnectionString.fetchedAt < connectionStringCacheTtlMs
  ) {
    return cachedConnectionString.connectionString;
  }

  if (isLocalOrTestEnvironment(appEnvironment())) {
    return 'postgres://auctionpro_worker:local_worker_password@localhost:5432/auctionpro';
  }

  const config = deployedLambdaDatabaseConfig();
  const result = await secretsManager.send(
    new GetSecretValueCommand({
      SecretId: config.dbSecretArn,
    }),
  );
  const secret = JSON.parse(result.SecretString || '{}') as {
    password?: string;
    username?: string;
  };

  if (!secret.username || !secret.password) {
    throw new Error('Worker database secret shape is invalid.');
  }

  const connectionString = [
    'postgres://',
    encodeURIComponent(secret.username),
    ':',
    encodeURIComponent(secret.password),
    '@',
    config.dbProxyEndpoint,
    ':',
    String(config.dbPort),
    '/',
    encodeURIComponent(config.dbName),
    '?sslmode=require',
  ].join('');
  cachedConnectionString = {
    connectionString,
    fetchedAt: Date.now(),
  };

  return connectionString;
}

export function resetCloseWorkerDatabaseConnectionStringCacheForTests(): void {
  cachedConnectionString = undefined;
}

function logSummary(
  log: (entry: Record<string, unknown>) => void,
  summary: CloseDueLotsSummary,
  requestId: string,
  invocationId: string,
  durationMs: number,
): void {
  log({
    action: 'close_worker.invoke',
    duration_ms: durationMs,
    failed: summary.failed,
    lambda_invocation_id: invocationId,
    passed: summary.passed,
    processed: summary.processed,
    request_id: requestId,
    result: summary.failed > 0 ? 'partial_failure' : 'ok',
    skipped: summary.skipped,
    sold: summary.sold,
    status: summary.status,
  });

  for (const item of summary.results ?? []) {
    log({
      action: 'close_worker.lot_result',
      auction_id: item.auctionId,
      effective_close_at: item.effectiveCloseAt,
      error_reason: item.result?.message,
      final_sale_amount: item.result?.finalSaleAmount,
      lambda_invocation_id: invocationId,
      lot_id: item.lotId,
      request_id: requestId,
      result: item.result?.status,
      result_reason: item.result?.reason,
      tenant_id: item.tenantId,
      winner_auction_registration_id: item.result?.winnerAuctionRegistrationId,
      winner_bidder_profile_id: item.result?.winnerBidderProfileId,
    });
  }
}

function logMetrics(
  log: (entry: Record<string, unknown>) => void,
  summary: CloseDueLotsSummary,
  durationMs: number,
  winningCountInvariantFailures = 0,
): void {
  log({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Service']],
          Metrics: [
            { Name: 'lots.close.processed.count', Unit: 'Count' },
            { Name: 'lots.closed.sold.count', Unit: 'Count' },
            { Name: 'lots.closed.passed.count', Unit: 'Count' },
            { Name: 'lots.close.skipped.count', Unit: 'Count' },
            { Name: 'lots.close.failed.count', Unit: 'Count' },
            { Name: 'winning_lot_count.invariant_failure.count', Unit: 'Count' },
            { Name: 'lots.open.overdue.count', Unit: 'Count' },
            { Name: 'auctions.closed.count', Unit: 'Count' },
            { Name: 'close_worker.duration_ms', Unit: 'Milliseconds' },
          ],
          Namespace: namespace,
        },
      ],
      Timestamp: Date.now(),
    },
    Service: 'close-worker',
    'auctions.closed.count': summary.auctionsClosed ?? 0,
    'close_worker.duration_ms': durationMs,
    'lots.close.failed.count': summary.failed,
    'winning_lot_count.invariant_failure.count': winningCountInvariantFailures,
    'lots.close.processed.count': summary.processed,
    'lots.close.skipped.count': summary.skipped,
    'lots.closed.passed.count': summary.passed,
    'lots.closed.sold.count': summary.sold,
    'lots.open.overdue.count': summary.overdueOpenLots ?? 0,
  });
}

function isWinningCountInvariantError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('auction_registration_winning_lot_count_invariant_chk')
  );
}
