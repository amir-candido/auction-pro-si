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

type StaffRegistrationDecisionAction = 'approve' | 'reject' | 'block' | 'unblock';

interface RegistrationDecisionTargetRow {
  accepted_terms_at: Date | null;
  auction_id: string;
  bidder_email: string;
  bidder_first_name: string;
  bidder_last_name: string;
  bidder_profile_id: string;
  deposit_status: string;
  id: string;
  is_limit_unlimited: boolean;
  manual_block_reason: string | null;
  manual_blocked: boolean;
  max_winning_lot_limit: number | null;
  proof_status: string;
  readiness_blockers: string[];
  readiness_status: string;
  registration_status: string;
  reviewed_at: Date | null;
  reviewed_by_user_id: string | null;
  tenant_id: string;
  total_winning_lot_count: number;
  user_id: string;
}

interface RegistrationDecisionRow extends RegistrationDecisionTargetRow {
  current_leading_lot_count: number;
  sold_lot_count: number;
}

export interface StaffRegistrationDecisionInput {
  action: StaffRegistrationDecisionAction;
  reason: string | null;
}

export interface StaffRegistrationDecisionResult {
  action: StaffRegistrationDecisionAction;
  registration: StaffRegistrationDecisionRegistration;
}

export interface StaffRegistrationDecisionRegistration {
  acceptedTermsAt: string | null;
  auctionId: string;
  bidderEmail: string;
  bidderFirstName: string;
  bidderLastName: string;
  bidderProfileId: string;
  currentLeadingLotCount: number;
  depositStatus: string;
  isLimitUnlimited: boolean;
  manualBlockReason: string | null;
  manualBlocked: boolean;
  maxWinningLotLimit: number | null;
  proofStatus: string;
  readinessBlockers: string[];
  readinessStatus: string;
  registrationStatus: string;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  auctionRegistrationId: string;
  soldLotCount: number;
  tenantId: string;
  totalWinningLotCount: number;
  userId: string;
}

export class StaffRegistrationDecisionInputError extends Error {
  readonly code = 'invalid_registration_decision_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_registration_decision_input');
    this.name = 'StaffRegistrationDecisionInputError';
  }
}

export class StaffRegistrationDecisionForbiddenError extends Error {
  readonly code = 'staff_registration_decision_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_registration_decision_forbidden');
    this.name = 'StaffRegistrationDecisionForbiddenError';
  }
}

export class StaffRegistrationDecisionNotFoundError extends Error {
  readonly code = 'auction_registration_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_registration_not_found');
    this.name = 'StaffRegistrationDecisionNotFoundError';
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowedDecisionRoles = new Set(['account_owner', 'auction_manager', 'finance_staff']);

const decisionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('approve'),
      reason: z.string().trim().min(1).max(1000).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('reject'),
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
  z
    .object({
      action: z.literal('block'),
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
  z
    .object({
      action: z.literal('unblock'),
      reason: z.string().trim().min(1).max(1000).optional(),
    })
    .strict(),
]);

export function parseStaffRegistrationDecisionInput(
  value: unknown,
): StaffRegistrationDecisionInput {
  const parsed = decisionSchema.safeParse(value);

  if (!parsed.success) {
    throw new StaffRegistrationDecisionInputError();
  }

  return {
    action: parsed.data.action,
    reason: 'reason' in parsed.data ? parsed.data.reason || null : null,
  };
}

export function staffRegistrationDecisionIdsFromPath(path: string): {
  auctionId: string | null;
  registrationId: string | null;
} {
  const match =
    /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/registrations\/([^/]+)\/decision$/.exec(path);

  if (!match) {
    return { auctionId: null, registrationId: null };
  }

  return {
    auctionId: uuidPattern.test(match[1]) ? match[1] : null,
    registrationId: uuidPattern.test(match[2]) ? match[2] : null,
  };
}

export async function applyStaffRegistrationDecision(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: { auctionId: string | null; registrationId: string | null },
  input: StaffRegistrationDecisionInput,
): Promise<StaffRegistrationDecisionResult> {
  ensureCanDecideRegistration(tenantContext);

  if (!ids.auctionId || !ids.registrationId) {
    throw new StaffRegistrationDecisionNotFoundError();
  }

  const target = await getRegistrationDecisionTarget(client, tenantContext, ids);
  const beforeState = registrationState(target);

  await updateRegistrationDecision(client, tenantContext, target, input);
  await client.query('select * from recalculate_registration_readiness($1)', [target.id]);
  const registration = await getRegistrationDecisionTarget(client, tenantContext, ids);

  await insertRegistrationDecisionAuditEvent(
    client,
    tenantContext,
    target,
    input,
    beforeState,
    registrationState(registration),
  );

  return {
    action: input.action,
    registration: rowToStaffRegistrationDecisionRegistration(registration),
  };
}

export function staffRegistrationDecisionErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffRegistrationDecisionInputError ||
    error instanceof StaffRegistrationDecisionForbiddenError ||
    error instanceof StaffRegistrationDecisionNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_registration_decision_error', requestId),
    statusCode: 500,
  };
}

export function staffRegistrationDecisionResultJson(
  result: StaffRegistrationDecisionResult,
): JsonObject {
  return {
    action: result.action,
    registration: staffRegistrationDecisionRegistrationJson(result.registration),
  };
}

function ensureCanDecideRegistration(tenantContext: StaffTenantContext): void {
  if (!allowedDecisionRoles.has(tenantContext.role)) {
    throw new StaffRegistrationDecisionForbiddenError();
  }
}

async function getRegistrationDecisionTarget(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  ids: { auctionId: string | null; registrationId: string | null },
): Promise<RegistrationDecisionRow> {
  const result = await client.query<RegistrationDecisionRow>(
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
      ar.manual_blocked,
      ar.manual_block_reason,
      ar.readiness_status,
      ar.readiness_blockers,
      ar.reviewed_by_user_id::text,
      ar.reviewed_at,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      bp.email::text as bidder_email
    from auction_registrations ar
    join auctions a
      on a.tenant_id = ar.tenant_id
      and a.id = ar.auction_id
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
    throw new StaffRegistrationDecisionNotFoundError();
  }

  return result.rows[0];
}

async function updateRegistrationDecision(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  target: RegistrationDecisionTargetRow,
  input: StaffRegistrationDecisionInput,
): Promise<void> {
  const nextStatus = nextRegistrationStatus(target.registration_status, input.action);
  const manualBlocked =
    input.action === 'block' ? true : input.action === 'unblock' ? false : target.manual_blocked;
  const manualBlockReason =
    input.action === 'block'
      ? input.reason
      : input.action === 'unblock'
        ? null
        : target.manual_block_reason;

  await client.query(
    `
    update auction_registrations
    set
      registration_status = $1,
      manual_blocked = $2,
      manual_block_reason = $3,
      manual_blocked_at = case
        when $2 then coalesce(manual_blocked_at, now())
        else null
      end,
      manual_blocked_by_user_id = case
        when $2 then $4::uuid
        else null
      end,
      reviewed_by_user_id = $4::uuid,
      reviewed_at = now(),
      updated_at = now()
    where tenant_id = $5
      and auction_id = $6
      and id = $7
    `,
    [
      nextStatus,
      manualBlocked,
      manualBlockReason,
      tenantContext.userId,
      target.tenant_id,
      target.auction_id,
      target.id,
    ],
  );
}

function nextRegistrationStatus(
  currentStatus: string,
  action: StaffRegistrationDecisionAction,
): string {
  if (action === 'approve') {
    return 'approved';
  }

  if (action === 'reject') {
    return 'rejected';
  }

  if (action === 'block') {
    return 'blocked';
  }

  return currentStatus === 'blocked' ? 'awaiting_review' : currentStatus;
}

async function insertRegistrationDecisionAuditEvent(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  target: RegistrationDecisionTargetRow,
  input: StaffRegistrationDecisionInput,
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
    values ($1, $2, $3, $4, 'staff_user', $5, $6, $7::jsonb, $8::jsonb, $9, $10)
    `,
    [
      target.tenant_id,
      target.auction_id,
      target.bidder_profile_id,
      target.id,
      tenantContext.userId,
      `registration.${input.action}`,
      JSON.stringify(beforeState),
      JSON.stringify(afterState),
      input.reason,
      tenantContext.requestId,
    ],
  );
}

function registrationState(row: RegistrationDecisionTargetRow): JsonObject {
  return {
    auction_id: row.auction_id,
    auction_registration_id: row.id,
    bidder_profile_id: row.bidder_profile_id,
    registration_status: row.registration_status,
    readiness_status: row.readiness_status,
    readiness_blockers: row.readiness_blockers,
    manual_blocked: row.manual_blocked,
    max_winning_lot_limit: row.max_winning_lot_limit,
    is_limit_unlimited: row.is_limit_unlimited,
    total_winning_lot_count: row.total_winning_lot_count,
  };
}

function staffRegistrationDecisionRegistrationJson(
  registration: StaffRegistrationDecisionRegistration,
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
    manualBlocked: registration.manualBlocked,
    manualBlockReason: registration.manualBlockReason,
    readinessStatus: registration.readinessStatus,
    readinessBlockers: registration.readinessBlockers,
    reviewedByUserId: registration.reviewedByUserId,
    reviewedAt: registration.reviewedAt,
  };
}

function rowToStaffRegistrationDecisionRegistration(
  row: RegistrationDecisionRow,
): StaffRegistrationDecisionRegistration {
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
    manualBlockReason: row.manual_block_reason,
    manualBlocked: row.manual_blocked,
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
