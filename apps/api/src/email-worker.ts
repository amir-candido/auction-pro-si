import { randomUUID } from 'node:crypto';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { SendEmailCommand, SESClient } from '@aws-sdk/client-ses';
import { Client } from 'pg';
import {
  appEnvironment,
  deployedLambdaDatabaseConfig,
  isLocalOrTestEnvironment,
  renderInvoiceEmail,
  renderSettlementStaffDigest,
} from '../../../packages/shared/src/index.ts';

interface EmailWorkerEvent {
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

export interface ClaimedEmailRow {
  dedupe_key: string | null;
  id: string;
  invoice_id?: string | null;
  payload: Record<string, unknown>;
  recipient_email: string;
  retry_count: number;
  template_key: string;
  tenant_id: string;
}

interface EmailWorkerDependencies {
  clientFactory?: (connectionString: string) => QueryClient;
  connectionStringProvider?: () => Promise<string>;
  emailSender?: EmailSender;
  log?: (entry: Record<string, unknown>) => void;
  now?: () => number;
}

export interface EmailSendResult {
  messageId?: string;
}

export interface EmailSender {
  sendEmail(message: RenderedEmail, row: ClaimedEmailRow): Promise<EmailSendResult>;
}

export interface RenderedEmail {
  htmlBody: string;
  subject: string;
  textBody: string;
  to: string;
}

interface EmailWorkerSummary {
  claimed_count: number;
  time_budget_exhausted_count: number;
  failed_count: number;
  request_id: string;
  recovered_count: number;
  retrying_count: number;
  sent_count: number;
  skipped_count: number;
  status: 'completed';
}

interface EmailOutboxOperationalMetrics {
  failed_count: number;
  processing_stuck_count: number;
  retry_backlog_count: number;
}

interface SesNotificationEvent {
  detail?: Record<string, unknown>;
  Records?: Array<{
    Sns?: {
      Message?: string;
    };
  }>;
  request_id?: string;
  requestId?: string;
}

const emailWorkerNamespace = 'AuctionPro/EmailWorker';
const emailOutboxNamespace = 'AuctionPro/EmailOutbox';
const service = 'email-worker';
const defaultBatchLimit = 50;
const maxBatchLimit = 50;
const claimChunkLimit = 5;
const minimumRemainingTimeMs = 10_000;
const defaultMaxAttempts = 5;
const defaultBaseDelaySeconds = 60;
const connectionStringCacheTtlMs = 5 * 60 * 1000;
const secretsManager = new SecretsManagerClient({});
let cachedConnectionString:
  | {
      connectionString: string;
      fetchedAt: number;
    }
  | undefined;
const emptyOutboxOperationalMetrics: EmailOutboxOperationalMetrics = {
  failed_count: 0,
  processing_stuck_count: 0,
  retry_backlog_count: 0,
};

export async function handler(
  event: EmailWorkerEvent = {},
  context: LambdaContext,
): Promise<EmailWorkerSummary> {
  return createEmailWorkerHandler()(event, context);
}

export async function sesNotificationHandler(
  event: SesNotificationEvent,
  context: LambdaContext,
): Promise<{ processed: number; request_id: string }> {
  return createSesNotificationHandler()(event, context);
}

export function createEmailWorkerHandler(dependencies: EmailWorkerDependencies = {}) {
  return async (
    event: EmailWorkerEvent = {},
    context: LambdaContext,
  ): Promise<EmailWorkerSummary> => {
    const startedAt = dependencies.now?.() ?? Date.now();
    const requestId = requestIdFromEvent(event, context);
    const batchLimit = batchLimitFromEvent(event);
    const log = dependencies.log ?? ((entry) => console.log(JSON.stringify(entry)));
    const sender = dependencies.emailSender ?? defaultEmailSender();

    const summary: EmailWorkerSummary = {
      claimed_count: 0,
      time_budget_exhausted_count: 0,
      failed_count: 0,
      request_id: requestId,
      recovered_count: 0,
      retrying_count: 0,
      sent_count: 0,
      skipped_count: 0,
      status: 'completed',
    };
    let outboxMetrics: EmailOutboxOperationalMetrics;

    try {
      const connectionString = await (dependencies.connectionStringProvider?.() ??
        emailWorkerDatabaseConnectionString());
      const clientFactory =
        dependencies.clientFactory ??
        ((url: string) => new Client({ connectionString: url }) as QueryClient);
      const client = clientFactory(connectionString);

      try {
        await client.connect();
        summary.recovered_count = await recoverStaleProcessingRows(client, batchLimit);
        let remainingClaimCapacity = batchLimit;

        while (remainingClaimCapacity > 0) {
          if (!hasTimeForAnotherClaim(context)) {
            summary.time_budget_exhausted_count = 1;
            break;
          }

          const claimLimit = Math.min(claimChunkLimit, remainingClaimCapacity);
          const claimed = await claimBatch(client, claimLimit, requestId);
          summary.claimed_count += claimed.length;

          for (const row of claimed) {
            const rowResult = await sendClaimedRow(client, sender, row, log, requestId, context);
            summary.sent_count += rowResult === 'sent' ? 1 : 0;
            summary.retrying_count += rowResult === 'retrying' ? 1 : 0;
            summary.failed_count += rowResult === 'failed' ? 1 : 0;
            summary.skipped_count += rowResult === 'skipped' ? 1 : 0;
          }

          remainingClaimCapacity -= claimed.length;

          if (claimed.length < claimLimit) {
            break;
          }
        }

        outboxMetrics = await loadEmailOutboxOperationalMetrics(client);
      } finally {
        await client.end();
      }

      const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
      logSummary(log, summary, requestId, context.awsRequestId, durationMs);
      logMetrics(log, summary, durationMs, outboxMetrics);
      return summary;
    } catch (error) {
      const durationMs = (dependencies.now?.() ?? Date.now()) - startedAt;
      log({
        action: 'email_worker.invoke',
        duration_ms: durationMs,
        error_code: safeErrorCode(error),
        lambda_invocation_id: context.awsRequestId,
        request_id: requestId,
        result: 'error',
      });
      logMetrics(
        log,
        {
          ...summary,
          failed_count: Math.max(summary.failed_count, 1),
        },
        durationMs,
        emptyOutboxOperationalMetrics,
      );
      throw error;
    }
  };
}

export function createSesNotificationHandler(dependencies: EmailWorkerDependencies = {}) {
  return async (
    event: SesNotificationEvent,
    context: LambdaContext,
  ): Promise<{ processed: number; request_id: string }> => {
    const requestId = event.request_id || event.requestId || context.awsRequestId || randomUUID();
    const log = dependencies.log ?? ((entry) => console.log(JSON.stringify(entry)));
    const notifications = parseSesNotifications(event);

    const connectionString = await (dependencies.connectionStringProvider?.() ??
      emailWorkerDatabaseConnectionString());
    const clientFactory =
      dependencies.clientFactory ??
      ((url: string) => new Client({ connectionString: url }) as QueryClient);
    const client = clientFactory(connectionString);

    try {
      await client.connect();
      for (const notification of notifications) {
        if (notification.notificationType === 'Bounce') {
          await markBounced(client, notification.tenantId, notification.outboxId, 'ses_bounce');
        } else if (notification.notificationType === 'Complaint') {
          await markComplained(
            client,
            notification.tenantId,
            notification.outboxId,
            'ses_complaint',
          );
        }
        log({
          action: 'email_worker.ses_notification',
          email_outbox_id: notification.outboxId,
          lambda_invocation_id: context.awsRequestId,
          notification_type: notification.notificationType,
          request_id: requestId,
          tenant_id: notification.tenantId,
        });
      }
    } finally {
      await client.end();
    }

    return { processed: notifications.length, request_id: requestId };
  };
}

async function claimBatch(
  client: QueryClient,
  batchLimit: number,
  requestId: string,
): Promise<ClaimedEmailRow[]> {
  const result = await client.query<ClaimedEmailRow>(
    'select * from claim_email_outbox_batch($1, $2)',
    [batchLimit, requestId],
  );
  return result.rows;
}

async function recoverStaleProcessingRows(
  client: QueryClient,
  batchLimit: number,
): Promise<number> {
  const result = await client.query<{ recovered_count: number }>(
    'select recover_stale_email_outbox_processing($1, $2) as recovered_count',
    [batchLimit, 300],
  );
  return result.rows[0]?.recovered_count || 0;
}

async function loadEmailOutboxOperationalMetrics(
  client: QueryClient,
): Promise<EmailOutboxOperationalMetrics> {
  const result = await client.query<EmailOutboxOperationalMetrics>(
    `
    select retry_backlog_count, processing_stuck_count, failed_count
    from email_outbox_operational_counts()
    `,
  );

  return result.rows[0] || emptyOutboxOperationalMetrics;
}

async function sendClaimedRow(
  client: QueryClient,
  sender: EmailSender,
  row: ClaimedEmailRow,
  log: (entry: Record<string, unknown>) => void,
  requestId: string,
  context: LambdaContext,
): Promise<'failed' | 'retrying' | 'sent' | 'skipped'> {
  try {
    const renderRow = await hydrateInvoiceEmailRow(client, row);
    const rendered = renderEmail(renderRow);
    const sendResult = await sender.sendEmail(rendered, renderRow);
    const marked = await markSent(client, row.tenant_id, row.id);

    log({
      action: 'email_worker.row',
      email_outbox_id: row.id,
      lambda_invocation_id: context.awsRequestId,
      request_id: requestId,
      result: marked ? 'sent' : 'already_final',
      ses_message_id: sendResult.messageId,
      template_key: row.template_key,
      tenant_id: row.tenant_id,
    });

    return marked ? 'sent' : 'skipped';
  } catch (error) {
    const classification = classifySendError(error, row.retry_count);
    const safeReason = safeErrorCode(error);

    if (classification === 'retrying') {
      const status = await markRetrying(
        client,
        row.tenant_id,
        row.id,
        safeReason,
        defaultMaxAttempts,
        defaultBaseDelaySeconds,
      );
      logRowFailure(
        log,
        row,
        requestId,
        context.awsRequestId,
        status,
        safeReason,
        safeAwsErrorMetadata(error),
      );
      return status === 'failed' ? 'failed' : 'retrying';
    }

    await markFailed(client, row.tenant_id, row.id, safeReason);
    logRowFailure(
      log,
      row,
      requestId,
      context.awsRequestId,
      'failed',
      safeReason,
      safeAwsErrorMetadata(error),
    );
    return 'failed';
  }
}

async function hydrateInvoiceEmailRow(
  client: QueryClient,
  row: ClaimedEmailRow,
): Promise<ClaimedEmailRow> {
  if (!isWinnerInvoiceTemplate(row.template_key)) return row;

  const result = await client.query<{ snapshot: Record<string, unknown> | null }>(
    'select load_claimed_invoice_email_snapshot($1::uuid) as snapshot',
    [row.id],
  );
  const snapshot = result.rows[0]?.snapshot;
  if (!snapshot) {
    const error = new Error('Invoice email snapshot unavailable');
    error.name = 'invoice_email_snapshot_unavailable';
    throw error;
  }
  return { ...row, payload: snapshot };
}

export function renderEmail(row: ClaimedEmailRow): RenderedEmail {
  const payload = row.payload || {};
  const lotTitle = safeText(payload.lotTitle) || 'your lot';
  const auctionTitle = safeText(payload.auctionTitle) || 'your auction';

  if (isWinnerInvoiceTemplate(row.template_key)) {
    return renderInvoiceEmail(
      {
        invoiceNumber: safeText(payload.invoiceNumber) || 'invoice',
        auctionTitle,
        currency: safeText(payload.currency) || '',
        total: safeText(payload.total) || '',
        paymentTerms: safeText(payload.paymentTerms) || '',
        invoiceFooter: safeText(payload.invoiceFooter) || null,
        lines: Array.isArray(payload.lines)
          ? (payload.lines as Array<{
              lotNumber: string;
              lotTitle: string;
              lineTotal: string;
              currency: string;
            }>)
          : [],
      },
      row.recipient_email,
    );
  }

  if (row.template_key === 'settlement_staff_digest') {
    return renderSettlementStaffDigest(
      {
        auctionTitle,
        currency: safeText(payload.currency) || '',
        invoiceCount: Number.isInteger(payload.invoiceCount) ? Number(payload.invoiceCount) : 0,
      },
      row.recipient_email,
    );
  }

  if (row.template_key === 'outbid_notification') {
    const nextBid = safeText(payload.nextRequiredBidAmount) || 'the next required bid';
    return {
      htmlBody: `<p>You have been outbid on ${escapeHtml(lotTitle)} in ${escapeHtml(auctionTitle)}.</p><p>Next required bid: ${escapeHtml(nextBid)}</p>`,
      subject: `You have been outbid on ${lotTitle}`,
      textBody: `You have been outbid on ${lotTitle} in ${auctionTitle}. Next required bid: ${nextBid}.`,
      to: row.recipient_email,
    };
  }

  if (row.template_key === 'lot_sold_winner') {
    const amount = safeText(payload.finalSaleAmount) || 'the final sale amount';
    return {
      htmlBody: `<p>You won ${escapeHtml(lotTitle)} in ${escapeHtml(auctionTitle)}.</p><p>Final sale amount: ${escapeHtml(amount)}</p>`,
      subject: `You won ${lotTitle}`,
      textBody: `You won ${lotTitle} in ${auctionTitle}. Final sale amount: ${amount}.`,
      to: row.recipient_email,
    };
  }

  if (row.template_key === 'auction_closed_summary') {
    const sold = safeText(payload.soldLotCount) || '0';
    const passed = safeText(payload.passedLotCount) || '0';
    const withdrawn = safeText(payload.withdrawnLotCount) || '0';
    return {
      htmlBody: `<p>${escapeHtml(auctionTitle)} has closed.</p><p>Sold: ${escapeHtml(sold)}. Passed: ${escapeHtml(passed)}. Withdrawn: ${escapeHtml(withdrawn)}.</p>`,
      subject: `${auctionTitle} closed`,
      textBody: `${auctionTitle} has closed. Sold: ${sold}. Passed: ${passed}. Withdrawn: ${withdrawn}.`,
      to: row.recipient_email,
    };
  }

  return {
    htmlBody: `<p>${escapeHtml(auctionTitle)} notification.</p>`,
    subject: `${auctionTitle} notification`,
    textBody: `${auctionTitle} notification.`,
    to: row.recipient_email,
  };
}

function defaultEmailSender(): EmailSender {
  const client = new SESClient({ region: process.env.AWS_REGION || process.env.SES_REGION });
  const source = process.env.SES_FROM_EMAIL;
  const configurationSetName = process.env.SES_CONFIGURATION_SET_NAME;

  if (!source) {
    throw new Error('SES_FROM_EMAIL is required for email worker.');
  }

  return {
    async sendEmail(message, row) {
      const result = await client.send(
        new SendEmailCommand({
          ConfigurationSetName: configurationSetName || undefined,
          Destination: {
            ToAddresses: [message.to],
          },
          Message: {
            Body: {
              Html: { Charset: 'UTF-8', Data: message.htmlBody },
              Text: { Charset: 'UTF-8', Data: message.textBody },
            },
            Subject: { Charset: 'UTF-8', Data: message.subject },
          },
          Source: source,
          Tags: [
            { Name: 'email_outbox_id', Value: row.id },
            { Name: 'tenant_id', Value: row.tenant_id },
          ],
        }),
      );
      return { messageId: result.MessageId };
    },
  };
}

function isWinnerInvoiceTemplate(templateKey: string): boolean {
  return templateKey === 'invoice_winner' || templateKey === 'winner_invoice';
}

async function markSent(client: QueryClient, tenantId: string, id: string): Promise<boolean> {
  const result = await client.query<{ marked: boolean }>(
    'select mark_email_outbox_sent($1::uuid, $2::uuid, now()) as marked',
    [tenantId, id],
  );
  return result.rows[0]?.marked === true;
}

async function markRetrying(
  client: QueryClient,
  tenantId: string,
  id: string,
  reason: string,
  maxAttempts: number,
  baseDelaySeconds: number,
): Promise<string> {
  const result = await client.query<{ status: string }>(
    'select mark_email_outbox_retrying($1::uuid, $2::uuid, $3::text, $4::integer, $5::integer) as status',
    [tenantId, id, reason, maxAttempts, baseDelaySeconds],
  );
  return result.rows[0]?.status || 'failed';
}

async function markFailed(
  client: QueryClient,
  tenantId: string,
  id: string,
  reason: string,
): Promise<boolean> {
  const result = await client.query<{ marked: boolean }>(
    'select mark_email_outbox_failed($1::uuid, $2::uuid, $3::text) as marked',
    [tenantId, id, reason],
  );
  return result.rows[0]?.marked === true;
}

async function markBounced(
  client: QueryClient,
  tenantId: string,
  id: string,
  reason: string,
): Promise<boolean> {
  const result = await client.query<{ marked: boolean }>(
    'select mark_email_outbox_bounced($1::uuid, $2::uuid, $3::text) as marked',
    [tenantId, id, reason],
  );
  return result.rows[0]?.marked === true;
}

async function markComplained(
  client: QueryClient,
  tenantId: string,
  id: string,
  reason: string,
): Promise<boolean> {
  const result = await client.query<{ marked: boolean }>(
    'select mark_email_outbox_complained($1::uuid, $2::uuid, $3::text) as marked',
    [tenantId, id, reason],
  );
  return result.rows[0]?.marked === true;
}

function classifySendError(error: unknown, retryCount: number): 'failed' | 'retrying' {
  const code = safeErrorCode(error);
  const permanentCodes = new Set([
    'MessageRejected',
    'MailFromDomainNotVerifiedException',
    'ConfigurationSetDoesNotExistException',
    'AccountSendingPausedException',
    'InvalidParameterValue',
  ]);

  if (permanentCodes.has(code)) {
    return 'failed';
  }

  if (retryCount + 1 >= defaultMaxAttempts) {
    return 'retrying';
  }

  return 'retrying';
}

function requestIdFromEvent(event: EmailWorkerEvent, context: LambdaContext): string {
  return event.request_id || event.requestId || context.awsRequestId || randomUUID();
}

function batchLimitFromEvent(event: EmailWorkerEvent): number {
  if (event.batchLimit === undefined) {
    return defaultBatchLimit;
  }
  if (!Number.isInteger(event.batchLimit) || event.batchLimit < 1) {
    return defaultBatchLimit;
  }
  return Math.min(event.batchLimit, maxBatchLimit);
}

function hasTimeForAnotherClaim(context: LambdaContext): boolean {
  return (
    context.getRemainingTimeInMillis === undefined ||
    context.getRemainingTimeInMillis() > minimumRemainingTimeMs
  );
}

export async function emailWorkerDatabaseConnectionString(): Promise<string> {
  if (process.env.EMAIL_WORKER_DATABASE_URL) {
    return process.env.EMAIL_WORKER_DATABASE_URL;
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
    new GetSecretValueCommand({ SecretId: config.dbSecretArn }),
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

export function resetEmailWorkerDatabaseConnectionStringCacheForTests(): void {
  cachedConnectionString = undefined;
}

function parseSesNotifications(event: SesNotificationEvent) {
  const rawNotifications = event.Records?.map((record) => safeJson(record.Sns?.Message)) ?? [
    event.detail,
  ];

  return rawNotifications
    .map((notification) => {
      const mail = notification?.mail as { tags?: Record<string, string[]> } | undefined;
      const tags = mail?.tags || {};
      const outboxId = tags.email_outbox_id?.[0] || tags.emailOutboxId?.[0];
      const tenantId = tags.tenant_id?.[0] || tags.tenantId?.[0];
      const notificationType = notification?.notificationType || notification?.eventType;

      if (
        (notificationType === 'Bounce' || notificationType === 'Complaint') &&
        typeof outboxId === 'string' &&
        typeof tenantId === 'string'
      ) {
        return { notificationType, outboxId, tenantId };
      }
      return null;
    })
    .filter(
      (
        item,
      ): item is { notificationType: 'Bounce' | 'Complaint'; outboxId: string; tenantId: string } =>
        item !== null,
    );
}

function safeJson(value: string | undefined): Record<string, unknown> | undefined {
  if (!value) {
    return undefined;
  }
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function safeErrorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; name?: unknown };
    if (typeof record.name === 'string' && record.name) {
      return safeText(record.name) || 'email_send_failed';
    }
    if (typeof record.code === 'string' && record.code) {
      return safeText(record.code) || 'email_send_failed';
    }
  }
  return 'email_send_failed';
}

function safeAwsErrorMetadata(error: unknown): {
  aws_http_status_code?: number;
  aws_request_id?: string;
} {
  if (!error || typeof error !== 'object') return {};
  const metadata = (error as { $metadata?: unknown }).$metadata;
  if (!metadata || typeof metadata !== 'object') return {};

  const record = metadata as { httpStatusCode?: unknown; requestId?: unknown };
  const safeMetadata: { aws_http_status_code?: number; aws_request_id?: string } = {};
  if (
    typeof record.httpStatusCode === 'number' &&
    Number.isInteger(record.httpStatusCode) &&
    record.httpStatusCode >= 100 &&
    record.httpStatusCode <= 599
  ) {
    safeMetadata.aws_http_status_code = record.httpStatusCode;
  }
  if (
    typeof record.requestId === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/.test(record.requestId)
  ) {
    safeMetadata.aws_request_id = record.requestId;
  }
  return safeMetadata;
}

function logRowFailure(
  log: (entry: Record<string, unknown>) => void,
  row: ClaimedEmailRow,
  requestId: string,
  invocationId: string,
  result: string,
  errorCode: string,
  awsErrorMetadata: ReturnType<typeof safeAwsErrorMetadata>,
): void {
  log({
    action: 'email_worker.row',
    email_outbox_id: row.id,
    error_code: errorCode,
    lambda_invocation_id: invocationId,
    request_id: requestId,
    result,
    template_key: row.template_key,
    tenant_id: row.tenant_id,
    ...awsErrorMetadata,
  });
}

function logSummary(
  log: (entry: Record<string, unknown>) => void,
  summary: EmailWorkerSummary,
  requestId: string,
  invocationId: string,
  durationMs: number,
): void {
  log({
    action: 'email_worker.invoke',
    claimed_count: summary.claimed_count,
    time_budget_exhausted_count: summary.time_budget_exhausted_count,
    duration_ms: durationMs,
    failed_count: summary.failed_count,
    lambda_invocation_id: invocationId,
    request_id: requestId,
    recovered_count: summary.recovered_count,
    result: 'ok',
    retrying_count: summary.retrying_count,
    sent_count: summary.sent_count,
    skipped_count: summary.skipped_count,
  });
}

function logMetrics(
  log: (entry: Record<string, unknown>) => void,
  summary: EmailWorkerSummary,
  durationMs: number,
  outboxMetrics: EmailOutboxOperationalMetrics,
): void {
  log({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Service']],
          Metrics: [
            { Name: 'email_worker.claimed.count', Unit: 'Count' },
            { Name: 'email_worker.time_budget_exhausted.count', Unit: 'Count' },
            { Name: 'email_worker.sent.count', Unit: 'Count' },
            { Name: 'email_worker.retrying.count', Unit: 'Count' },
            { Name: 'email_worker.failed.count', Unit: 'Count' },
            { Name: 'email_worker.recovered.count', Unit: 'Count' },
            { Name: 'email_worker.duration_ms', Unit: 'Milliseconds' },
          ],
          Namespace: emailWorkerNamespace,
        },
        {
          Dimensions: [['Service']],
          Metrics: [
            { Name: 'email_outbox.retry_backlog.count', Unit: 'Count' },
            { Name: 'email_outbox.processing.stuck.count', Unit: 'Count' },
            { Name: 'email_outbox.failed.count', Unit: 'Count' },
          ],
          Namespace: emailOutboxNamespace,
        },
      ],
      Timestamp: Date.now(),
    },
    Service: service,
    'email_outbox.failed.count': outboxMetrics.failed_count,
    'email_outbox.processing.stuck.count': outboxMetrics.processing_stuck_count,
    'email_outbox.retry_backlog.count': outboxMetrics.retry_backlog_count,
    'email_worker.claimed.count': summary.claimed_count,
    'email_worker.time_budget_exhausted.count': summary.time_budget_exhausted_count,
    'email_worker.duration_ms': durationMs,
    'email_worker.failed.count': summary.failed_count,
    'email_worker.recovered.count': summary.recovered_count,
    'email_worker.retrying.count': summary.retrying_count,
    'email_worker.sent.count': summary.sent_count,
  });
}

function safeText(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  return String(value)
    .replace(/[^\S\r\n]+/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 200);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
