import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { BidderProfile } from './bidder-profile.ts';
import type { PublicTenant } from './public-tenant.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface BidderReadinessRow {
  accepted_terms_at: Date | null;
  auction_id: string;
  bidder_profile_id: string;
  current_leading_lot_count: number;
  deposit_status: string;
  id: string;
  is_limit_unlimited: boolean;
  max_winning_lot_limit: number | null;
  proof_status: string;
  readiness_blockers: string[];
  readiness_status: string;
  registration_status: string;
  sold_lot_count: number;
  tenant_id: string;
  total_winning_lot_count: number;
  verified_deposit_amount: string | null;
  verified_deposit_currency: string | null;
}

interface PublishedAuctionRow {
  id: string;
}

export interface BidderReadiness {
  auctionId: string;
  auctionRegistrationId: string;
  bidderProfileId: string;
  blockers: BidderReadinessBlocker[];
  counts: {
    currentLeadingLotCount: number;
    soldLotCount: number;
    totalWinningLotCount: number;
  };
  deposit: {
    status: string;
    verifiedAmount: string | null;
    verifiedCurrency: string | null;
  };
  limit: {
    isUnlimited: boolean;
    maxWinningLotLimit: number | null;
  };
  proof: {
    status: string;
  };
  readinessStatus: string;
  registrationStatus: string;
  tenantId: string;
  terms: {
    accepted: boolean;
    acceptedAt: string | null;
  };
}

export interface BidderReadinessBlocker {
  code: string;
  message: string;
}

export class BidderReadinessNotFoundError extends Error {
  readonly code = 'auction_registration_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_registration_not_found');
    this.name = 'BidderReadinessNotFoundError';
  }
}

export class BidderReadinessAuctionNotFoundError extends Error {
  readonly code = 'auction_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_not_found');
    this.name = 'BidderReadinessAuctionNotFoundError';
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const blockerMessages = new Map<string, string>([
  ['account_issue', 'Your bidder account needs attention before you can participate.'],
  ['deposit_awaiting_review', 'Your deposit proof is awaiting staff review.'],
  ['deposit_missing', 'Your deposit proof is required before you can participate.'],
  ['deposit_not_approved', 'Your deposit proof was not approved.'],
  ['limit_reached', 'You have reached your approved winning-lot limit for this auction.'],
  ['limit_zero', 'Your winning-lot limit has not been approved for this auction.'],
  ['manual_blocked', 'Your auction registration is blocked pending staff review.'],
  ['proof_awaiting_review', 'Your proof of payment is awaiting staff review.'],
  ['proof_not_approved', 'Your proof of payment was not approved.'],
  ['registration_awaiting_deposit', 'Your registration is awaiting deposit proof.'],
  ['registration_awaiting_review', 'Your registration is awaiting staff review.'],
  ['registration_pending', 'Your auction registration is pending review.'],
  ['registration_rejected', 'Your auction registration was not approved.'],
  ['terms_not_accepted', 'You need to accept the auction terms before you can participate.'],
]);

export function bidderReadinessAuctionIdFromPath(path: string): string | null {
  const match = /^\/auctions\/([^/]+)\/registration\/readiness$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export async function getBidderReadiness(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
): Promise<BidderReadiness> {
  const auction = await getPublishedAuction(client, tenant, auctionId);
  const result = await client.query<BidderReadinessRow>(
    `
    select
      id::text,
      tenant_id::text,
      auction_id::text,
      bidder_profile_id::text,
      registration_status,
      accepted_terms_at,
      proof_status,
      deposit_status,
      verified_deposit_amount::text,
      verified_deposit_currency,
      max_winning_lot_limit,
      is_limit_unlimited,
      current_leading_lot_count,
      sold_lot_count,
      total_winning_lot_count,
      readiness_status,
      readiness_blockers
    from auction_registrations
    where tenant_id = $1
      and auction_id = $2
      and bidder_profile_id = $3
    `,
    [tenant.tenantId, auction.id, profile.bidderProfileId],
  );

  if (result.rowCount !== 1) {
    throw new BidderReadinessNotFoundError();
  }

  return rowToBidderReadiness(result.rows[0]);
}

export function bidderReadinessErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof BidderReadinessNotFoundError ||
    error instanceof BidderReadinessAuctionNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('bidder_readiness_error', requestId),
    statusCode: 500,
  };
}

export function bidderReadinessJson(readiness: BidderReadiness): JsonObject {
  return {
    auctionRegistrationId: readiness.auctionRegistrationId,
    auctionId: readiness.auctionId,
    bidderProfileId: readiness.bidderProfileId,
    tenantId: readiness.tenantId,
    registrationStatus: readiness.registrationStatus,
    readinessStatus: readiness.readinessStatus,
    blockers: readiness.blockers.map((blocker) => ({
      code: blocker.code,
      message: blocker.message,
    })),
    terms: readiness.terms,
    proof: readiness.proof,
    deposit: readiness.deposit,
    limit: readiness.limit,
    counts: readiness.counts,
  };
}

async function getPublishedAuction(
  client: QueryClient,
  tenant: PublicTenant,
  auctionId: string | null,
): Promise<PublishedAuctionRow> {
  if (!auctionId) {
    throw new BidderReadinessAuctionNotFoundError();
  }

  const result = await client.query<PublishedAuctionRow>(
    `
    select id::text
    from auctions
    where tenant_id = $1
      and id = $2
      and status in ('published', 'open')
    `,
    [tenant.tenantId, auctionId],
  );

  if (result.rowCount !== 1) {
    throw new BidderReadinessAuctionNotFoundError();
  }

  return result.rows[0];
}

function rowToBidderReadiness(row: BidderReadinessRow): BidderReadiness {
  return {
    auctionId: row.auction_id,
    auctionRegistrationId: row.id,
    bidderProfileId: row.bidder_profile_id,
    blockers: row.readiness_blockers.map((code) => ({
      code,
      message: blockerMessages.get(code) || 'Your auction registration is not ready yet.',
    })),
    counts: {
      currentLeadingLotCount: row.current_leading_lot_count,
      soldLotCount: row.sold_lot_count,
      totalWinningLotCount: row.total_winning_lot_count,
    },
    deposit: {
      status: row.deposit_status,
      verifiedAmount: row.verified_deposit_amount,
      verifiedCurrency: row.verified_deposit_currency,
    },
    limit: {
      isUnlimited: row.is_limit_unlimited,
      maxWinningLotLimit: row.max_winning_lot_limit,
    },
    proof: {
      status: row.proof_status,
    },
    readinessStatus: row.readiness_status,
    registrationStatus: row.registration_status,
    tenantId: row.tenant_id,
    terms: {
      accepted: row.accepted_terms_at !== null,
      acceptedAt: row.accepted_terms_at ? row.accepted_terms_at.toISOString() : null,
    },
  };
}
