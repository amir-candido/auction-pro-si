import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import { getStaffEmailOutboxSummary, type StaffEmailOutboxSummary } from './staff-email-outbox.ts';
import type { StaffTenantContext } from './staff-tenant-context.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface DashboardAuctionRow {
  bidding_closes_at: Date;
  bidding_opens_at: Date;
  currency: string;
  id: string;
  server_time: Date;
  status: string;
  tenant_id: string;
  timezone: string;
  title: string;
}

interface DashboardLotRow {
  effective_close_at: Date;
  id: string;
  lot_number: string;
  status: string;
  title: string;
}

interface DashboardReadinessCountsRow {
  awaiting_review_count: number;
  blocked_count: number;
  limit_reached_count: number;
  ready_count: number;
}

interface DashboardRegistrationRow {
  auction_registration_id: string;
  bidder_email: string;
  bidder_first_name: string;
  bidder_last_name: string;
  bidder_profile_id: string;
  current_leading_lot_count: number;
  is_limit_unlimited: boolean;
  manual_block_reason: string | null;
  manual_blocked: boolean;
  max_winning_lot_limit: number | null;
  readiness_blockers: string[];
  readiness_status: string;
  registration_status: string;
  sold_lot_count: number;
  total_winning_lot_count: number;
  updated_at: Date;
}

interface DashboardBidRow {
  accepted_at: Date;
  amount: string;
  bidder_first_name: string;
  bidder_last_name: string;
  lot_id: string;
  lot_number: string;
  lot_title: string;
}

interface DashboardBidAttemptRow {
  bidder_first_name: string | null;
  bidder_last_name: string | null;
  lot_id: string;
  lot_number: string;
  lot_title: string;
  rejection_reason: string | null;
  submitted_at: Date;
}

interface EmailOutboxAvailabilityRow {
  exists: boolean;
  readable: boolean;
}

export interface StaffDashboardSummaryPathIds {
  auctionId: string;
}

export interface StaffDashboardSummary {
  auctionStatus: {
    auctionId: string;
    biddingClosesAt: string;
    biddingOpensAt: string;
    currency: string;
    status: string;
    tenantId: string;
    timezone: string;
    title: string;
  };
  awaitingReviewQueue: DashboardRegistrationSummary[];
  bidderReadinessCounts: {
    awaitingReview: number;
    blocked: number;
    limitReached: number;
    ready: number;
  };
  blockedBidders: DashboardRegistrationSummary[];
  closeWorkerHealth: {
    checkedAt: string;
    source: string;
    status: 'healthy' | 'degraded' | 'no_signal';
  };
  failedEmailCount: {
    count: number;
    failed: number;
    retrying: number;
    source: string;
    status: 'available' | 'no_signal';
  };
  failedEmailSummary: StaffEmailOutboxSummary & {
    source: string;
    status: 'available' | 'no_signal';
  };
  limitReachedBidders: DashboardRegistrationSummary[];
  lotCounts: Record<string, number>;
  recentAcceptedBids: Array<{
    acceptedAt: string;
    amount: string;
    bidder: DashboardBidActivityBidderSummary;
    lot: DashboardLotSummary;
  }>;
  retainedRejectedBidAttempts: Array<{
    attemptedAt: string;
    bidder: DashboardBidActivityBidderSummary | null;
    lot: DashboardLotSummary;
    rejectionCode: string;
    rejectionMessage: string;
  }>;
  serverTime: string;
  overdueOpenLots: Array<{
    effectiveCloseAt: string;
    lot: DashboardLotSummary;
    secondsSinceDue: number;
  }>;
}

interface DashboardBidderSummary {
  bidderProfileId: string;
  email: string;
  label: string;
}

interface DashboardBidActivityBidderSummary {
  label: string;
}

interface DashboardLotSummary {
  lotId: string;
  lotNumber: string;
  title: string;
}

interface DashboardRegistrationSummary {
  auctionRegistrationId: string;
  bidder: DashboardBidderSummary;
  blockers: string[];
  counts: {
    currentLeadingLotCount: number;
    soldLotCount: number;
    totalWinningLotCount: number;
  };
  limit: {
    isUnlimited: boolean;
    maxWinningLotLimit: number | null;
  };
  manualBlock: {
    blocked: boolean;
    reason: string | null;
  };
  readinessStatus: string;
  registrationStatus: string;
  updatedAt: string;
}

export class StaffDashboardSummaryForbiddenError extends Error {
  readonly code = 'staff_dashboard_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_dashboard_forbidden');
    this.name = 'StaffDashboardSummaryForbiddenError';
  }
}

export class StaffDashboardSummaryNotFoundError extends Error {
  readonly code = 'auction_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_not_found');
    this.name = 'StaffDashboardSummaryNotFoundError';
  }
}

const allowedDashboardRoles = new Set(['account_owner', 'auction_manager', 'support_operator']);
const dashboardRowLimit = 25;
const lotCountKeys = [
  'published',
  'open',
  'closing',
  'finalizing',
  'sold',
  'passed',
  'withdrawn',
  'archived',
];
const uuidPathSegmentPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const dashboardPathPattern = /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/dashboard-summary$/;

export function staffDashboardSummaryIdsFromPath(
  path: string,
): StaffDashboardSummaryPathIds | null {
  const match = dashboardPathPattern.exec(path);

  if (!match || !uuidPathSegmentPattern.test(match[1])) {
    return null;
  }

  return {
    auctionId: match[1],
  };
}

export async function getStaffDashboardSummary(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: StaffDashboardSummaryPathIds | null,
): Promise<StaffDashboardSummary> {
  if (!ids) {
    throw new StaffDashboardSummaryNotFoundError();
  }

  authorizeDashboardRole(tenantContext);

  const auction = await getDashboardAuction(client, tenantContext, ids.auctionId);
  const [lotRows, readinessCounts, awaitingReviewQueue, blockedBidders, limitReachedBidders] =
    await Promise.all([
      getDashboardLots(client, tenantContext, ids.auctionId),
      getReadinessCounts(client, tenantContext, ids.auctionId),
      getDashboardRegistrations(client, tenantContext, ids.auctionId, 'awaiting_review'),
      getDashboardRegistrations(client, tenantContext, ids.auctionId, 'blocked'),
      getDashboardRegistrations(client, tenantContext, ids.auctionId, 'limit_reached'),
    ]);
  const [recentAcceptedBids, retainedRejectedBidAttempts, failedEmailSummary] = await Promise.all([
    getRecentAcceptedBids(client, tenantContext, ids.auctionId),
    getRetainedRejectedBidAttempts(client, tenantContext, ids.auctionId),
    getFailedEmailSummary(client, tenantContext),
  ]);
  const failedEmailCount = failedEmailCountFromSummary(failedEmailSummary);
  const { lotCounts, overdueOpenLots } = summarizeLots(lotRows, auction.server_time);
  const serverTime = auction.server_time.toISOString();

  return {
    auctionStatus: {
      auctionId: auction.id,
      biddingClosesAt: auction.bidding_closes_at.toISOString(),
      biddingOpensAt: auction.bidding_opens_at.toISOString(),
      currency: auction.currency,
      status: auction.status,
      tenantId: auction.tenant_id,
      timezone: auction.timezone,
      title: auction.title,
    },
    awaitingReviewQueue: awaitingReviewQueue.map(rowToRegistrationSummary),
    bidderReadinessCounts: {
      awaitingReview: readinessCounts.awaiting_review_count,
      blocked: readinessCounts.blocked_count,
      limitReached: readinessCounts.limit_reached_count,
      ready: readinessCounts.ready_count,
    },
    blockedBidders: blockedBidders.map(rowToRegistrationSummary),
    closeWorkerHealth: {
      checkedAt: serverTime,
      source: 'not_available',
      status: 'no_signal',
    },
    failedEmailCount,
    failedEmailSummary,
    limitReachedBidders: limitReachedBidders.map(rowToRegistrationSummary),
    lotCounts,
    recentAcceptedBids: recentAcceptedBids.map(rowToAcceptedBid),
    retainedRejectedBidAttempts: retainedRejectedBidAttempts.map(rowToRejectedAttempt),
    serverTime,
    overdueOpenLots,
  };
}

export function staffDashboardSummaryErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffDashboardSummaryForbiddenError ||
    error instanceof StaffDashboardSummaryNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_dashboard_summary_error', requestId),
    statusCode: 500,
  };
}

export function staffDashboardSummaryJson(summary: StaffDashboardSummary): JsonObject {
  return {
    auctionStatus: summary.auctionStatus,
    lotCounts: summary.lotCounts,
    bidderReadinessCounts: summary.bidderReadinessCounts,
    awaitingReviewQueue: summary.awaitingReviewQueue,
    blockedBidders: summary.blockedBidders,
    limitReachedBidders: summary.limitReachedBidders,
    recentAcceptedBids: summary.recentAcceptedBids,
    retainedRejectedBidAttempts: summary.retainedRejectedBidAttempts,
    failedEmailCount: summary.failedEmailCount,
    failedEmailSummary: summary.failedEmailSummary,
    overdueOpenLots: summary.overdueOpenLots,
    closeWorkerHealth: summary.closeWorkerHealth,
    serverTime: summary.serverTime,
  } as unknown as JsonObject;
}

function authorizeDashboardRole(tenantContext: StaffTenantContext): void {
  if (!allowedDashboardRoles.has(tenantContext.role)) {
    throw new StaffDashboardSummaryForbiddenError();
  }
}

async function getDashboardAuction(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<DashboardAuctionRow> {
  const result = await client.query<DashboardAuctionRow>(
    `
    select
      id::text,
      tenant_id::text,
      title,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      status,
      now() as server_time
    from auctions
    where tenant_id = $1
      and id = $2
    `,
    [tenantContext.tenantId, auctionId],
  );

  if (result.rowCount !== 1) {
    throw new StaffDashboardSummaryNotFoundError();
  }

  return result.rows[0];
}

async function getDashboardLots(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<DashboardLotRow[]> {
  const result = await client.query<DashboardLotRow>(
    `
    select
      id::text,
      lot_number,
      title,
      effective_close_at,
      status
    from lots
    where tenant_id = $1
      and auction_id = $2
      and status in ('published', 'open', 'sold', 'passed', 'withdrawn', 'archived')
    order by effective_close_at asc, lot_number, id
    `,
    [tenantContext.tenantId, auctionId],
  );

  return result.rows;
}

async function getReadinessCounts(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<DashboardReadinessCountsRow> {
  const result = await client.query<DashboardReadinessCountsRow>(
    `
    select
      count(*) filter (where readiness_status = 'ready')::int as ready_count,
      count(*) filter (where readiness_status = 'awaiting_review')::int as awaiting_review_count,
      count(*) filter (
        where readiness_status = 'blocked'
          or registration_status = 'blocked'
          or manual_blocked
      )::int as blocked_count,
      count(*) filter (
        where readiness_status = 'limit_reached'
          or readiness_blockers @> array['limit_reached']::text[]
      )::int as limit_reached_count
    from auction_registrations
    where tenant_id = $1
      and auction_id = $2
    `,
    [tenantContext.tenantId, auctionId],
  );

  return result.rows[0];
}

async function getDashboardRegistrations(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
  queue: 'awaiting_review' | 'blocked' | 'limit_reached',
): Promise<DashboardRegistrationRow[]> {
  const predicate =
    queue === 'awaiting_review'
      ? "ar.readiness_status = 'awaiting_review'"
      : queue === 'blocked'
        ? "(ar.readiness_status = 'blocked' or ar.registration_status = 'blocked' or ar.manual_blocked)"
        : "(ar.readiness_status = 'limit_reached' or ar.readiness_blockers @> array['limit_reached']::text[])";
  const result = await client.query<DashboardRegistrationRow>(
    `
    select
      ar.id::text as auction_registration_id,
      ar.bidder_profile_id::text,
      ar.registration_status,
      ar.readiness_status,
      ar.readiness_blockers,
      ar.manual_blocked,
      ar.manual_block_reason,
      ar.max_winning_lot_limit,
      ar.is_limit_unlimited,
      ar.current_leading_lot_count,
      ar.sold_lot_count,
      ar.total_winning_lot_count,
      ar.updated_at,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      bp.email::text as bidder_email
    from auction_registrations ar
    join bidder_profiles bp
      on bp.tenant_id = ar.tenant_id
      and bp.id = ar.bidder_profile_id
    where ar.tenant_id = $1
      and ar.auction_id = $2
      and ${predicate}
    order by ar.updated_at desc, ar.id
    limit $3
    `,
    [tenantContext.tenantId, auctionId, dashboardRowLimit],
  );

  return result.rows;
}

async function getRecentAcceptedBids(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<DashboardBidRow[]> {
  const result = await client.query<DashboardBidRow>(
    `
    select
      b.lot_id::text,
      l.lot_number,
      l.title as lot_title,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      b.amount::text,
      b.accepted_at
    from bids b
    join lots l
      on l.tenant_id = b.tenant_id
      and l.auction_id = b.auction_id
      and l.id = b.lot_id
    join bidder_profiles bp
      on bp.tenant_id = b.tenant_id
      and bp.id = b.bidder_profile_id
    where b.tenant_id = $1
      and b.auction_id = $2
    order by b.accepted_at desc, b.id desc
    limit $3
    `,
    [tenantContext.tenantId, auctionId, dashboardRowLimit],
  );

  return result.rows;
}

async function getRetainedRejectedBidAttempts(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<DashboardBidAttemptRow[]> {
  const result = await client.query<DashboardBidAttemptRow>(
    `
    select
      ba.lot_id::text,
      l.lot_number,
      l.title as lot_title,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      ba.rejection_reason,
      ba.submitted_at
    from bid_attempts ba
    join lots l
      on l.tenant_id = ba.tenant_id
      and l.auction_id = ba.auction_id
      and l.id = ba.lot_id
    left join bidder_profiles bp
      on bp.tenant_id = ba.tenant_id
      and bp.id = ba.bidder_profile_id
    where ba.tenant_id = $1
      and ba.auction_id = $2
      and ba.status = 'rejected'
      and ba.rejection_reason is not null
    order by ba.submitted_at desc, ba.id desc
    limit $3
    `,
    [tenantContext.tenantId, auctionId, dashboardRowLimit],
  );

  return result.rows;
}

async function getFailedEmailSummary(
  client: QueryClient,
  tenantContext: StaffTenantContext,
): Promise<StaffDashboardSummary['failedEmailSummary']> {
  try {
    const availability = await client.query<EmailOutboxAvailabilityRow>(
      `
      select
        to_regclass('public.email_outbox') is not null as exists,
        case
          when to_regclass('public.email_outbox') is null then false
          else has_table_privilege(current_user, 'public.email_outbox', 'select')
        end as readable
      `,
    );
    const row = availability.rows[0];

    if (!row?.exists) {
      return failedEmailSummaryPlaceholder('not_enabled');
    }

    if (!row.readable) {
      return failedEmailSummaryPlaceholder('not_app_readable');
    }

    return {
      ...(await getStaffEmailOutboxSummary(client, tenantContext)),
      source: 'email_outbox',
      status: 'available',
    };
  } catch {
    return failedEmailSummaryPlaceholder('unreadable');
  }
}

function failedEmailPlaceholder(source: string): StaffDashboardSummary['failedEmailCount'] {
  return {
    count: 0,
    failed: 0,
    retrying: 0,
    source,
    status: 'no_signal',
  };
}

function failedEmailSummaryPlaceholder(
  source: string,
): StaffDashboardSummary['failedEmailSummary'] {
  return {
    backlogCount: 0,
    failedCount: 0,
    recentFailedRows: [],
    retryingCount: 0,
    source,
    status: 'no_signal',
  };
}

function failedEmailCountFromSummary(
  summary: StaffDashboardSummary['failedEmailSummary'],
): StaffDashboardSummary['failedEmailCount'] {
  if (summary.status !== 'available') {
    return failedEmailPlaceholder(summary.source);
  }

  return {
    count: summary.failedCount + summary.retryingCount,
    failed: summary.failedCount,
    retrying: summary.retryingCount,
    source: summary.source,
    status: 'available',
  };
}

function summarizeLots(
  lots: DashboardLotRow[],
  serverTime: Date,
): Pick<StaffDashboardSummary, 'lotCounts' | 'overdueOpenLots'> {
  const lotCounts = Object.fromEntries(lotCountKeys.map((key) => [key, 0]));
  const overdueOpenLots: StaffDashboardSummary['overdueOpenLots'] = [];

  for (const lot of lots) {
    const displayStatus = displayStatusForLot(lot, serverTime);
    lotCounts[displayStatus] = (lotCounts[displayStatus] || 0) + 1;

    if (displayStatus === 'finalizing' && isOverdueOpenLot(lot, serverTime)) {
      overdueOpenLots.push({
        effectiveCloseAt: lot.effective_close_at.toISOString(),
        lot: rowToLotSummary(lot),
        secondsSinceDue: Math.max(
          0,
          Math.floor((serverTime.getTime() - lot.effective_close_at.getTime()) / 1000),
        ),
      });
    }
  }

  return {
    lotCounts,
    overdueOpenLots,
  };
}

function displayStatusForLot(row: DashboardLotRow, serverTime: Date): string {
  if (row.status === 'open' && serverTime >= row.effective_close_at) {
    return 'finalizing';
  }

  return row.status;
}

function isOverdueOpenLot(row: DashboardLotRow, serverTime: Date): boolean {
  return (
    row.status === 'open' && row.effective_close_at.getTime() < serverTime.getTime() - 2 * 60 * 1000
  );
}

function rowToRegistrationSummary(row: DashboardRegistrationRow): DashboardRegistrationSummary {
  return {
    auctionRegistrationId: row.auction_registration_id,
    bidder: bidderSummary({
      bidder_email: row.bidder_email,
      bidder_first_name: row.bidder_first_name,
      bidder_last_name: row.bidder_last_name,
      bidder_profile_id: row.bidder_profile_id,
    }),
    blockers: row.readiness_blockers,
    counts: {
      currentLeadingLotCount: row.current_leading_lot_count,
      soldLotCount: row.sold_lot_count,
      totalWinningLotCount: row.total_winning_lot_count,
    },
    limit: {
      isUnlimited: row.is_limit_unlimited,
      maxWinningLotLimit: row.max_winning_lot_limit,
    },
    manualBlock: {
      blocked: row.manual_blocked,
      reason: row.manual_block_reason,
    },
    readinessStatus: row.readiness_status,
    registrationStatus: row.registration_status,
    updatedAt: row.updated_at.toISOString(),
  };
}

function rowToAcceptedBid(
  row: DashboardBidRow,
): StaffDashboardSummary['recentAcceptedBids'][number] {
  return {
    acceptedAt: row.accepted_at.toISOString(),
    amount: row.amount,
    bidder: bidActivityBidderSummary(row),
    lot: rowToLotSummary(row),
  };
}

function rowToRejectedAttempt(
  row: DashboardBidAttemptRow,
): StaffDashboardSummary['retainedRejectedBidAttempts'][number] {
  return {
    attemptedAt: row.submitted_at.toISOString(),
    bidder:
      row.bidder_first_name && row.bidder_last_name
        ? bidActivityBidderSummary({
            bidder_first_name: row.bidder_first_name,
            bidder_last_name: row.bidder_last_name,
          })
        : null,
    lot: rowToLotSummary(row),
    rejectionCode: row.rejection_reason || 'REJECTED',
    rejectionMessage: rejectionMessage(row.rejection_reason),
  };
}

function bidderSummary(row: {
  bidder_email: string;
  bidder_first_name: string;
  bidder_last_name: string;
  bidder_profile_id: string;
}): DashboardBidderSummary {
  const label = `${row.bidder_first_name} ${row.bidder_last_name}`.trim() || row.bidder_email;

  return {
    bidderProfileId: row.bidder_profile_id,
    email: row.bidder_email,
    label,
  };
}

function bidActivityBidderSummary(row: {
  bidder_first_name: string;
  bidder_last_name: string;
}): DashboardBidActivityBidderSummary {
  return {
    label: `${row.bidder_first_name} ${row.bidder_last_name}`.trim() || 'Unknown bidder',
  };
}

function rowToLotSummary(row: {
  id?: string;
  lot_id?: string;
  lot_number: string;
  lot_title?: string;
  title?: string;
}): DashboardLotSummary {
  return {
    lotId: row.lot_id || row.id || '',
    lotNumber: row.lot_number,
    title: row.lot_title || row.title || '',
  };
}

function rejectionMessage(reason: string | null): string {
  switch (reason) {
    case 'BID_TOO_LOW':
      return 'Bid was below the next required bid.';
    case 'LIMIT_ZERO':
      return 'Bidder has no approved winning-lot limit.';
    case 'LIMIT_REACHED':
      return 'Bidder has reached the approved winning-lot limit.';
    case 'LOT_CLOSED':
      return 'Lot was closed when the bid arrived.';
    case 'LOT_WITHDRAWN':
      return 'Lot was withdrawn when the bid arrived.';
    case 'BIDDER_BLOCKED':
      return 'Bidder was blocked from bidding.';
    case 'DEPOSIT_NOT_VERIFIED':
      return 'Bidder deposit was not verified.';
    case 'PROOF_PENDING_REVIEW':
      return 'Bidder proof was still pending review.';
    case 'PROOF_REJECTED':
      return 'Bidder proof was rejected.';
    case 'SYSTEM_ERROR':
      return 'Bid could not be safely processed.';
    case 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST':
      return 'Bid request key was reused with different bid details.';
    default:
      return 'Bid was rejected.';
  }
}
