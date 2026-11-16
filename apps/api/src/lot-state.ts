import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { BidderUserContext } from './bidder-identity.ts';
import type { PublicTenant } from './public-tenant.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface LotStateRow {
  auction_id: string;
  auction_status: string;
  bid_count: number;
  current_bid_amount: string | null;
  current_bid_increment: string;
  current_leading_auction_registration_id: string | null;
  effective_close_at: Date;
  lot_id: string;
  minimum_bid_increment: string;
  next_required_bid: string;
  opening_bid_amount: string;
  server_time: Date;
  stored_status: string;
  trailing_close_enabled: boolean;
  trailing_close_extension_count: number;
}

interface BidderLotStateRow {
  auction_registration_id: string;
  current_leading_lot_count: number;
  is_limit_unlimited: boolean;
  max_winning_lot_limit: number | null;
  readiness_status: string;
  registration_status: string;
  sold_lot_count: number;
  total_winning_lot_count: number;
}

export interface LotStatePathIds {
  auctionId: string;
  lotId: string;
}

export interface LotState {
  auctionId: string;
  bidCount: number;
  bidderState?: {
    isCurrentLeader: boolean;
    limit: {
      isLimitReached: boolean;
      isLimitUnlimited: boolean;
      maxWinningLotLimit: number | null;
    };
    readinessStatus: string;
    registrationStatus: string;
    status: 'limit_reached' | 'not_eligible' | 'outbid' | 'winning';
    winningLotCount: {
      currentLeadingLotCount: number;
      soldLotCount: number;
      totalWinningLotCount: number;
    };
  };
  canAcceptBids: boolean;
  currentBidAmount: string | null;
  currentBidIncrement: string;
  currentLeader: {
    isAuthenticatedBidder?: boolean;
    isPresent: boolean;
  };
  displayStatus: string;
  effectiveCloseAt: string;
  lotId: string;
  message: string;
  nextRequiredBid: string;
  serverTime: string;
  storedStatus: string;
  trailingClose: {
    enabled: boolean;
    extensionCount: number;
    reason: 'accepted_bid_in_trailing_window' | 'not_extended';
  };
}

export class LotStateNotFoundError extends Error {
  readonly code = 'lot_state_not_found';
  readonly statusCode = 404;

  constructor() {
    super('lot_state_not_found');
    this.name = 'LotStateNotFoundError';
  }
}

const uuidPathSegmentPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function lotStateIdsFromPath(path: string): LotStatePathIds | null {
  const match = /^\/auctions\/([^/]+)\/lots\/([^/]+)\/state$/.exec(path);

  if (!match || !uuidPathSegmentPattern.test(match[1]) || !uuidPathSegmentPattern.test(match[2])) {
    return null;
  }

  return {
    auctionId: match[1],
    lotId: match[2],
  };
}

export async function getLotState(
  client: QueryClient,
  tenant: PublicTenant,
  ids: LotStatePathIds | null,
  bidderUser?: BidderUserContext,
): Promise<LotState> {
  if (!ids) {
    throw new LotStateNotFoundError();
  }

  const lotResult = await client.query<LotStateRow>(
    `
    select
      a.id::text as auction_id,
      a.status as auction_status,
      l.id::text as lot_id,
      l.status as stored_status,
      l.opening_bid_amount::text,
      coalesce(increment_tier.increment_amount, l.minimum_bid_increment)::text as current_bid_increment,
      l.current_bid_amount::text,
      (
        case
          when l.current_bid_amount is null then l.opening_bid_amount
          else l.current_bid_amount + coalesce(increment_tier.increment_amount, l.minimum_bid_increment)
        end
      )::text as next_required_bid,
      l.current_leading_auction_registration_id::text,
      l.bid_count,
      l.effective_close_at,
      a.trailing_close_enabled,
      a.trailing_close_extension_count,
      now() as server_time
    from auctions a
    join lots l
      on l.tenant_id = a.tenant_id
      and l.auction_id = a.id
    left join lateral (
      select increment_amount
      from auction_increment_tiers
      where tenant_id = l.tenant_id
        and auction_id = l.auction_id
        and starts_at_amount <= coalesce(l.current_bid_amount, l.opening_bid_amount)
      order by starts_at_amount desc
      limit 1
    ) increment_tier on true
    where a.tenant_id = $1
      and a.id = $2
      and l.id = $3
      and a.status in ('published', 'open', 'closing', 'closed', 'archived')
      and l.status in ('published', 'open', 'sold', 'passed', 'withdrawn', 'archived')
    `,
    [tenant.tenantId, ids.auctionId, ids.lotId],
  );

  if (lotResult.rowCount !== 1) {
    throw new LotStateNotFoundError();
  }

  const lot = lotResult.rows[0];
  const bidderRegistration = bidderUser
    ? await bidderLotState(client, tenant, ids.auctionId, bidderUser)
    : undefined;

  return rowToLotState(lot, bidderRegistration);
}

export function lotStateErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof LotStateNotFoundError) {
    return {
      body: errorResponse('not_found', requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('lot_state_error', requestId),
    statusCode: 500,
  };
}

export function lotStateJson(lotState: LotState): JsonObject {
  return {
    auctionId: lotState.auctionId,
    lotId: lotState.lotId,
    storedStatus: lotState.storedStatus,
    displayStatus: lotState.displayStatus,
    canAcceptBids: lotState.canAcceptBids,
    currentBidAmount: lotState.currentBidAmount,
    currentBidIncrement: lotState.currentBidIncrement,
    currentLeader: lotState.currentLeader,
    message: lotState.message,
    nextRequiredBid: lotState.nextRequiredBid,
    bidCount: lotState.bidCount,
    effectiveCloseAt: lotState.effectiveCloseAt,
    trailingClose: lotState.trailingClose,
    serverTime: lotState.serverTime,
    ...(lotState.bidderState ? { bidderState: lotState.bidderState } : {}),
  };
}

function rowToLotState(
  row: LotStateRow,
  bidderRegistration: BidderLotStateRow | null | undefined,
): LotState {
  const displayStatus = displayStatusForLot(row);
  const isCurrentLeader =
    !!bidderRegistration &&
    row.current_leading_auction_registration_id === bidderRegistration.auction_registration_id;

  return {
    auctionId: row.auction_id,
    bidCount: row.bid_count,
    bidderState:
      bidderRegistration === undefined
        ? undefined
        : bidderRegistration
          ? bidderStateForRegistration(bidderRegistration, isCurrentLeader)
          : notRegisteredBidderState(),
    canAcceptBids:
      auctionStatusCanAcceptBids(row.auction_status) &&
      row.stored_status === 'open' &&
      row.server_time < row.effective_close_at,
    currentBidAmount: row.current_bid_amount,
    currentBidIncrement: row.current_bid_increment,
    currentLeader: {
      ...(bidderRegistration !== undefined ? { isAuthenticatedBidder: isCurrentLeader } : {}),
      isPresent: row.current_leading_auction_registration_id !== null,
    },
    displayStatus,
    effectiveCloseAt: row.effective_close_at.toISOString(),
    lotId: row.lot_id,
    message: messageForDisplayStatus(displayStatus),
    nextRequiredBid: row.next_required_bid,
    serverTime: row.server_time.toISOString(),
    storedStatus: row.stored_status,
    trailingClose: {
      enabled: row.trailing_close_enabled,
      extensionCount: row.trailing_close_extension_count,
      reason:
        row.trailing_close_enabled && row.trailing_close_extension_count > 0
          ? 'accepted_bid_in_trailing_window'
          : 'not_extended',
    },
  };
}

async function bidderLotState(
  client: QueryClient,
  tenant: PublicTenant,
  auctionId: string,
  bidderUser: BidderUserContext,
): Promise<BidderLotStateRow | null> {
  const result = await client.query<BidderLotStateRow>(
    `
    select
      ar.id::text as auction_registration_id,
      ar.registration_status,
      ar.readiness_status,
      ar.max_winning_lot_limit,
      ar.is_limit_unlimited,
      ar.current_leading_lot_count,
      ar.sold_lot_count,
      ar.total_winning_lot_count
    from bidder_profiles bp
    join auction_registrations ar
      on ar.tenant_id = bp.tenant_id
      and ar.bidder_profile_id = bp.id
    where bp.tenant_id = $1
      and bp.user_id = $2
      and bp.status = 'active'
      and ar.auction_id = $3
    `,
    [tenant.tenantId, bidderUser.userId, auctionId],
  );

  return result.rows[0] || null;
}

function bidderStateForRegistration(
  registration: BidderLotStateRow,
  isCurrentLeader: boolean,
): NonNullable<LotState['bidderState']> {
  const isLimitReached = limitReached(registration);

  return {
    isCurrentLeader,
    limit: {
      isLimitReached,
      isLimitUnlimited: registration.is_limit_unlimited,
      maxWinningLotLimit: registration.max_winning_lot_limit,
    },
    readinessStatus: registration.readiness_status,
    registrationStatus: registration.registration_status,
    status: bidderStatus(registration, isCurrentLeader, isLimitReached),
    winningLotCount: {
      currentLeadingLotCount: registration.current_leading_lot_count,
      soldLotCount: registration.sold_lot_count,
      totalWinningLotCount: registration.total_winning_lot_count,
    },
  };
}

function notRegisteredBidderState(): NonNullable<LotState['bidderState']> {
  return {
    isCurrentLeader: false,
    limit: {
      isLimitReached: false,
      isLimitUnlimited: false,
      maxWinningLotLimit: null,
    },
    readinessStatus: 'not_registered',
    registrationStatus: 'not_registered',
    status: 'not_eligible',
    winningLotCount: {
      currentLeadingLotCount: 0,
      soldLotCount: 0,
      totalWinningLotCount: 0,
    },
  };
}

function bidderStatus(
  registration: BidderLotStateRow,
  isCurrentLeader: boolean,
  isLimitReached: boolean,
): 'limit_reached' | 'not_eligible' | 'outbid' | 'winning' {
  if (isCurrentLeader) {
    return 'winning';
  }

  if (isLimitReached) {
    return 'limit_reached';
  }

  if (
    registration.registration_status !== 'approved' ||
    registration.readiness_status !== 'ready'
  ) {
    return 'not_eligible';
  }

  return 'outbid';
}

function displayStatusForLot(row: LotStateRow): string {
  if (row.stored_status === 'open' && row.server_time >= row.effective_close_at) {
    return 'finalizing';
  }

  return row.stored_status;
}

function auctionStatusCanAcceptBids(status: string): boolean {
  return status === 'open' || status === 'closing';
}

function messageForDisplayStatus(displayStatus: string): string {
  if (displayStatus === 'finalizing') {
    return 'This lot is closing. Final result is being confirmed.';
  }

  if (displayStatus === 'open') {
    return 'This lot is open for bidding.';
  }

  if (displayStatus === 'sold') {
    return 'This lot has sold.';
  }

  if (displayStatus === 'passed') {
    return 'This lot has passed.';
  }

  if (displayStatus === 'withdrawn') {
    return 'This lot has been withdrawn.';
  }

  return 'This lot is not accepting bids.';
}

function limitReached(registration: BidderLotStateRow): boolean {
  return (
    !registration.is_limit_unlimited &&
    registration.max_winning_lot_limit !== null &&
    registration.total_winning_lot_count >= registration.max_winning_lot_limit
  );
}
