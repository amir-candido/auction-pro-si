import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { PublicTenant } from './public-tenant.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface PublicLotRow {
  auction_id: string;
  category: string | null;
  current_bid_amount: string | null;
  current_bid_increment: string;
  description: string | null;
  effective_close_at: Date;
  id: string;
  lot_number: string;
  minimum_bid_increment: string;
  next_required_bid: string;
  opening_bid_amount: string;
  scheduled_close_at: Date;
  status: string;
  title: string;
}

export interface PublicLot {
  auctionId: string;
  category: string | null;
  currentBidAmount: string | null;
  currentBidIncrement: string;
  description: string | null;
  effectiveCloseAt: string;
  lotId: string;
  lotNumber: string;
  minimumBidIncrement: string;
  nextRequiredBid: string;
  openingBidAmount: string;
  scheduledCloseAt: string;
  status: string;
  title: string;
}

export class PublicLotNotFoundError extends Error {
  readonly code = 'public_lot_not_found';
  readonly statusCode = 404;

  constructor() {
    super('public_lot_not_found');
    this.name = 'PublicLotNotFoundError';
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listPublicLots(
  client: QueryClient,
  tenant: PublicTenant,
  auctionId: string | null,
): Promise<PublicLot[]> {
  if (!auctionId) {
    throw new PublicLotNotFoundError();
  }

  await assertPublishedAuctionExists(client, tenant, auctionId);

  const result = await client.query<PublicLotRow>(
    `
    select
      id::text,
      auction_id::text,
      lot_number,
      title,
      description,
      category,
      opening_bid_amount::text,
      minimum_bid_increment::text,
      coalesce(increment_tier.increment_amount, minimum_bid_increment)::text as current_bid_increment,
      current_bid_amount::text,
      (
        case
          when current_bid_amount is null then opening_bid_amount
          else current_bid_amount + coalesce(increment_tier.increment_amount, minimum_bid_increment)
        end
      )::text as next_required_bid,
      scheduled_close_at,
      effective_close_at,
      status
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
      and status in ('published', 'open')
    order by lot_number, id
    `,
    [tenant.tenantId, auctionId],
  );

  return result.rows.map(rowToPublicLot);
}

export async function getPublicLot(
  client: QueryClient,
  tenant: PublicTenant,
  pathIds: PublicLotPathIds | null,
): Promise<PublicLot> {
  if (!pathIds) {
    throw new PublicLotNotFoundError();
  }

  await assertPublishedAuctionExists(client, tenant, pathIds.auctionId);

  const result = await client.query<PublicLotRow>(
    `
    select
      id::text,
      auction_id::text,
      lot_number,
      title,
      description,
      category,
      opening_bid_amount::text,
      minimum_bid_increment::text,
      coalesce(increment_tier.increment_amount, minimum_bid_increment)::text as current_bid_increment,
      current_bid_amount::text,
      (
        case
          when current_bid_amount is null then opening_bid_amount
          else current_bid_amount + coalesce(increment_tier.increment_amount, minimum_bid_increment)
        end
      )::text as next_required_bid,
      scheduled_close_at,
      effective_close_at,
      status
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
      and id = $3
      and status in ('published', 'open')
    `,
    [tenant.tenantId, pathIds.auctionId, pathIds.lotId],
  );

  if (result.rowCount !== 1) {
    throw new PublicLotNotFoundError();
  }

  return rowToPublicLot(result.rows[0]);
}

export interface PublicLotPathIds {
  auctionId: string;
  lotId: string;
}

export function publicAuctionIdForLotsFromPath(path: string): string | null {
  const match = /^\/public\/auctions\/([^/]+)\/lots$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function publicLotIdsFromPath(path: string): PublicLotPathIds | null {
  const match = /^\/public\/auctions\/([^/]+)\/lots\/([^/]+)$/.exec(path);

  if (!match || !uuidPattern.test(match[1]) || !uuidPattern.test(match[2])) {
    return null;
  }

  return {
    auctionId: match[1],
    lotId: match[2],
  };
}

export function publicLotErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof PublicLotNotFoundError) {
    return {
      body: errorResponse('not_found', requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('public_lot_error', requestId),
    statusCode: 500,
  };
}

export function publicLotJson(lot: PublicLot): JsonObject {
  return {
    lotId: lot.lotId,
    auctionId: lot.auctionId,
    lotNumber: lot.lotNumber,
    title: lot.title,
    description: lot.description,
    category: lot.category,
    openingBidAmount: lot.openingBidAmount,
    minimumBidIncrement: lot.minimumBidIncrement,
    currentBidAmount: lot.currentBidAmount,
    currentBidIncrement: lot.currentBidIncrement,
    nextRequiredBid: lot.nextRequiredBid,
    scheduledCloseAt: lot.scheduledCloseAt,
    effectiveCloseAt: lot.effectiveCloseAt,
    status: lot.status,
  };
}

async function assertPublishedAuctionExists(
  client: QueryClient,
  tenant: PublicTenant,
  auctionId: string,
): Promise<void> {
  const result = await client.query(
    `
    select 1
    from auctions
    where tenant_id = $1
      and id = $2
      and status in ('published', 'open', 'closing')
    `,
    [tenant.tenantId, auctionId],
  );

  if (result.rowCount !== 1) {
    throw new PublicLotNotFoundError();
  }
}

function rowToPublicLot(row: PublicLotRow): PublicLot {
  return {
    auctionId: row.auction_id,
    category: row.category,
    currentBidAmount: row.current_bid_amount,
    currentBidIncrement: row.current_bid_increment,
    description: row.description,
    effectiveCloseAt: row.effective_close_at.toISOString(),
    lotId: row.id,
    lotNumber: row.lot_number,
    minimumBidIncrement: row.minimum_bid_increment,
    nextRequiredBid: row.next_required_bid,
    openingBidAmount: row.opening_bid_amount,
    scheduledCloseAt: row.scheduled_close_at.toISOString(),
    status: row.status,
    title: row.title,
  };
}
