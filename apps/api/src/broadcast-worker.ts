import { randomUUID } from 'node:crypto';
import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { Client } from 'pg';
import {
  appEnvironment,
  deployedLambdaDatabaseConfig,
  isLocalOrTestEnvironment,
} from '../../../packages/shared/src/index.ts';
import { WebSocketRegistry } from './websocket-registry.ts';

interface BroadcastWorkerEvent {
  batchLimit?: number;
  request_id?: string;
  requestId?: string;
}
interface LambdaContext {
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

export interface ClaimedBroadcastRow {
  attempt_count: number;
  auction_id: string;
  created_at: string;
  event_type: string;
  id: string;
  lot_id: string | null;
  payload: Record<string, unknown>;
  tenant_id: string;
}

export interface BroadcastSender {
  post(connectionId: string, body: Uint8Array): Promise<void>;
}

interface BroadcastRegistry {
  deleteConnection(connectionId: string): Promise<void>;
  subscribersForBroadcast(
    tenantId: string,
    auctionId: string,
    lotId?: string | null,
  ): Promise<Array<{ connectionId: string }>>;
}

interface BroadcastWorkerDependencies {
  clientFactory?: (connectionString: string) => QueryClient;
  connectionStringProvider?: () => Promise<string>;
  log?: (entry: Record<string, unknown>) => void;
  now?: () => number;
  registry?: BroadcastRegistry;
  sender?: BroadcastSender;
}

interface BroadcastOutboxOperationalMetrics {
  backlog_count: number;
  failed_count: number;
  oldest_ready_age_seconds: number;
  processing_stuck_count: number;
}

interface BroadcastWorkerSummary {
  claimed_count: number;
  delivered_count: number;
  failed_count: number;
  gone_count: number;
  purged_count: number;
  request_id: string;
  retried_count: number;
  target_attempted_count: number;
  target_delivered_count: number;
  time_budget_exhausted_count: number;
  status: 'completed';
}

const broadcastWorkerNamespace = 'AuctionPro/BroadcastWorker';
const broadcastOutboxNamespace = 'AuctionPro/BroadcastOutbox';
const defaultBatchLimit = 10;
const maxBatchLimit = 25;
const maxInFlightSends = 25;
const minimumRemainingTimeMs = 10_000;
const connectionStringCacheTtlMs = 5 * 60 * 1000;
const secretsManager = new SecretsManagerClient({});
let cachedConnectionString: { connectionString: string; fetchedAt: number } | undefined;

const emptyOperationalMetrics: BroadcastOutboxOperationalMetrics = {
  backlog_count: 0,
  failed_count: 0,
  oldest_ready_age_seconds: 0,
  processing_stuck_count: 0,
};

export async function handler(
  event: BroadcastWorkerEvent = {},
  context: LambdaContext,
): Promise<BroadcastWorkerSummary> {
  return createBroadcastWorkerHandler()(event, context);
}

export function createBroadcastWorkerHandler(dependencies: BroadcastWorkerDependencies = {}) {
  return async (
    event: BroadcastWorkerEvent = {},
    context: LambdaContext,
  ): Promise<BroadcastWorkerSummary> => {
    const startedAt = dependencies.now?.() ?? Date.now();
    const requestId = event.request_id || event.requestId || context.awsRequestId || randomUUID();
    const log = dependencies.log ?? ((entry) => console.log(JSON.stringify(entry)));
    const summary: BroadcastWorkerSummary = {
      claimed_count: 0,
      delivered_count: 0,
      failed_count: 0,
      gone_count: 0,
      purged_count: 0,
      request_id: requestId,
      retried_count: 0,
      status: 'completed',
      target_attempted_count: 0,
      target_delivered_count: 0,
      time_budget_exhausted_count: 0,
    };
    let operationalMetrics: BroadcastOutboxOperationalMetrics;

    try {
      const connectionString = await (dependencies.connectionStringProvider?.() ??
        broadcastWorkerDatabaseConnectionString());
      const client = (
        dependencies.clientFactory ??
        ((url: string) => new Client({ connectionString: url }) as QueryClient)
      )(connectionString);
      const registry = dependencies.registry ?? defaultRegistry();
      const sender = dependencies.sender;

      try {
        await client.connect();
        await recoverStaleProcessingRows(client);
        let remaining = batchLimitFromEvent(event);

        while (remaining > 0) {
          if (!hasTimeForAnotherClaim(context)) {
            summary.time_budget_exhausted_count = 1;
            break;
          }
          const row = await claimEvent(client, requestId);
          if (!row) break;
          summary.claimed_count += 1;
          const result = await deliverEvent(row, registry, sender ?? defaultBroadcastSender());
          summary.target_attempted_count += result.attempted;
          summary.target_delivered_count += result.delivered;
          summary.gone_count += result.gone;

          if (result.status === 'delivered') {
            const marked = await markDelivered(client, row.tenant_id, row.id, requestId);
            summary.delivered_count += marked ? 1 : 0;
          } else if (result.status === 'retrying') {
            log({
              action: 'broadcast_worker.delivery',
              error_code: result.errorCode,
              event_id: row.id,
              result: 'retrying',
            });
            const status = await markRetrying(
              client,
              row.tenant_id,
              row.id,
              result.errorCode,
              requestId,
            );
            if (status === 'failed') summary.failed_count += 1;
            else summary.retried_count += 1;
          } else {
            log({
              action: 'broadcast_worker.delivery',
              error_code: result.errorCode,
              event_id: row.id,
              result: 'failed',
            });
            await markFailed(client, row.tenant_id, row.id, result.errorCode, requestId);
            summary.failed_count += 1;
          }
          remaining -= 1;
        }

        summary.purged_count = await purgeTerminalRows(client);
        operationalMetrics = await loadOperationalMetrics(client);
      } finally {
        await client.end();
      }

      const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
      logSummary(log, summary, context.awsRequestId, durationMs);
      logMetrics(log, summary, durationMs, operationalMetrics);
      return summary;
    } catch (error) {
      const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
      log({
        action: 'broadcast_worker.invoke',
        duration_ms: durationMs,
        error_code: safeErrorCode(error),
        lambda_invocation_id: context.awsRequestId,
        request_id: requestId,
        result: 'error',
      });
      logMetrics(
        log,
        { ...summary, failed_count: Math.max(1, summary.failed_count) },
        durationMs,
        emptyOperationalMetrics,
      );
      throw error;
    }
  };
}

async function deliverEvent(
  row: ClaimedBroadcastRow,
  registry: BroadcastRegistry,
  sender: BroadcastSender,
): Promise<{
  attempted: number;
  delivered: number;
  gone: number;
  status: 'delivered' | 'failed' | 'retrying';
  errorCode: string;
}> {
  const subscribers = await registry.subscribersForBroadcast(
    row.tenant_id,
    row.auction_id,
    row.lot_id,
  );
  const body = Buffer.from(
    JSON.stringify({
      auction_id: row.auction_id,
      event_id: row.id,
      event_type: row.event_type,
      lot_id: row.lot_id,
      occurred_at: row.created_at,
      tenant_id: row.tenant_id,
      version: 1,
    }),
  );
  const outcomes = await mapWithConcurrency(
    subscribers,
    maxInFlightSends,
    async ({ connectionId }) => {
      try {
        await sender.post(connectionId, body);
        return 'delivered' as const;
      } catch (error) {
        if (safeErrorCode(error) === 'GoneException') {
          await registry.deleteConnection(connectionId);
          return 'gone' as const;
        }
        return { errorCode: safeErrorCode(error) };
      }
    },
  );
  const delivered = outcomes.filter((outcome) => outcome === 'delivered').length;
  const gone = outcomes.filter((outcome) => outcome === 'gone').length;
  const errors = outcomes.filter(
    (outcome): outcome is { errorCode: string } => typeof outcome === 'object',
  );
  if (errors.length === 0)
    return { attempted: subscribers.length, delivered, errorCode: '', gone, status: 'delivered' };
  const errorCode = errors[0].errorCode;
  return {
    attempted: subscribers.length,
    delivered,
    errorCode,
    gone,
    status: isTransientErrorCode(errorCode) ? 'retrying' : 'failed',
  };
}

async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(values.length);
  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (nextIndex < values.length) {
        const index = nextIndex++;
        results[index] = await operation(values[index]);
      }
    }),
  );
  return results;
}

function defaultRegistry(): BroadcastRegistry {
  const tableName = process.env.WEBSOCKET_CONNECTION_TABLE_NAME;
  if (!tableName)
    throw new Error('WEBSOCKET_CONNECTION_TABLE_NAME is required for broadcast worker.');
  return new WebSocketRegistry(DynamoDBDocumentClient.from(new DynamoDBClient({})), tableName);
}

function defaultBroadcastSender(): BroadcastSender {
  const endpoint = process.env.WEBSOCKET_MANAGEMENT_ENDPOINT;
  if (!endpoint) throw new Error('WEBSOCKET_MANAGEMENT_ENDPOINT is required for broadcast worker.');
  const client = new ApiGatewayManagementApiClient({ endpoint });
  return {
    post: async (connectionId, body) => {
      await client.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: body }));
    },
  };
}

async function claimEvent(
  client: QueryClient,
  requestId: string,
): Promise<ClaimedBroadcastRow | undefined> {
  return (
    await client.query<ClaimedBroadcastRow>('select * from claim_broadcast_outbox_event($1)', [
      requestId,
    ])
  ).rows[0];
}
async function recoverStaleProcessingRows(client: QueryClient): Promise<number> {
  return (
    (
      await client.query<{ recovered_count: number }>(
        'select recover_stale_broadcast_outbox_processing($1) as recovered_count',
        [25],
      )
    ).rows[0]?.recovered_count || 0
  );
}
async function markDelivered(
  client: QueryClient,
  tenantId: string,
  id: string,
  requestId: string,
): Promise<boolean> {
  return (
    (
      await client.query<{ marked: boolean }>(
        'select mark_broadcast_outbox_delivered($1::uuid, $2::uuid, $3) as marked',
        [tenantId, id, requestId],
      )
    ).rows[0]?.marked === true
  );
}
async function markRetrying(
  client: QueryClient,
  tenantId: string,
  id: string,
  errorCode: string,
  requestId: string,
): Promise<string> {
  return (
    (
      await client.query<{ status: string }>(
        'select mark_broadcast_outbox_retrying($1::uuid, $2::uuid, $3, $4) as status',
        [tenantId, id, errorCode, requestId],
      )
    ).rows[0]?.status || 'failed'
  );
}
async function markFailed(
  client: QueryClient,
  tenantId: string,
  id: string,
  errorCode: string,
  requestId: string,
): Promise<boolean> {
  return (
    (
      await client.query<{ marked: boolean }>(
        'select mark_broadcast_outbox_failed($1::uuid, $2::uuid, $3, $4) as marked',
        [tenantId, id, errorCode, requestId],
      )
    ).rows[0]?.marked === true
  );
}
async function purgeTerminalRows(client: QueryClient): Promise<number> {
  return (
    (
      await client.query<{ purged_count: number }>(
        'select purge_terminal_broadcast_outbox($1) as purged_count',
        [100],
      )
    ).rows[0]?.purged_count || 0
  );
}
async function loadOperationalMetrics(
  client: QueryClient,
): Promise<BroadcastOutboxOperationalMetrics> {
  return (
    (
      await client.query<BroadcastOutboxOperationalMetrics>(
        'select backlog_count, oldest_ready_age_seconds, processing_stuck_count, failed_count from broadcast_outbox_operational_counts()',
      )
    ).rows[0] || emptyOperationalMetrics
  );
}

export async function broadcastWorkerDatabaseConnectionString(): Promise<string> {
  if (process.env.BROADCAST_WORKER_DATABASE_URL) return process.env.BROADCAST_WORKER_DATABASE_URL;
  if (process.env.WORKER_DATABASE_URL) return process.env.WORKER_DATABASE_URL;
  if (
    cachedConnectionString &&
    Date.now() - cachedConnectionString.fetchedAt < connectionStringCacheTtlMs
  )
    return cachedConnectionString.connectionString;
  if (isLocalOrTestEnvironment(appEnvironment()))
    return 'postgres://auctionpro_worker:local_worker_password@localhost:5432/auctionpro';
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
  const connectionString = `postgres://${encodeURIComponent(secret.username)}:${encodeURIComponent(secret.password)}@${config.dbProxyEndpoint}:${config.dbPort}/${encodeURIComponent(config.dbName)}?sslmode=require`;
  cachedConnectionString = { connectionString, fetchedAt: Date.now() };
  return connectionString;
}

export function resetBroadcastWorkerDatabaseConnectionStringCacheForTests(): void {
  cachedConnectionString = undefined;
}

function batchLimitFromEvent(event: BroadcastWorkerEvent): number {
  return Number.isInteger(event.batchLimit) && (event.batchLimit || 0) > 0
    ? Math.min(event.batchLimit!, maxBatchLimit)
    : defaultBatchLimit;
}
function hasTimeForAnotherClaim(context: LambdaContext): boolean {
  return (
    context.getRemainingTimeInMillis === undefined ||
    context.getRemainingTimeInMillis() > minimumRemainingTimeMs
  );
}
function safeErrorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const value = error as { code?: unknown; name?: unknown };
    if (typeof value.name === 'string' && value.name)
      return (
        value.name.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 128) || 'broadcast_delivery_failed'
      );
    if (typeof value.code === 'string' && value.code)
      return (
        value.code.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 128) || 'broadcast_delivery_failed'
      );
  }
  return 'broadcast_delivery_failed';
}
function isTransientErrorCode(code: string): boolean {
  return new Set([
    'LimitExceededException',
    'ServiceUnavailableException',
    'ThrottlingException',
    'TimeoutError',
    'TooManyRequestsException',
  ]).has(code);
}
function logSummary(
  log: (entry: Record<string, unknown>) => void,
  summary: BroadcastWorkerSummary,
  invocationId: string,
  durationMs: number,
): void {
  log({
    action: 'broadcast_worker.invoke',
    ...summary,
    duration_ms: durationMs,
    lambda_invocation_id: invocationId,
    result: 'completed',
  });
}
function logMetrics(
  log: (entry: Record<string, unknown>) => void,
  summary: BroadcastWorkerSummary,
  durationMs: number,
  metrics: BroadcastOutboxOperationalMetrics,
): void {
  log({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Service']],
          Metrics: [
            { Name: 'broadcast_worker.duration_ms', Unit: 'Milliseconds' },
            { Name: 'broadcast_worker.failed.count', Unit: 'Count' },
            { Name: 'broadcast_worker.retry.count', Unit: 'Count' },
            { Name: 'broadcast_target.attempted.count', Unit: 'Count' },
            { Name: 'broadcast_target.delivered.count', Unit: 'Count' },
            { Name: 'broadcast_target.gone.count', Unit: 'Count' },
          ],
          Namespace: broadcastWorkerNamespace,
        },
      ],
      Timestamp: Date.now(),
    },
    Service: 'broadcast-worker',
    'broadcast_worker.duration_ms': durationMs,
    'broadcast_worker.failed.count': summary.failed_count,
    'broadcast_worker.retry.count': summary.retried_count,
    'broadcast_target.attempted.count': summary.target_attempted_count,
    'broadcast_target.delivered.count': summary.target_delivered_count,
    'broadcast_target.gone.count': summary.gone_count,
  });
  log({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Service']],
          Metrics: [
            { Name: 'broadcast_outbox.backlog.count', Unit: 'Count' },
            { Name: 'broadcast_outbox.oldest_ready_age_seconds', Unit: 'Seconds' },
            { Name: 'broadcast_outbox.processing.stuck.count', Unit: 'Count' },
            { Name: 'broadcast_outbox.failed.count', Unit: 'Count' },
          ],
          Namespace: broadcastOutboxNamespace,
        },
      ],
      Timestamp: Date.now(),
    },
    Service: 'broadcast-worker',
    'broadcast_outbox.backlog.count': metrics.backlog_count,
    'broadcast_outbox.oldest_ready_age_seconds': metrics.oldest_ready_age_seconds,
    'broadcast_outbox.processing.stuck.count': metrics.processing_stuck_count,
    'broadcast_outbox.failed.count': metrics.failed_count,
  });
}
