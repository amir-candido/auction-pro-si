import { randomUUID } from 'node:crypto';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { Client } from 'pg';
import {
  appEnvironment,
  deployedLambdaDatabaseConfig,
  isLocalOrTestEnvironment,
} from '../../../packages/shared/src/index.ts';

interface SettlementWorkerEvent {
  batchLimit?: number;
  leaseSeconds?: number;
  request_id?: string;
  requestId?: string;
}

interface SettlementWorkerContext {
  awsRequestId: string;
  getRemainingTimeInMillis?: () => number;
}

interface QueryResult<T> {
  rows: T[];
}

interface QueryClient {
  connect(): Promise<unknown>;
  end(): Promise<unknown>;
  query<T = Record<string, unknown>>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface ClaimedSettlementJob {
  id: string;
  tenant_id: string;
  auction_id: string;
  attempt_count: number;
  claim_token: string;
  lease_expires_at: string;
}

interface SettlementJobCounts {
  pending_count: number;
  processing_count: number;
  stale_processing_count: number;
  retrying_count: number;
  completed_count: number;
  failed_count: number;
}

export interface SettlementWorkerSummary {
  claimed_count: number;
  completed_count: number;
  failed_count: number;
  request_id: string;
  recovered_count: number;
  retrying_count: number;
  stale_processing_count: number;
  status: 'completed';
  time_budget_exhausted_count: number;
  operational_counts?: SettlementJobCounts;
}

interface SettlementWorkerDependencies {
  clientFactory?: (connectionString: string) => QueryClient;
  connectionStringProvider?: () => Promise<string>;
  log?: (entry: Record<string, unknown>) => void;
  now?: () => number;
}

const namespace = 'AuctionPro/SettlementWorker';
const defaultBatchLimit = 20;
const maxBatchLimit = 50;
const claimChunkLimit = 5;
const defaultLeaseSeconds = 300;
const minimumRemainingTimeMs = 10_000;
const connectionStringCacheTtlMs = 5 * 60 * 1000;
const secretsManager = new SecretsManagerClient({});
let cachedConnectionString: { connectionString: string; fetchedAt: number } | undefined;

export async function handler(
  event: SettlementWorkerEvent = {},
  context: SettlementWorkerContext,
): Promise<SettlementWorkerSummary> {
  return createSettlementWorkerHandler()(event, context);
}

export function createSettlementWorkerHandler(dependencies: SettlementWorkerDependencies = {}) {
  return async (
    event: SettlementWorkerEvent = {},
    context: SettlementWorkerContext,
  ): Promise<SettlementWorkerSummary> => {
    const startedAt = dependencies.now?.() ?? Date.now();
    const requestId = event.request_id || event.requestId || context.awsRequestId || randomUUID();
    const batchLimit = boundedInteger(event.batchLimit, defaultBatchLimit, 1, maxBatchLimit);
    const leaseSeconds = boundedInteger(event.leaseSeconds, defaultLeaseSeconds, 30, 3600);
    const log = dependencies.log ?? ((entry) => console.log(JSON.stringify(entry)));
    const summary: SettlementWorkerSummary = {
      claimed_count: 0,
      completed_count: 0,
      failed_count: 0,
      request_id: requestId,
      recovered_count: 0,
      retrying_count: 0,
      stale_processing_count: 0,
      status: 'completed',
      time_budget_exhausted_count: 0,
    };

    try {
      const connectionString = await (dependencies.connectionStringProvider?.() ??
        settlementWorkerDatabaseConnectionString());
      const clientFactory =
        dependencies.clientFactory ??
        ((url: string) => new Client({ connectionString: url }) as QueryClient);
      const client = clientFactory(connectionString);

      try {
        await client.connect();
        summary.recovered_count = await recoverStaleJobs(client, batchLimit);
        let remainingClaimCapacity = batchLimit;

        while (remainingClaimCapacity > 0) {
          if (!hasTimeForAnotherClaim(context)) {
            summary.time_budget_exhausted_count = 1;
            break;
          }

          const claimLimit = Math.min(claimChunkLimit, remainingClaimCapacity);
          const claimed = await claimJobs(client, claimLimit, leaseSeconds);
          summary.claimed_count += claimed.length;

          for (const job of claimed) {
            await processClaimedJob(client, job, requestId, summary, log, context.awsRequestId);
          }

          remainingClaimCapacity -= claimed.length;
          if (claimed.length < claimLimit) break;
        }

        const counts = await loadOperationalCounts(client);
        summary.stale_processing_count = counts.stale_processing_count;
        summary.operational_counts = counts;
      } finally {
        await client.end();
      }

      const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
      logSummary(log, summary, durationMs, context.awsRequestId);
      logMetrics(log, summary, durationMs);
      return summary;
    } catch (error) {
      const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
      log({
        action: 'settlement_worker.invoke',
        duration_ms: durationMs,
        error_code: safeErrorCode(error),
        lambda_invocation_id: context.awsRequestId,
        request_id: requestId,
        result: 'error',
      });
      logMetrics(log, summary, durationMs);
      throw error;
    }
  };
}

async function recoverStaleJobs(client: QueryClient, limit: number): Promise<number> {
  const result = await client.query<{ recover_stale_settlement_jobs: number }>(
    'select recover_stale_settlement_jobs($1) as recover_stale_settlement_jobs',
    [limit],
  );
  return Number(result.rows[0]?.recover_stale_settlement_jobs ?? 0);
}

async function claimJobs(
  client: QueryClient,
  limit: number,
  leaseSeconds: number,
): Promise<ClaimedSettlementJob[]> {
  const result = await client.query<ClaimedSettlementJob>(
    'select * from claim_settlement_jobs($1, $2)',
    [limit, leaseSeconds],
  );
  return result.rows;
}

async function processClaimedJob(
  client: QueryClient,
  job: ClaimedSettlementJob,
  requestId: string,
  summary: SettlementWorkerSummary,
  log: (entry: Record<string, unknown>) => void,
  invocationId: string,
): Promise<void> {
  try {
    const result = await client.query('select process_claimed_settlement_job($1, $2, $3)', [
      job.id,
      job.claim_token,
      requestId,
    ]);
    summary.completed_count += 1;
    log({
      action: 'settlement_worker.job',
      attempt_count: job.attempt_count,
      job_id: job.id,
      lambda_invocation_id: invocationId,
      request_id: requestId,
      result: 'completed',
      tenant_id: job.tenant_id,
      worker_result: safeWorkerResult(result.rows[0]),
    });
  } catch (error) {
    const errorCode = safeErrorCode(error);
    try {
      const retryResult = await client.query<{ retry_settlement_job: string }>(
        'select retry_settlement_job($1, $2, $3, $4) as retry_settlement_job',
        [job.id, job.claim_token, errorCode, 'Settlement generation failed; retry scheduled.'],
      );
      const result = retryResult.rows[0]?.retry_settlement_job;
      if (result === 'failed') summary.failed_count += 1;
      else summary.retrying_count += 1;
      log({
        action: 'settlement_worker.job',
        attempt_count: job.attempt_count,
        error_code: errorCode,
        job_id: job.id,
        lambda_invocation_id: invocationId,
        request_id: requestId,
        result,
        tenant_id: job.tenant_id,
      });
    } catch (retryError) {
      summary.failed_count += 1;
      log({
        action: 'settlement_worker.job',
        attempt_count: job.attempt_count,
        error_code: errorCode,
        job_id: job.id,
        lambda_invocation_id: invocationId,
        request_id: requestId,
        retry_error_code: safeErrorCode(retryError),
        result: 'retry_failed',
        tenant_id: job.tenant_id,
      });
    }
  }
}

async function loadOperationalCounts(client: QueryClient): Promise<SettlementJobCounts> {
  const result = await client.query<SettlementJobCounts>(
    'select * from settlement_job_operational_counts()',
  );
  return (
    result.rows[0] ?? {
      pending_count: 0,
      processing_count: 0,
      stale_processing_count: 0,
      retrying_count: 0,
      completed_count: 0,
      failed_count: 0,
    }
  );
}

function hasTimeForAnotherClaim(context: SettlementWorkerContext): boolean {
  return (
    !context.getRemainingTimeInMillis || context.getRemainingTimeInMillis() > minimumRemainingTimeMs
  );
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  return Number.isInteger(value) && value !== undefined && value >= min
    ? Math.min(value, max)
    : fallback;
}

function safeErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'SETTLEMENT_WORKER_ERROR';
  const match = error.message.match(/[A-Z][A-Z0-9_]{2,}/);
  return match?.[0]?.slice(0, 100) ?? 'SETTLEMENT_GENERATION_FAILED';
}

function safeWorkerResult(
  row: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  const value = row?.process_claimed_settlement_job;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result = value as Record<string, unknown>;
  return {
    invoiceCount: result.invoiceCount,
    lineCount: result.lineCount,
    result: result.result,
    status: result.status,
    winnerCount: result.winnerCount,
  };
}

function logSummary(
  log: (entry: Record<string, unknown>) => void,
  summary: SettlementWorkerSummary,
  durationMs: number,
  invocationId: string,
): void {
  log({
    action: 'settlement_worker.invoke',
    claimed_count: summary.claimed_count,
    completed_count: summary.completed_count,
    duration_ms: durationMs,
    failed_count: summary.failed_count,
    lambda_invocation_id: invocationId,
    recovered_count: summary.recovered_count,
    request_id: summary.request_id,
    result: summary.failed_count > 0 ? 'partial_failure' : 'ok',
    retrying_count: summary.retrying_count,
    stale_processing_count: summary.stale_processing_count,
    time_budget_exhausted_count: summary.time_budget_exhausted_count,
    settlement_pending_count: summary.operational_counts?.pending_count ?? 0,
    settlement_processing_count: summary.operational_counts?.processing_count ?? 0,
    settlement_retrying_count: summary.operational_counts?.retrying_count ?? 0,
  });
}

function logMetrics(
  log: (entry: Record<string, unknown>) => void,
  summary: SettlementWorkerSummary,
  durationMs: number,
): void {
  log({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Service']],
          Metrics: [
            { Name: 'settlement_worker.claimed.count', Unit: 'Count' },
            { Name: 'settlement_worker.completed.count', Unit: 'Count' },
            { Name: 'settlement_worker.failed.count', Unit: 'Count' },
            { Name: 'settlement_worker.recovered.count', Unit: 'Count' },
            { Name: 'settlement_worker.retrying.count', Unit: 'Count' },
            { Name: 'settlement_worker.stale_processing.count', Unit: 'Count' },
            { Name: 'settlement_worker.pending.count', Unit: 'Count' },
            { Name: 'settlement_worker.processing.count', Unit: 'Count' },
            { Name: 'settlement_worker.retrying.backlog.count', Unit: 'Count' },
            { Name: 'settlement_worker.duration_ms', Unit: 'Milliseconds' },
          ],
          Namespace: namespace,
        },
      ],
      Timestamp: Date.now(),
    },
    Service: 'settlement-worker',
    'settlement_worker.claimed.count': summary.claimed_count,
    'settlement_worker.completed.count': summary.completed_count,
    'settlement_worker.duration_ms': durationMs,
    'settlement_worker.failed.count': summary.failed_count,
    'settlement_worker.recovered.count': summary.recovered_count,
    'settlement_worker.retrying.count': summary.retrying_count,
    'settlement_worker.stale_processing.count': summary.stale_processing_count,
    'settlement_worker.pending.count': summary.operational_counts?.pending_count ?? 0,
    'settlement_worker.processing.count': summary.operational_counts?.processing_count ?? 0,
    'settlement_worker.retrying.backlog.count': summary.operational_counts?.retrying_count ?? 0,
  });
}

export async function settlementWorkerDatabaseConnectionString(): Promise<string> {
  if (process.env.SETTLEMENT_WORKER_DATABASE_URL) return process.env.SETTLEMENT_WORKER_DATABASE_URL;
  if (process.env.WORKER_DATABASE_URL) return process.env.WORKER_DATABASE_URL;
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
    new GetSecretValueCommand({ SecretId: config.dbSecretArn }),
  );
  const secret = JSON.parse(result.SecretString || '{}') as {
    password?: string;
    username?: string;
  };
  if (!secret.username || !secret.password)
    throw new Error('Worker database secret shape is invalid.');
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
  cachedConnectionString = { connectionString, fetchedAt: Date.now() };
  return connectionString;
}

export function resetSettlementWorkerDatabaseConnectionStringCacheForTests(): void {
  cachedConnectionString = undefined;
}
