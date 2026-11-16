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

interface AuctionSummaryAuctionRow {
  bidding_closes_at: Date;
  bidding_opens_at: Date;
  currency: string;
  effective_close_at: Date | null;
  id: string;
  server_time: Date;
  soft_close_max_extensions: number | null;
  status: string;
  tenant_id: string;
  timezone: string;
  title: string;
  trailing_close_enabled: boolean;
  trailing_close_extension_count: number;
}

interface AuctionSummaryLotRow {
  bid_count: number;
  current_bid_amount: string | null;
  current_bid_increment: string;
  current_leader_present: boolean;
  effective_close_at: Date;
  final_sale_amount: string | null;
  final_winner_auction_registration_id: string | null;
  final_winner_bidder_profile_id: string | null;
  finalized_at: Date | null;
  id: string;
  lot_number: string;
  minimum_bid_increment: string;
  next_required_bid: string;
  opening_bid_amount: string;
  soft_close_extension_count: number;
  stored_status: string;
  title: string;
}

export interface StaffAuctionSummaryPathIds {
  auctionId: string;
}

export interface StaffAuctionSummary {
  auction: {
    auctionId: string;
    biddingClosesAt: string;
    biddingOpensAt: string;
    currency: string;
    effectiveCloseAt: string | null;
    status: string;
    tenantId: string;
    timezone: string;
    title: string;
    trailingClose: {
      enabled: boolean;
      extensionCount: number;
      reason: 'accepted_bid_in_trailing_window' | 'not_extended';
    };
  };
  liveLots: Array<{
    bidCount: number;
    canAcceptBids: boolean;
    currentBidAmount: string | null;
    currentBidIncrement: string;
    currentLeader: {
      isPresent: boolean;
    };
    displayStatus: string;
    effectiveCloseAt: string;
    lotId: string;
    lotNumber: string;
    nextRequiredBid: string;
    softCloseExtensionCount: number;
    softCloseMaxExtensionsReached: boolean;
    storedStatus: string;
    title: string;
  }>;
  lotCounts: Record<string, number>;
  outcomeLots: Array<{
    displayStatus: string;
    effectiveCloseAt: string;
    finalOutcome: {
      finalSaleAmount: string | null;
      finalizedAt: string | null;
      winnerAuctionRegistrationId: string | null;
      winnerBidderProfileId: string | null;
    };
    lotId: string;
    lotNumber: string;
    storedStatus: string;
    title: string;
  }>;
  serverTime: string;
  signals: {
    finalizingLotCount: number;
    liveLotCount: number;
    overdueOpenLotCount: number;
  };
  overdueOpenLots: Array<{
    auctionId: string;
    effectiveCloseAt: string;
    lotId: string;
    message: string;
    secondsSinceDue: number;
    tenantId: string;
  }>;
}

export class StaffAuctionSummaryNotFoundError extends Error {
  readonly code = 'auction_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_not_found');
    this.name = 'StaffAuctionSummaryNotFoundError';
  }
}

const uuidPathSegmentPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const summaryPathPattern = /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/summary$/;
const finalStatuses = new Set(['sold', 'passed', 'withdrawn', 'archived']);

export function staffAuctionSummaryIdsFromPath(path: string): StaffAuctionSummaryPathIds | null {
  const match = summaryPathPattern.exec(path);

  if (!match || !uuidPathSegmentPattern.test(match[1])) {
    return null;
  }

  return {
    auctionId: match[1],
  };
}

export async function getStaffAuctionSummary(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: StaffAuctionSummaryPathIds | null,
): Promise<StaffAuctionSummary> {
  if (!ids) {
    throw new StaffAuctionSummaryNotFoundError();
  }

  const auctionResult = await client.query<AuctionSummaryAuctionRow>(
    `
    select
      id::text,
      tenant_id::text,
      title,
      timezone,
      currency,
      effective_close_at,
      bidding_opens_at,
      bidding_closes_at,
      status,
      trailing_close_enabled,
      trailing_close_extension_count,
      soft_close_max_extensions,
      now() as server_time
    from auctions
    where tenant_id = $1
      and id = $2
    `,
    [tenantContext.tenantId, ids.auctionId],
  );

  if (auctionResult.rowCount !== 1) {
    throw new StaffAuctionSummaryNotFoundError();
  }

  const auction = auctionResult.rows[0];
  const lotResult = await client.query<AuctionSummaryLotRow>(
    `
    select
      id::text,
      lot_number,
      title,
      opening_bid_amount::text,
      coalesce(increment_tier.increment_amount, minimum_bid_increment)::text as current_bid_increment,
      current_bid_amount::text,
      (
        case
          when current_bid_amount is null then opening_bid_amount
          else current_bid_amount + coalesce(increment_tier.increment_amount, minimum_bid_increment)
        end
      )::text as next_required_bid,
      current_leading_auction_registration_id is not null as current_leader_present,
      bid_count,
      effective_close_at,
      final_winner_bidder_profile_id::text,
      final_winner_auction_registration_id::text,
      final_sale_amount::text,
      finalized_at,
      soft_close_extension_count,
      status as stored_status
    from lots
    left join lateral (
      select increment_amount
      from auction_increment_tiers
      where tenant_id = lots.tenant_id
        and auction_id = lots.auction_id
        and starts_at_amount <= coalesce(lots.current_bid_amount, lots.opening_bid_amount)
      order by starts_at_amount desc
      limit 1
    ) increment_tier on true
    where tenant_id = $1
      and auction_id = $2
      and status in ('published', 'open', 'sold', 'passed', 'withdrawn', 'archived')
    order by effective_close_at asc, lot_number, id
    `,
    [tenantContext.tenantId, ids.auctionId],
  );

  return rowsToSummary(auction, lotResult.rows);
}

export function staffAuctionSummaryErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffAuctionSummaryNotFoundError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_auction_summary_error', requestId),
    statusCode: 500,
  };
}

export function staffAuctionSummaryJson(summary: StaffAuctionSummary): JsonObject {
  return {
    auction: summary.auction,
    lotCounts: summary.lotCounts,
    liveLots: summary.liveLots,
    outcomeLots: summary.outcomeLots,
    signals: summary.signals,
    overdueOpenLots: summary.overdueOpenLots,
    serverTime: summary.serverTime,
  };
}

function rowsToSummary(
  auction: AuctionSummaryAuctionRow,
  lotRows: AuctionSummaryLotRow[],
): StaffAuctionSummary {
  const lotCounts: Record<string, number> = {};
  const liveLots: StaffAuctionSummary['liveLots'] = [];
  const outcomeLots: StaffAuctionSummary['outcomeLots'] = [];
  const overdueOpenLots: StaffAuctionSummary['overdueOpenLots'] = [];

  for (const lot of lotRows) {
    const displayStatus = displayStatusForLot(lot, auction.server_time);
    lotCounts[displayStatus] = (lotCounts[displayStatus] || 0) + 1;

    if (displayStatus === 'open' || displayStatus === 'finalizing') {
      liveLots.push({
        bidCount: lot.bid_count,
        canAcceptBids:
          auctionStatusCanAcceptBids(auction.status) &&
          lot.stored_status === 'open' &&
          auction.server_time < lot.effective_close_at,
        currentBidAmount: lot.current_bid_amount,
        currentBidIncrement: lot.current_bid_increment,
        currentLeader: {
          isPresent: lot.current_leader_present,
        },
        displayStatus,
        effectiveCloseAt: lot.effective_close_at.toISOString(),
        lotId: lot.id,
        lotNumber: lot.lot_number,
        nextRequiredBid: lot.next_required_bid,
        softCloseExtensionCount: lot.soft_close_extension_count,
        softCloseMaxExtensionsReached:
          auction.soft_close_max_extensions !== null &&
          lot.soft_close_extension_count >= auction.soft_close_max_extensions,
        storedStatus: lot.stored_status,
        title: lot.title,
      });
    }

    if (displayStatus === 'finalizing' && isOverdueOpenLot(lot, auction.server_time)) {
      overdueOpenLots.push({
        auctionId: auction.id,
        effectiveCloseAt: lot.effective_close_at.toISOString(),
        lotId: lot.id,
        message: 'This open lot is overdue for closing. AuctionPro is retrying the close process.',
        secondsSinceDue: Math.max(
          0,
          Math.floor((auction.server_time.getTime() - lot.effective_close_at.getTime()) / 1000),
        ),
        tenantId: auction.tenant_id,
      });
    }

    if (displayStatus === 'sold' || displayStatus === 'passed') {
      outcomeLots.push({
        displayStatus,
        effectiveCloseAt: lot.effective_close_at.toISOString(),
        finalOutcome: {
          finalSaleAmount: lot.final_sale_amount,
          finalizedAt: lot.finalized_at?.toISOString() ?? null,
          winnerAuctionRegistrationId: lot.final_winner_auction_registration_id,
          winnerBidderProfileId: lot.final_winner_bidder_profile_id,
        },
        lotId: lot.id,
        lotNumber: lot.lot_number,
        storedStatus: lot.stored_status,
        title: lot.title,
      });
    }
  }

  return {
    auction: {
      auctionId: auction.id,
      biddingClosesAt: auction.bidding_closes_at.toISOString(),
      biddingOpensAt: auction.bidding_opens_at.toISOString(),
      currency: auction.currency,
      effectiveCloseAt: auction.effective_close_at?.toISOString() ?? null,
      status: auction.status,
      tenantId: auction.tenant_id,
      timezone: auction.timezone,
      title: auction.title,
      trailingClose: {
        enabled: auction.trailing_close_enabled,
        extensionCount: auction.trailing_close_extension_count,
        reason:
          auction.trailing_close_enabled && auction.trailing_close_extension_count > 0
            ? 'accepted_bid_in_trailing_window'
            : 'not_extended',
      },
    },
    liveLots,
    lotCounts,
    outcomeLots,
    serverTime: auction.server_time.toISOString(),
    signals: {
      finalizingLotCount: lotCounts.finalizing || 0,
      liveLotCount: liveLots.filter((lot) => !finalStatuses.has(lot.displayStatus)).length,
      overdueOpenLotCount: overdueOpenLots.length,
    },
    overdueOpenLots,
  };
}

function displayStatusForLot(row: AuctionSummaryLotRow, serverTime: Date): string {
  if (row.stored_status === 'open' && serverTime >= row.effective_close_at) {
    return 'finalizing';
  }

  return row.stored_status;
}

function auctionStatusCanAcceptBids(status: string): boolean {
  return status === 'open' || status === 'closing';
}

function isOverdueOpenLot(row: AuctionSummaryLotRow, serverTime: Date): boolean {
  return (
    row.stored_status === 'open' &&
    row.effective_close_at.getTime() < serverTime.getTime() - 2 * 60 * 1000
  );
}
