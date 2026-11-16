import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { BidderUserContext } from './bidder-identity.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface PlaceBidInput {
  amount: string;
  bidMode: 'manual' | 'proxy';
  idempotencyKey: string;
}

export class BidPlacementInputError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code = 'invalid_bid_input', statusCode = 400) {
    super(code);
    this.name = 'BidPlacementInputError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const uuidPathSegmentPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const amountPattern = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;

export function parsePlaceBidInput(value: unknown): PlaceBidInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BidPlacementInputError();
  }

  const body = value as Record<string, unknown>;

  if (typeof body.amount !== 'string' || !amountPattern.test(body.amount.trim())) {
    throw new BidPlacementInputError('INVALID_AMOUNT');
  }

  if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.trim().length === 0) {
    throw new BidPlacementInputError('MISSING_IDEMPOTENCY_KEY');
  }

  if (body.idempotencyKey.trim().length > 128) {
    throw new BidPlacementInputError('INVALID_IDEMPOTENCY_KEY');
  }

  let bidMode: PlaceBidInput['bidMode'] = 'manual';

  if (Object.prototype.hasOwnProperty.call(body, 'bidMode')) {
    if (body.bidMode !== 'manual' && body.bidMode !== 'proxy') {
      throw new BidPlacementInputError('INVALID_BID_MODE');
    }

    bidMode = body.bidMode;
  }

  return {
    amount: body.amount.trim(),
    bidMode,
    idempotencyKey: body.idempotencyKey.trim(),
  };
}

export function bidPlacementIdsFromPath(path: string): { auctionId: string; lotId: string } {
  const match = /^\/auctions\/([^/]+)\/lots\/([^/]+)\/bids$/.exec(path);

  if (!match || !uuidPathSegmentPattern.test(match[1]) || !uuidPathSegmentPattern.test(match[2])) {
    throw new BidPlacementInputError();
  }

  return {
    auctionId: match[1],
    lotId: match[2],
  };
}

export async function placeBid(
  client: QueryClient,
  bidderUser: BidderUserContext,
  ids: { auctionId: string; lotId: string },
  input: PlaceBidInput,
  context: {
    ipAddress: string | null;
    requestId: string;
    userAgent: string | null;
  },
): Promise<JsonObject> {
  const result = await client.query<{ result: JsonObject }>(
    `
    select place_bid($1, $2, $3, $4::numeric, $5, $6, $7::jsonb) as result
    `,
    [
      ids.auctionId,
      ids.lotId,
      bidderUser.userId,
      input.amount,
      input.idempotencyKey,
      context.requestId,
      JSON.stringify({
        bidMode: input.bidMode,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }),
    ],
  );

  return {
    ...result.rows[0].result,
    bidMode: input.bidMode,
  };
}

export function bidPlacementHttpStatus(result: JsonObject): number {
  if (result.status === 'accepted' || result.status === 'duplicate') {
    return 200;
  }

  if (result.status !== 'rejected') {
    return 500;
  }

  switch (result.reason) {
    case 'BIDDER_NOT_LOGGED_IN':
      return 401;
    case 'BIDDER_ACCOUNT_NOT_ACTIVE':
    case 'BIDDER_BLOCKED':
    case 'REGISTRATION_PENDING':
    case 'REGISTRATION_REJECTED':
    case 'TERMS_NOT_ACCEPTED':
    case 'DEPOSIT_REQUIRED':
    case 'DEPOSIT_NOT_VERIFIED':
    case 'PROOF_PENDING_REVIEW':
    case 'PROOF_REJECTED':
      return 403;
    case 'BIDDER_NOT_REGISTERED':
    case 'LOT_NOT_FOUND':
      return 404;
    case 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST':
      return 409;
    case 'LIMIT_REACHED':
    case 'LIMIT_ZERO':
    case 'LOT_CLOSED':
    case 'LOT_NOT_OPEN':
    case 'LOT_WITHDRAWN':
    case 'AUCTION_NOT_OPEN':
    case 'CURRENT_LEADER_EXISTS':
    case 'BID_TOO_LOW':
      return 422;
    case 'INVALID_AMOUNT':
    case 'INVALID_CURRENCY_PRECISION':
    case 'INVALID_BID_MODE':
    case 'MISSING_IDEMPOTENCY_KEY':
    case 'INVALID_IDEMPOTENCY_KEY':
      return 400;
    default:
      return 400;
  }
}

export function bidPlacementErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse | JsonObject; statusCode: number } {
  if (error instanceof BidPlacementInputError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: {
      message: 'We could not safely place your bid. Please refresh and try again.',
      reason: 'SYSTEM_ERROR',
      request_id: requestId,
      status: 'rejected',
    },
    statusCode: 500,
  };
}
