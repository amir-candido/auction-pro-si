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

interface StaffBidAttemptRow {
  attempted_amount: string | null;
  auction_id: string;
  auction_registration_id: string | null;
  bidder_profile_id: string | null;
  currency: string | null;
  id: string;
  idempotency_key: string | null;
  lot_id: string;
  rejection_reason: string | null;
  status: string;
  submitted_at: Date;
  tenant_id: string;
}

export interface StaffBidAttempt {
  attemptedAmount: string | null;
  auctionId: string;
  auctionRegistrationId: string | null;
  bidAttemptId: string;
  bidderProfileId: string | null;
  currency: string | null;
  idempotencyKey: string | null;
  lotId: string;
  rejectionReason: string | null;
  status: string;
  submittedAt: string;
  tenantId: string;
}

export interface StaffBidAttemptFilters {
  auctionId: string | null;
  bidderProfileId: string | null;
  lotId: string | null;
  rejectionReason: string | null;
}

export class StaffBidAttemptForbiddenError extends Error {
  readonly code = 'staff_bid_attempt_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_bid_attempt_forbidden');
    this.name = 'StaffBidAttemptForbiddenError';
  }
}

export class StaffBidAttemptInputError extends Error {
  readonly code = 'invalid_staff_bid_attempt_filter';
  readonly statusCode = 400;

  constructor() {
    super('invalid_staff_bid_attempt_filter');
    this.name = 'StaffBidAttemptInputError';
  }
}

export class StaffBidAttemptNotFoundError extends Error {
  readonly code = 'bid_attempt_not_found';
  readonly statusCode = 404;

  constructor() {
    super('bid_attempt_not_found');
    this.name = 'StaffBidAttemptNotFoundError';
  }
}

const allowedBidAttemptRoles = new Set(['account_owner', 'auction_manager', 'support_operator']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeReasonPattern = /^[A-Z0-9_]{1,120}$/;

export function staffBidAttemptIdFromPath(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/bid-attempts\/([^/]+)$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function parseStaffBidAttemptFilters(query: URLSearchParams): StaffBidAttemptFilters {
  const auctionId = query.get('auctionId') || query.get('auction_id');
  const lotId = query.get('lotId') || query.get('lot_id');
  const bidderProfileId = query.get('bidderProfileId') || query.get('bidder_profile_id');
  const rejectionReason = query.get('rejectionReason') || query.get('rejection_reason');

  if (
    (auctionId && !uuidPattern.test(auctionId)) ||
    (lotId && !uuidPattern.test(lotId)) ||
    (bidderProfileId && !uuidPattern.test(bidderProfileId)) ||
    (rejectionReason && !safeReasonPattern.test(rejectionReason))
  ) {
    throw new StaffBidAttemptInputError();
  }

  return {
    auctionId,
    bidderProfileId,
    lotId,
    rejectionReason,
  };
}

export async function listStaffBidAttempts(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  filters: StaffBidAttemptFilters,
): Promise<StaffBidAttempt[]> {
  authorizeStaffBidAttemptRole(tenantContext);

  const result = await client.query<StaffBidAttemptRow>(
    `
    select ${staffBidAttemptSelectColumns()}
    from bid_attempts ba
    where ba.tenant_id = $1
      and ($2::uuid is null or ba.auction_id = $2)
      and ($3::uuid is null or ba.lot_id = $3)
      and ($4::uuid is null or ba.bidder_profile_id = $4)
      and ($5::text is null or ba.rejection_reason = $5)
    order by ba.submitted_at desc, ba.id desc
    limit 200
    `,
    [
      tenantContext.tenantId,
      filters.auctionId,
      filters.lotId,
      filters.bidderProfileId,
      filters.rejectionReason,
    ],
  );

  return result.rows.map(rowToStaffBidAttempt);
}

export async function getStaffBidAttempt(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  bidAttemptId: string | null,
): Promise<StaffBidAttempt> {
  authorizeStaffBidAttemptRole(tenantContext);

  if (!bidAttemptId) {
    throw new StaffBidAttemptNotFoundError();
  }

  const result = await client.query<StaffBidAttemptRow>(
    `
    select ${staffBidAttemptSelectColumns()}
    from bid_attempts ba
    where ba.tenant_id = $1
      and ba.id = $2
    `,
    [tenantContext.tenantId, bidAttemptId],
  );

  if (result.rowCount !== 1) {
    throw new StaffBidAttemptNotFoundError();
  }

  return rowToStaffBidAttempt(result.rows[0]);
}

export function staffBidAttemptErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffBidAttemptForbiddenError ||
    error instanceof StaffBidAttemptInputError ||
    error instanceof StaffBidAttemptNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_bid_attempt_error', requestId),
    statusCode: 500,
  };
}

export function staffBidAttemptJson(attempt: StaffBidAttempt): JsonObject {
  return {
    bidAttemptId: attempt.bidAttemptId,
    tenantId: attempt.tenantId,
    auctionId: attempt.auctionId,
    lotId: attempt.lotId,
    bidderProfileId: attempt.bidderProfileId,
    auctionRegistrationId: attempt.auctionRegistrationId,
    attemptedAmount: attempt.attemptedAmount,
    currency: attempt.currency,
    status: attempt.status,
    rejectionReason: attempt.rejectionReason,
    idempotencyKey: attempt.idempotencyKey,
    submittedAt: attempt.submittedAt,
  };
}

function authorizeStaffBidAttemptRole(tenantContext: StaffTenantContext): void {
  if (!allowedBidAttemptRoles.has(tenantContext.role)) {
    throw new StaffBidAttemptForbiddenError();
  }
}

function staffBidAttemptSelectColumns(): string {
  return `
      ba.id::text,
      ba.tenant_id::text,
      ba.auction_id::text,
      ba.lot_id::text,
      ba.bidder_profile_id::text,
      ba.auction_registration_id::text,
      ba.attempted_amount::text,
      ba.currency::text,
      ba.status,
      ba.rejection_reason,
      ba.idempotency_key,
      ba.submitted_at`;
}

function rowToStaffBidAttempt(row: StaffBidAttemptRow): StaffBidAttempt {
  return {
    attemptedAmount: row.attempted_amount,
    auctionId: row.auction_id,
    auctionRegistrationId: row.auction_registration_id,
    bidAttemptId: row.id,
    bidderProfileId: row.bidder_profile_id,
    currency: row.currency,
    idempotencyKey: row.idempotency_key,
    lotId: row.lot_id,
    rejectionReason: row.rejection_reason,
    status: row.status,
    submittedAt: row.submitted_at.toISOString(),
    tenantId: row.tenant_id,
  };
}
