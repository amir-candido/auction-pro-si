import { z } from 'zod';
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

interface RegistrationLimitRow {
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
  max_winning_lot_limit: number | null;
  proof_status: string;
  readiness_blockers: string[];
  readiness_status: string;
  registration_status: string;
  reviewed_at: Date | null;
  reviewed_by_user_id: string | null;
  sold_lot_count: number;
  tenant_id: string;
  total_winning_lot_count: number;
  user_id: string;
}

export interface StaffRegistrationLimitInput {
  isLimitUnlimited: boolean;
  maxWinningLotLimit: number | null;
  reason: string | null;
}

export interface StaffRegistrationLimitResult {
  registration: StaffRegistrationLimitRegistration;
}

export interface StaffRegistrationLimitRegistration {
  acceptedTermsAt: string | null;
  auctionId: string;
  auctionRegistrationId: string;
  bidderEmail: string;
  bidderFirstName: string;
  bidderLastName: string;
  bidderProfileId: string;
  currentLeadingLotCount: number;
  depositStatus: string;
  isLimitUnlimited: boolean;
  maxWinningLotLimit: number | null;
  proofStatus: string;
  readinessBlockers: string[];
  readinessStatus: string;
  registrationStatus: string;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  soldLotCount: number;
  tenantId: string;
  totalWinningLotCount: number;
  userId: string;
}

export class StaffRegistrationLimitInputError extends Error {
  readonly code = 'invalid_registration_limit_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_registration_limit_input');
    this.name = 'StaffRegistrationLimitInputError';
  }
}

export class StaffRegistrationLimitForbiddenError extends Error {
  readonly code = 'staff_registration_limit_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_registration_limit_forbidden');
    this.name = 'StaffRegistrationLimitForbiddenError';
  }
}

export class StaffRegistrationLimitNotFoundError extends Error {
  readonly code = 'auction_registration_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_registration_not_found');
    this.name = 'StaffRegistrationLimitNotFoundError';
  }
}

const allowedLimitRoles = new Set(['account_owner', 'auction_manager', 'finance_staff']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const limitSchema = z
  .union([
    z
      .object({
        is_limit_unlimited: z.literal(true),
        max_winning_lot_limit: z.null().optional(),
        reason: z.string().trim().min(1).max(1000).optional(),
      })
      .strict(),
    z
      .object({
        is_limit_unlimited: z.literal(false).optional(),
        max_winning_lot_limit: z.number().int().min(0).max(100000),
        reason: z.string().trim().min(1).max(1000).optional(),
      })
      .strict(),
  ])
  .refine(
    (value) =>
      value.is_limit_unlimited === true ||
      Object.prototype.hasOwnProperty.call(value, 'max_winning_lot_limit'),
  );

export function parseStaffRegistrationLimitInput(value: unknown): StaffRegistrationLimitInput {
  const parsed = limitSchema.safeParse(value);

  if (!parsed.success) {
    throw new StaffRegistrationLimitInputError();
  }

  if (parsed.data.is_limit_unlimited === true) {
    return {
      isLimitUnlimited: true,
      maxWinningLotLimit: null,
      reason: parsed.data.reason || null,
    };
  }

  return {
    isLimitUnlimited: false,
    maxWinningLotLimit: parsed.data.max_winning_lot_limit,
    reason: parsed.data.reason || null,
  };
}

export function staffRegistrationLimitIdsFromPath(path: string): {
  auctionId: string | null;
  registrationId: string | null;
} {
  const match =
    /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/registrations\/([^/]+)\/winning-lot-limit$/.exec(
      path,
    );

  if (!match) {
    return { auctionId: null, registrationId: null };
  }

  return {
    auctionId: uuidPattern.test(match[1]) ? match[1] : null,
    registrationId: uuidPattern.test(match[2]) ? match[2] : null,
  };
}

export async function setStaffRegistrationLimit(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: { auctionId: string | null; registrationId: string | null },
  input: StaffRegistrationLimitInput,
): Promise<StaffRegistrationLimitResult> {
  ensureCanSetLimit(tenantContext);

  if (!ids.auctionId || !ids.registrationId) {
    throw new StaffRegistrationLimitNotFoundError();
  }

  const before = await getRegistrationLimitTarget(client, tenantContext, ids);
  const beforeState = registrationLimitState(before);

  await client.query(
    `
    update auction_registrations
    set
      max_winning_lot_limit = $1,
      is_limit_unlimited = $2,
      reviewed_by_user_id = $3::uuid,
      reviewed_at = now(),
      updated_at = now()
    where tenant_id = $4
      and auction_id = $5
      and id = $6
    `,
    [
      input.maxWinningLotLimit,
      input.isLimitUnlimited,
      tenantContext.userId,
      before.tenant_id,
      before.auction_id,
      before.id,
    ],
  );
  await client.query('select * from recalculate_registration_readiness($1)', [before.id]);

  const after = await getRegistrationLimitTarget(client, tenantContext, ids);

  await insertLimitChangedAuditEvent(
    client,
    tenantContext,
    before,
    input,
    beforeState,
    registrationLimitState(after),
  );

  return {
    registration: rowToStaffRegistrationLimitRegistration(after),
  };
}

export function staffRegistrationLimitErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffRegistrationLimitInputError ||
    error instanceof StaffRegistrationLimitForbiddenError ||
    error instanceof StaffRegistrationLimitNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_registration_limit_error', requestId),
    statusCode: 500,
  };
}

export function staffRegistrationLimitResultJson(result: StaffRegistrationLimitResult): JsonObject {
  return {
    registration: staffRegistrationLimitRegistrationJson(result.registration),
  };
}

function ensureCanSetLimit(tenantContext: StaffTenantContext): void {
  if (!allowedLimitRoles.has(tenantContext.role)) {
    throw new StaffRegistrationLimitForbiddenError();
  }
}

async function getRegistrationLimitTarget(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: { auctionId: string | null; registrationId: string | null },
): Promise<RegistrationLimitRow> {
  const result = await client.query<RegistrationLimitRow>(
    `
    select
      ar.id::text,
      ar.tenant_id::text,
      ar.auction_id::text,
      ar.bidder_profile_id::text,
      ar.user_id::text,
      ar.registration_status,
      ar.accepted_terms_at,
      ar.proof_status,
      ar.deposit_status,
      ar.max_winning_lot_limit,
      ar.is_limit_unlimited,
      ar.current_leading_lot_count,
      ar.sold_lot_count,
      ar.total_winning_lot_count,
      ar.readiness_status,
      ar.readiness_blockers,
      ar.reviewed_by_user_id::text,
      ar.reviewed_at,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      bp.email::text as bidder_email
    from auction_registrations ar
    join bidder_profiles bp
      on bp.tenant_id = ar.tenant_id
      and bp.id = ar.bidder_profile_id
    where ar.tenant_id = $1
      and ar.auction_id = $2
      and ar.id = $3
    for update of ar
    `,
    [tenantContext.tenantId, ids.auctionId, ids.registrationId],
  );

  if (result.rowCount !== 1) {
    throw new StaffRegistrationLimitNotFoundError();
  }

  return result.rows[0];
}

async function insertLimitChangedAuditEvent(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  row: RegistrationLimitRow,
  input: StaffRegistrationLimitInput,
  beforeState: JsonObject,
  afterState: JsonObject,
): Promise<void> {
  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      bidder_profile_id,
      auction_registration_id,
      actor_type,
      actor_user_id,
      action,
      before_state,
      after_state,
      reason,
      request_id
    )
    values ($1, $2, $3, $4, 'staff_user', $5, 'registration.limit_changed', $6::jsonb, $7::jsonb, $8, $9)
    `,
    [
      row.tenant_id,
      row.auction_id,
      row.bidder_profile_id,
      row.id,
      tenantContext.userId,
      JSON.stringify(beforeState),
      JSON.stringify(afterState),
      input.reason,
      tenantContext.requestId,
    ],
  );
}

function registrationLimitState(row: RegistrationLimitRow): JsonObject {
  return {
    auction_id: row.auction_id,
    auction_registration_id: row.id,
    bidder_profile_id: row.bidder_profile_id,
    max_winning_lot_limit: row.max_winning_lot_limit,
    is_limit_unlimited: row.is_limit_unlimited,
    total_winning_lot_count: row.total_winning_lot_count,
    readiness_status: row.readiness_status,
    readiness_blockers: row.readiness_blockers,
  };
}

function staffRegistrationLimitRegistrationJson(
  registration: StaffRegistrationLimitRegistration,
): JsonObject {
  return {
    auctionRegistrationId: registration.auctionRegistrationId,
    tenantId: registration.tenantId,
    auctionId: registration.auctionId,
    bidderProfileId: registration.bidderProfileId,
    userId: registration.userId,
    bidderFirstName: registration.bidderFirstName,
    bidderLastName: registration.bidderLastName,
    bidderEmail: registration.bidderEmail,
    registrationStatus: registration.registrationStatus,
    acceptedTermsAt: registration.acceptedTermsAt,
    proofStatus: registration.proofStatus,
    depositStatus: registration.depositStatus,
    maxWinningLotLimit: registration.maxWinningLotLimit,
    isLimitUnlimited: registration.isLimitUnlimited,
    currentLeadingLotCount: registration.currentLeadingLotCount,
    soldLotCount: registration.soldLotCount,
    totalWinningLotCount: registration.totalWinningLotCount,
    readinessStatus: registration.readinessStatus,
    readinessBlockers: registration.readinessBlockers,
    reviewedByUserId: registration.reviewedByUserId,
    reviewedAt: registration.reviewedAt,
  };
}

function rowToStaffRegistrationLimitRegistration(
  row: RegistrationLimitRow,
): StaffRegistrationLimitRegistration {
  return {
    acceptedTermsAt: row.accepted_terms_at ? row.accepted_terms_at.toISOString() : null,
    auctionId: row.auction_id,
    auctionRegistrationId: row.id,
    bidderEmail: row.bidder_email,
    bidderFirstName: row.bidder_first_name,
    bidderLastName: row.bidder_last_name,
    bidderProfileId: row.bidder_profile_id,
    currentLeadingLotCount: row.current_leading_lot_count,
    depositStatus: row.deposit_status,
    isLimitUnlimited: row.is_limit_unlimited,
    maxWinningLotLimit: row.max_winning_lot_limit,
    proofStatus: row.proof_status,
    readinessBlockers: row.readiness_blockers,
    readinessStatus: row.readiness_status,
    registrationStatus: row.registration_status,
    reviewedAt: row.reviewed_at ? row.reviewed_at.toISOString() : null,
    reviewedByUserId: row.reviewed_by_user_id,
    soldLotCount: row.sold_lot_count,
    tenantId: row.tenant_id,
    totalWinningLotCount: row.total_winning_lot_count,
    userId: row.user_id,
  };
}
