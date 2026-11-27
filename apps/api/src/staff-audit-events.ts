import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
  type JsonValue,
} from '../../../packages/shared/src/index.ts';
import type { StaffTenantContext } from './staff-tenant-context.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface StaffAuditEventRow {
  action: string;
  actor_user_id: string | null;
  actor_type: string;
  after_state: JsonValue | null;
  auction_id: string | null;
  auction_registration_id: string | null;
  before_state: JsonValue | null;
  bidder_profile_id: string | null;
  created_at: Date;
  id: string;
  lot_id: string | null;
  metadata: JsonValue | null;
  request_id: string | null;
  tenant_id: string;
}

export interface StaffAuditEvent {
  action: string;
  actorUserId: string | null;
  id: string;
  actorLabel: string | null;
  actorType: string;
  afterState: JsonValue | null;
  auctionId: string | null;
  auctionRegistrationId: string | null;
  beforeState: JsonValue | null;
  bidderProfileId: string | null;
  createdAt: string;
  lotId: string | null;
  metadata: JsonValue | null;
  reason: string | null;
  requestId: string | null;
  tenantId: string;
}

export interface StaffAuditEventFilters {
  action: string | null;
  auctionId: string | null;
  bidderProfileId: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  dateToExclusive: boolean;
  limit: number;
  lotId: string | null;
  offset: number;
}

export interface StaffAuditEventList {
  auditEvents: StaffAuditEvent[];
  pagination: {
    limit: number;
    nextOffset: number | null;
    offset: number;
  };
}

export class StaffAuditEventInputError extends Error {
  readonly code = 'invalid_staff_audit_filter';
  readonly statusCode = 400;

  constructor() {
    super('invalid_staff_audit_filter');
    this.name = 'StaffAuditEventInputError';
  }
}

export class StaffAuditEventForbiddenError extends Error {
  readonly code = 'staff_audit_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_audit_forbidden');
    this.name = 'StaffAuditEventForbiddenError';
  }
}

const allowedAuditRoles = new Set([
  'account_owner',
  'auction_manager',
  'finance_staff',
  'support_operator',
]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const actionPattern = /^[a-z][a-z0-9_.:-]{0,119}$/;
const dateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/;
const lifecycleActions = new Set([
  'auction.updated',
  'auction.published',
  'auction.opened',
  'auction.closing',
  'auction.closed',
  'lot.updated',
  'lot.published',
  'lot.opened',
  'lot.sold',
  'lot.passed',
  'lot.withdrawn',
]);
const registrationActions = new Set([
  'bidder.registered',
  'bidder.terms_accepted',
  'bidder.approved',
  'bidder.rejected',
  'bidder.blocked',
  'bidder.unblocked',
  'limit.changed',
  'proof.uploaded',
  'proof.reviewed',
  'deposit.verified',
]);
const bidAmountActions = new Set(['bid.accepted', 'bid.rejected', 'lot.sold', 'lot.passed']);
const lifecycleStatuses = new Set([
  'draft',
  'published',
  'open',
  'closing',
  'closed',
  'sold',
  'passed',
  'withdrawn',
  'archived',
]);
const registrationStatuses = new Set([
  'pending',
  'approved',
  'rejected',
  'blocked',
  'unblocked',
  'uploaded',
  'verified',
  'ready',
  'not_ready',
  'accepted',
]);

export function parseStaffAuditEventFilters(query: URLSearchParams): StaffAuditEventFilters {
  const auctionId = query.get('auctionId') || query.get('auction_id');
  const lotId = query.get('lotId') || query.get('lot_id');
  const bidderProfileId = query.get('bidderProfileId') || query.get('bidder_profile_id');
  const action = query.get('action');
  const dateFromRaw = query.get('dateFrom') || query.get('date_from');
  const dateToRaw = query.get('dateTo') || query.get('date_to');
  const limitRaw = query.get('limit');
  const offsetRaw = query.get('offset');

  if (
    (auctionId && !uuidPattern.test(auctionId)) ||
    (lotId && !uuidPattern.test(lotId)) ||
    (bidderProfileId && !uuidPattern.test(bidderProfileId)) ||
    (action && !actionPattern.test(action))
  ) {
    throw new StaffAuditEventInputError();
  }

  const dateFrom = normalizeDateFilter(dateFromRaw, 'from');
  const dateTo = normalizeDateFilter(dateToRaw, 'to');
  const limit = parseBoundedInteger(limitRaw, 50, 1, 200);
  const offset = parseBoundedInteger(offsetRaw, 0, 0, 10000);

  if (dateFrom && dateTo && new Date(dateFrom.value).getTime() > new Date(dateTo.value).getTime()) {
    throw new StaffAuditEventInputError();
  }

  return {
    action,
    auctionId,
    bidderProfileId,
    dateFrom: dateFrom?.value ?? null,
    dateTo: dateTo?.value ?? null,
    dateToExclusive: dateTo?.exclusive ?? false,
    limit,
    lotId,
    offset,
  };
}

export async function listStaffAuditEvents(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  filters: StaffAuditEventFilters,
): Promise<StaffAuditEventList> {
  authorizeStaffAuditRole(tenantContext);
  if (tenantContext.role === 'support_operator' && filters.bidderProfileId) {
    throw new StaffAuditEventForbiddenError();
  }

  const filtersMatchTenant = await tenantFiltersExist(client, tenantContext, filters);

  if (!filtersMatchTenant) {
    return {
      auditEvents: [],
      pagination: {
        limit: filters.limit,
        nextOffset: null,
        offset: filters.offset,
      },
    };
  }

  const result = await client.query<StaffAuditEventRow>(
    `
    select
      id::text,
      tenant_id::text,
      auction_id::text,
      lot_id::text,
      bidder_profile_id::text,
      auction_registration_id::text,
      actor_type,
      actor_user_id::text,
      action,
      before_state,
      after_state,
      metadata,
      request_id,
      created_at
    from audit_events
    where tenant_id = $1
      and ($2::uuid is null or auction_id = $2)
      and ($3::uuid is null or lot_id = $3)
      and ($4::uuid is null or (action = any($11::text[]) and bidder_profile_id = $4))
      and ($5::text is null or action = $5)
      and ($6::timestamptz is null or created_at >= $6)
      and (
        $7::timestamptz is null
        or (
          case
            when $8::boolean then created_at < $7
            else created_at <= $7
          end
        )
      )
    order by created_at desc, id desc
    limit $9
    offset $10
    `,
    [
      tenantContext.tenantId,
      filters.auctionId,
      filters.lotId,
      filters.bidderProfileId,
      filters.action,
      filters.dateFrom,
      filters.dateTo,
      filters.dateToExclusive,
      filters.limit + 1,
      filters.offset,
      [...registrationActions],
    ],
  );
  const rows = result.rows.slice(0, filters.limit);

  return {
    auditEvents: rows.map((row) => rowToStaffAuditEvent(row, tenantContext.role)),
    pagination: {
      limit: filters.limit,
      nextOffset: result.rows.length > filters.limit ? filters.offset + filters.limit : null,
      offset: filters.offset,
    },
  };
}

export function staffAuditEventErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffAuditEventForbiddenError ||
    error instanceof StaffAuditEventInputError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_audit_error', requestId),
    statusCode: 500,
  };
}

export function staffAuditEventJson(event: StaffAuditEvent): JsonObject {
  return {
    id: event.id,
    actorUserId: event.actorUserId,
    tenantId: event.tenantId,
    auctionId: event.auctionId,
    lotId: event.lotId,
    bidderProfileId: event.bidderProfileId,
    auctionRegistrationId: event.auctionRegistrationId,
    actorType: event.actorType,
    actorLabel: event.actorLabel,
    action: event.action,
    beforeState: event.beforeState,
    afterState: event.afterState,
    reason: event.reason,
    metadata: event.metadata,
    requestId: event.requestId,
    createdAt: event.createdAt,
  };
}

function authorizeStaffAuditRole(tenantContext: StaffTenantContext): void {
  if (!allowedAuditRoles.has(tenantContext.role)) {
    throw new StaffAuditEventForbiddenError();
  }
}

async function tenantFiltersExist(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  filters: StaffAuditEventFilters,
): Promise<boolean> {
  const [auctionExists, lotExists, bidderProfileExists] = await Promise.all([
    tenantFilterExists(client, 'auctions', tenantContext, filters.auctionId),
    tenantFilterExists(client, 'lots', tenantContext, filters.lotId),
    tenantFilterExists(client, 'bidder_profiles', tenantContext, filters.bidderProfileId),
  ]);

  return auctionExists && lotExists && bidderProfileExists;
}

async function tenantFilterExists(
  client: QueryClient,
  tableName: 'auctions' | 'lots' | 'bidder_profiles',
  tenantContext: StaffTenantContext,
  id: string | null,
): Promise<boolean> {
  if (!id) {
    return true;
  }

  const result = await client.query(
    `
    select 1
    from ${tableName}
    where tenant_id = $1
      and id = $2
    limit 1
    `,
    [tenantContext.tenantId, id],
  );

  return result.rowCount === 1;
}

function rowToStaffAuditEvent(
  row: StaffAuditEventRow,
  role: StaffTenantContext['role'],
): StaffAuditEvent {
  const isRegistration = registrationActions.has(row.action);
  const mayReadBidder = isRegistration && role !== 'support_operator';
  const mayReadAmount = bidAmountActions.has(row.action) && role !== 'finance_staff';
  const amount = mayReadAmount ? safeAmount(row.metadata) : null;
  const exposeState = lifecycleActions.has(row.action) || isRegistration;
  return {
    id: row.id,
    action: row.action,
    actorUserId: row.actor_user_id,
    actorLabel: null,
    actorType: row.actor_type,
    afterState: exposeState ? safeState(row.after_state, lifecycleActions.has(row.action)) : null,
    auctionId: row.auction_id,
    auctionRegistrationId: isRegistration ? row.auction_registration_id : null,
    beforeState: exposeState ? safeState(row.before_state, lifecycleActions.has(row.action)) : null,
    bidderProfileId: mayReadBidder ? row.bidder_profile_id : null,
    createdAt: row.created_at.toISOString(),
    lotId: row.lot_id,
    metadata: amount === null ? null : { amount },
    reason: null,
    requestId: row.request_id,
    tenantId: row.tenant_id,
  };
}

function safeState(value: JsonValue | null, allowVersion: boolean): JsonObject | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result: JsonObject = {};
  const allowedStatuses = allowVersion ? lifecycleStatuses : registrationStatuses;
  if (typeof value.status === 'string' && allowedStatuses.has(value.status))
    result.status = value.status;
  if (
    allowVersion &&
    typeof value.version === 'number' &&
    Number.isSafeInteger(value.version) &&
    value.version >= 0
  ) {
    result.version = value.version;
  }
  return Object.keys(result).length ? result : null;
}

function safeAmount(value: JsonValue | null): number | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return typeof value.amount === 'number' && Number.isFinite(value.amount) && value.amount >= 0
    ? value.amount
    : null;
}

function normalizeDateFilter(
  value: string | null,
  boundary: 'from' | 'to',
): { exclusive: boolean; value: string } | null {
  if (!value) {
    return null;
  }

  if (dateOnlyPattern.test(value)) {
    if (boundary === 'from') {
      return { exclusive: false, value: `${value}T00:00:00.000Z` };
    }

    const nextDay = new Date(`${value}T00:00:00.000Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);

    return { exclusive: true, value: nextDay.toISOString() };
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw new StaffAuditEventInputError();
  }

  return { exclusive: false, value: parsed.toISOString() };
}

function parseBoundedInteger(
  value: string | null,
  defaultValue: number,
  min: number,
  max: number,
): number {
  if (value === null) {
    return defaultValue;
  }

  if (!/^\d+$/.test(value)) {
    throw new StaffAuditEventInputError();
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new StaffAuditEventInputError();
  }

  return parsed;
}
