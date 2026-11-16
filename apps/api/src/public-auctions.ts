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

interface PublicAuctionRow {
  bidding_closes_at: Date;
  bidding_opens_at: Date;
  currency: string;
  description: string | null;
  id: string;
  published_at: Date | null;
  status: string;
  timezone: string;
  title: string;
}

export interface PublicAuction {
  auctionId: string;
  biddingClosesAt: string;
  biddingOpensAt: string;
  currency: string;
  description: string | null;
  publishedAt: string | null;
  status: string;
  timezone: string;
  title: string;
}

export class PublicAuctionNotFoundError extends Error {
  readonly code = 'public_auction_not_found';
  readonly statusCode = 404;

  constructor() {
    super('public_auction_not_found');
    this.name = 'PublicAuctionNotFoundError';
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function setPublicTenantContext(
  client: QueryClient,
  tenant: PublicTenant,
  requestId: string,
): Promise<void> {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'system', true),
      set_config('app.current_actor_user_id', '', true),
      set_config('app.current_request_id', $2, true)
    `,
    [tenant.tenantId, requestId],
  );
}

export async function listPublicAuctions(
  client: QueryClient,
  tenant: PublicTenant,
): Promise<PublicAuction[]> {
  const result = await client.query<PublicAuctionRow>(
    `
    select
      id::text,
      title,
      description,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      status,
      published_at
    from auctions
    where tenant_id = $1
      and status in ('published', 'open', 'closing')
    order by bidding_opens_at asc, id
    `,
    [tenant.tenantId],
  );

  return result.rows.map(rowToPublicAuction);
}

export async function getPublicAuction(
  client: QueryClient,
  tenant: PublicTenant,
  auctionId: string | null,
): Promise<PublicAuction> {
  if (!auctionId) {
    throw new PublicAuctionNotFoundError();
  }

  const result = await client.query<PublicAuctionRow>(
    `
    select
      id::text,
      title,
      description,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      status,
      published_at
    from auctions
    where tenant_id = $1
      and id = $2
      and status in ('published', 'open', 'closing')
    `,
    [tenant.tenantId, auctionId],
  );

  if (result.rowCount !== 1) {
    throw new PublicAuctionNotFoundError();
  }

  return rowToPublicAuction(result.rows[0]);
}

export function publicAuctionIdFromPath(path: string): string | null {
  const match = /^\/public\/auctions\/([^/]+)$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function publicAuctionErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof PublicAuctionNotFoundError) {
    return {
      body: errorResponse('not_found', requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('public_auction_error', requestId),
    statusCode: 500,
  };
}

export function publicAuctionJson(auction: PublicAuction): JsonObject {
  return {
    auctionId: auction.auctionId,
    title: auction.title,
    description: auction.description,
    timezone: auction.timezone,
    currency: auction.currency,
    biddingOpensAt: auction.biddingOpensAt,
    biddingClosesAt: auction.biddingClosesAt,
    status: auction.status,
    publishedAt: auction.publishedAt,
  };
}

function rowToPublicAuction(row: PublicAuctionRow): PublicAuction {
  return {
    auctionId: row.id,
    biddingClosesAt: row.bidding_closes_at.toISOString(),
    biddingOpensAt: row.bidding_opens_at.toISOString(),
    currency: row.currency,
    description: row.description,
    publishedAt: row.published_at ? row.published_at.toISOString() : null,
    status: row.status,
    timezone: row.timezone,
    title: row.title,
  };
}
