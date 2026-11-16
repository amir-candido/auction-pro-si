import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { StaffTenantContext } from './staff-tenant-context.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface EmailOutboxRow {
  auction_id: string | null;
  auction_registration_id: string | null;
  created_at?: Date;
  failed_at: Date | null;
  id: string;
  last_error: string | null;
  lot_id: string | null;
  next_attempt_at?: Date | null;
  processing_started_at?: Date | null;
  retry_count: number;
  sent_at?: Date | null;
  status?: string;
  template_key: string;
}

interface EmailOutboxSummaryCountsRow {
  backlog_count: number;
  failed_count: number;
  retrying_count: number;
}

export interface StaffEmailOutboxSummary {
  backlogCount: number;
  failedCount: number;
  recentFailedRows: StaffEmailOutboxSummaryRow[];
  retryingCount: number;
}

export interface StaffEmailOutboxSummaryRow {
  auctionId: string | null;
  auctionRegistrationId: string | null;
  emailOutboxId: string;
  failedAt: string | null;
  lastError: string | null;
  lotId: string | null;
  notificationType: string;
  retryCount: number;
  templateKey: string;
}

export interface StaffEmailOutboxDetail extends StaffEmailOutboxSummaryRow {
  createdAt: string;
  nextAttemptAt: string | null;
  processingStartedAt: string | null;
  sentAt: string | null;
  status: string;
}

export interface StaffEmailOutboxPathIds {
  emailOutboxId?: string;
}

export class StaffEmailOutboxForbiddenError extends Error {
  readonly code = 'staff_email_outbox_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_email_outbox_forbidden');
    this.name = 'StaffEmailOutboxForbiddenError';
  }
}

export class StaffEmailOutboxNotFoundError extends Error {
  readonly code = 'email_outbox_not_found';
  readonly statusCode = 404;

  constructor() {
    super('email_outbox_not_found');
    this.name = 'StaffEmailOutboxNotFoundError';
  }
}

const allowedEmailOutboxRoles = new Set(['account_owner', 'auction_manager', 'support_operator']);
const recentFailedLimit = 10;
const uuidPathSegmentPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const detailPathPattern = /^\/staff\/tenants\/[^/]+\/email-outbox\/failures\/([^/]+)$/;

export function staffEmailOutboxDetailIdsFromPath(path: string): StaffEmailOutboxPathIds | null {
  const match = detailPathPattern.exec(path);

  if (!match || !uuidPathSegmentPattern.test(match[1])) {
    return null;
  }

  return {
    emailOutboxId: match[1],
  };
}

export async function getStaffEmailOutboxSummary(
  client: QueryClient,
  tenantContext: StaffTenantContext,
): Promise<StaffEmailOutboxSummary> {
  authorizeEmailOutboxRole(tenantContext);

  const [counts, recentFailedRows] = await Promise.all([
    getEmailOutboxCounts(client, tenantContext),
    getRecentFailedEmailRows(client, tenantContext),
  ]);

  return {
    backlogCount: counts.backlog_count,
    failedCount: counts.failed_count,
    recentFailedRows: recentFailedRows.map(rowToSummaryRow),
    retryingCount: counts.retrying_count,
  };
}

export async function getStaffEmailOutboxDetail(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: StaffEmailOutboxPathIds | null,
): Promise<StaffEmailOutboxDetail> {
  if (!ids?.emailOutboxId) {
    throw new StaffEmailOutboxNotFoundError();
  }

  authorizeEmailOutboxRole(tenantContext);

  const result = await client.query<Required<EmailOutboxRow>>(
    `
    select
      id::text,
      template_key,
      auction_id::text,
      lot_id::text,
      auction_registration_id::text,
      status,
      failed_at,
      last_error,
      retry_count,
      created_at,
      processing_started_at,
      sent_at,
      next_attempt_at
    from email_outbox
    where tenant_id = $1
      and id = $2
      and status in ('failed', 'retrying')
    `,
    [tenantContext.tenantId, ids.emailOutboxId],
  );

  if (result.rowCount !== 1) {
    throw new StaffEmailOutboxNotFoundError();
  }

  const row = result.rows[0];

  return {
    ...rowToSummaryRow(row),
    createdAt: row.created_at.toISOString(),
    nextAttemptAt: row.next_attempt_at?.toISOString() ?? null,
    processingStartedAt: row.processing_started_at?.toISOString() ?? null,
    sentAt: row.sent_at?.toISOString() ?? null,
    status: row.status,
  };
}

export function staffEmailOutboxErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffEmailOutboxForbiddenError ||
    error instanceof StaffEmailOutboxNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_email_outbox_error', requestId),
    statusCode: 500,
  };
}

export function staffEmailOutboxSummaryJson(summary: StaffEmailOutboxSummary): JsonObject {
  return {
    backlogCount: summary.backlogCount,
    failedCount: summary.failedCount,
    recentFailedRows: summary.recentFailedRows,
    retryingCount: summary.retryingCount,
  } as unknown as JsonObject;
}

export function staffEmailOutboxDetailJson(detail: StaffEmailOutboxDetail): JsonObject {
  return detail as unknown as JsonObject;
}

function authorizeEmailOutboxRole(tenantContext: StaffTenantContext): void {
  if (!allowedEmailOutboxRoles.has(tenantContext.role)) {
    throw new StaffEmailOutboxForbiddenError();
  }
}

async function getEmailOutboxCounts(
  client: QueryClient,
  tenantContext: StaffTenantContext,
): Promise<EmailOutboxSummaryCountsRow> {
  const result = await client.query<EmailOutboxSummaryCountsRow>(
    `
    select
      count(*) filter (where status = 'failed')::int as failed_count,
      count(*) filter (where status = 'retrying')::int as retrying_count,
      count(*) filter (
        where status = 'retrying'
          and coalesce(next_attempt_at, '-infinity'::timestamptz) <= now()
      )::int as backlog_count
    from email_outbox
    where tenant_id = $1
    `,
    [tenantContext.tenantId],
  );

  return result.rows[0];
}

async function getRecentFailedEmailRows(
  client: QueryClient,
  tenantContext: StaffTenantContext,
): Promise<EmailOutboxRow[]> {
  const result = await client.query<EmailOutboxRow>(
    `
    select
      id::text,
      template_key,
      auction_id::text,
      lot_id::text,
      auction_registration_id::text,
      failed_at,
      last_error,
      retry_count
    from email_outbox
    where tenant_id = $1
      and status = 'failed'
    order by failed_at desc nulls last, updated_at desc, id desc
    limit $2
    `,
    [tenantContext.tenantId, recentFailedLimit],
  );

  return result.rows;
}

function rowToSummaryRow(row: EmailOutboxRow): StaffEmailOutboxSummaryRow {
  return {
    auctionId: row.auction_id,
    auctionRegistrationId: row.auction_registration_id,
    emailOutboxId: row.id,
    failedAt: row.failed_at?.toISOString() ?? null,
    lastError: safeLastError(row.last_error),
    lotId: row.lot_id,
    notificationType: notificationTypeFromTemplate(row.template_key),
    retryCount: row.retry_count,
    templateKey: row.template_key,
  };
}

function notificationTypeFromTemplate(templateKey: string): string {
  switch (templateKey) {
    case 'outbid_notification':
      return 'outbid';
    case 'lot_sold_winner':
      return 'winner';
    case 'auction_closed_summary':
      return 'auction_summary';
    default:
      return 'other';
  }
}

function safeLastError(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value
    .trim()
    .split('')
    .map((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : character;
    })
    .join('');

  if (!trimmed) {
    return null;
  }

  if (/@|https?:|Authorization|Bearer/i.test(trimmed)) {
    return 'email_delivery_error';
  }

  return trimmed.slice(0, 160);
}
