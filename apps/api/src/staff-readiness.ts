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

interface StaffReadinessRow {
  accepted_terms_at: Date | null;
  auction_id: string;
  bidder_email: string;
  bidder_first_name: string;
  bidder_last_name: string;
  bidder_profile_id: string;
  current_leading_lot_count: number;
  deposit_status: string;
  id: string;
  is_limit_unlimited: boolean;
  latest_deposit_decision: string | null;
  latest_deposit_reviewed_at: Date | null;
  latest_proof_file_size_bytes: string | null;
  latest_proof_mime_type: string | null;
  latest_proof_original_filename: string | null;
  latest_proof_status: string | null;
  latest_proof_upload_id: string | null;
  latest_proof_uploaded_at: Date | null;
  manual_block_reason: string | null;
  manual_blocked: boolean;
  max_winning_lot_limit: number | null;
  proof_status: string;
  readiness_blockers: string[];
  readiness_status: string;
  registration_status: string;
  reviewed_at: Date | null;
  reviewed_by_user_id: string | null;
  sold_lot_count: number;
  staff_notes: string | null;
  tenant_id: string;
  total_winning_lot_count: number;
  user_id: string;
  verified_deposit_amount: string | null;
  verified_deposit_currency: string | null;
}

export interface StaffReadinessRegistration {
  auctionId: string;
  auctionRegistrationId: string;
  bidder: {
    bidderProfileId: string;
    email: string;
    firstName: string;
    lastName: string;
    userId: string;
  };
  blockers: string[];
  counts: {
    currentLeadingLotCount: number;
    soldLotCount: number;
    totalWinningLotCount: number;
  };
  deposit: {
    latestDecision: string | null;
    latestReviewedAt: string | null;
    status: string;
    verifiedAmount: string | null;
    verifiedCurrency: string | null;
  };
  limit: {
    isLimitReached: boolean;
    isUnlimited: boolean;
    maxWinningLotLimit: number | null;
  };
  manualBlock: {
    blocked: boolean;
    reason: string | null;
  };
  proof: {
    latestUpload: {
      fileSizeBytes: number | null;
      mimeType: string | null;
      originalFilename: string | null;
      proofUploadId: string | null;
      status: string | null;
      uploadedAt: string | null;
    };
    status: string;
  };
  readinessStatus: string;
  registrationStatus: string;
  review: {
    reviewedAt: string | null;
    reviewedByUserId: string | null;
    staffNotes: string | null;
  };
  tenantId: string;
  terms: {
    accepted: boolean;
    acceptedAt: string | null;
  };
}

export interface StaffReadinessFilters {
  blockers: string[];
  readinessStatus: string | null;
}

export class StaffReadinessInputError extends Error {
  readonly code = 'invalid_staff_readiness_filter';
  readonly statusCode = 400;

  constructor() {
    super('invalid_staff_readiness_filter');
    this.name = 'StaffReadinessInputError';
  }
}

export class StaffReadinessNotFoundError extends Error {
  readonly code = 'auction_registration_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_registration_not_found');
    this.name = 'StaffReadinessNotFoundError';
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowedReadinessStatuses = new Set([
  'ready',
  'awaiting_deposit',
  'awaiting_review',
  'blocked',
  'rejected',
  'limit_reached',
  'account_issue',
]);
const safeFilterPattern = /^[a-z0-9_]{1,80}$/;

export function staffReadinessAuctionIdFromPath(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/registrations\/readiness$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function staffReadinessIdsFromPath(path: string): {
  auctionId: string | null;
  registrationId: string | null;
} {
  const match =
    /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/registrations\/([^/]+)\/readiness$/.exec(path);

  if (!match) {
    return { auctionId: null, registrationId: null };
  }

  return {
    auctionId: uuidPattern.test(match[1]) ? match[1] : null,
    registrationId: uuidPattern.test(match[2]) ? match[2] : null,
  };
}

export function parseStaffReadinessFilters(query: URLSearchParams): StaffReadinessFilters {
  const readinessStatus = query.get('readinessStatus') || query.get('readiness_status');
  const blockers = [
    ...query.getAll('blocker'),
    ...query.getAll('readinessBlocker'),
    ...query.getAll('readiness_blocker'),
  ].flatMap((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

  if (
    (readinessStatus && !allowedReadinessStatuses.has(readinessStatus)) ||
    blockers.some((blocker) => !safeFilterPattern.test(blocker))
  ) {
    throw new StaffReadinessInputError();
  }

  return {
    blockers,
    readinessStatus,
  };
}

export async function listStaffReadinessRegistrations(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string | null,
  filters: StaffReadinessFilters,
): Promise<StaffReadinessRegistration[]> {
  if (!auctionId) {
    throw new StaffReadinessNotFoundError();
  }

  const result = await client.query<StaffReadinessRow>(
    `
    select
      ${staffReadinessSelectColumns()}
    from auction_registrations ar
    ${staffReadinessJoins()}
    where ar.tenant_id = $1
      and ar.auction_id = $2
      and ($3::text is null or ar.readiness_status = $3)
      and (cardinality($4::text[]) = 0 or ar.readiness_blockers @> $4::text[])
    order by ar.created_at desc, ar.id
    limit 200
    `,
    [tenantContext.tenantId, auctionId, filters.readinessStatus, filters.blockers],
  );

  return result.rows.map(rowToStaffReadinessRegistration);
}

export async function getStaffReadinessRegistration(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: { auctionId: string | null; registrationId: string | null },
): Promise<StaffReadinessRegistration> {
  if (!ids.auctionId || !ids.registrationId) {
    throw new StaffReadinessNotFoundError();
  }

  const result = await client.query<StaffReadinessRow>(
    `
    select
      ${staffReadinessSelectColumns()}
    from auction_registrations ar
    ${staffReadinessJoins()}
    where ar.tenant_id = $1
      and ar.auction_id = $2
      and ar.id = $3
    `,
    [tenantContext.tenantId, ids.auctionId, ids.registrationId],
  );

  if (result.rowCount !== 1) {
    throw new StaffReadinessNotFoundError();
  }

  return rowToStaffReadinessRegistration(result.rows[0]);
}

export function staffReadinessErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffReadinessInputError || error instanceof StaffReadinessNotFoundError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_readiness_error', requestId),
    statusCode: 500,
  };
}

export function staffReadinessRegistrationJson(
  registration: StaffReadinessRegistration,
): JsonObject {
  return {
    auctionRegistrationId: registration.auctionRegistrationId,
    tenantId: registration.tenantId,
    auctionId: registration.auctionId,
    bidder: registration.bidder,
    registrationStatus: registration.registrationStatus,
    readinessStatus: registration.readinessStatus,
    blockers: registration.blockers,
    terms: registration.terms,
    proof: registration.proof,
    deposit: registration.deposit,
    limit: registration.limit,
    counts: registration.counts,
    manualBlock: registration.manualBlock,
    review: registration.review,
  };
}

function staffReadinessSelectColumns(): string {
  return `
      ar.id::text,
      ar.tenant_id::text,
      ar.auction_id::text,
      ar.bidder_profile_id::text,
      ar.user_id::text,
      ar.registration_status,
      ar.accepted_terms_at,
      ar.proof_status,
      ar.deposit_status,
      ar.verified_deposit_amount::text,
      ar.verified_deposit_currency,
      ar.max_winning_lot_limit,
      ar.is_limit_unlimited,
      ar.current_leading_lot_count,
      ar.sold_lot_count,
      ar.total_winning_lot_count,
      ar.manual_blocked,
      ar.manual_block_reason,
      ar.readiness_status,
      ar.readiness_blockers,
      ar.staff_notes,
      ar.reviewed_by_user_id::text,
      ar.reviewed_at,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      bp.email::text as bidder_email,
      pu.id::text as latest_proof_upload_id,
      pu.status as latest_proof_status,
      pu.original_filename as latest_proof_original_filename,
      pu.mime_type as latest_proof_mime_type,
      pu.file_size_bytes::text as latest_proof_file_size_bytes,
      pu.uploaded_at as latest_proof_uploaded_at,
      dr.decision as latest_deposit_decision,
      dr.reviewed_at as latest_deposit_reviewed_at`;
}

function staffReadinessJoins(): string {
  return `
    join bidder_profiles bp
      on bp.tenant_id = ar.tenant_id
      and bp.id = ar.bidder_profile_id
    left join lateral (
      select
        id,
        status,
        original_filename,
        mime_type,
        file_size_bytes,
        uploaded_at
      from proof_uploads
      where tenant_id = ar.tenant_id
        and auction_id = ar.auction_id
        and auction_registration_id = ar.id
      order by uploaded_at desc, id desc
      limit 1
    ) pu on true
    left join lateral (
      select
        decision,
        reviewed_at
      from deposit_reviews
      where tenant_id = ar.tenant_id
        and auction_id = ar.auction_id
        and auction_registration_id = ar.id
      order by reviewed_at desc, id desc
      limit 1
    ) dr on true`;
}

function rowToStaffReadinessRegistration(row: StaffReadinessRow): StaffReadinessRegistration {
  return {
    auctionId: row.auction_id,
    auctionRegistrationId: row.id,
    bidder: {
      bidderProfileId: row.bidder_profile_id,
      email: row.bidder_email,
      firstName: row.bidder_first_name,
      lastName: row.bidder_last_name,
      userId: row.user_id,
    },
    blockers: row.readiness_blockers,
    counts: {
      currentLeadingLotCount: row.current_leading_lot_count,
      soldLotCount: row.sold_lot_count,
      totalWinningLotCount: row.total_winning_lot_count,
    },
    deposit: {
      latestDecision: row.latest_deposit_decision,
      latestReviewedAt: row.latest_deposit_reviewed_at
        ? row.latest_deposit_reviewed_at.toISOString()
        : null,
      status: row.deposit_status,
      verifiedAmount: row.verified_deposit_amount,
      verifiedCurrency: row.verified_deposit_currency,
    },
    limit: {
      isLimitReached: staffReadinessLimitReached(row),
      isUnlimited: row.is_limit_unlimited,
      maxWinningLotLimit: row.max_winning_lot_limit,
    },
    manualBlock: {
      blocked: row.manual_blocked,
      reason: row.manual_block_reason,
    },
    proof: {
      latestUpload: {
        fileSizeBytes:
          row.latest_proof_file_size_bytes === null
            ? null
            : Number(row.latest_proof_file_size_bytes),
        mimeType: row.latest_proof_mime_type,
        originalFilename: row.latest_proof_original_filename,
        proofUploadId: row.latest_proof_upload_id,
        status: row.latest_proof_status,
        uploadedAt: row.latest_proof_uploaded_at
          ? row.latest_proof_uploaded_at.toISOString()
          : null,
      },
      status: row.proof_status,
    },
    readinessStatus: row.readiness_status,
    registrationStatus: row.registration_status,
    review: {
      reviewedAt: row.reviewed_at ? row.reviewed_at.toISOString() : null,
      reviewedByUserId: row.reviewed_by_user_id,
      staffNotes: row.staff_notes,
    },
    tenantId: row.tenant_id,
    terms: {
      accepted: row.accepted_terms_at !== null,
      acceptedAt: row.accepted_terms_at ? row.accepted_terms_at.toISOString() : null,
    },
  };
}

function staffReadinessLimitReached(row: StaffReadinessRow): boolean {
  return (
    !row.is_limit_unlimited &&
    row.max_winning_lot_limit !== null &&
    row.max_winning_lot_limit > 0 &&
    row.total_winning_lot_count >= row.max_winning_lot_limit
  );
}
