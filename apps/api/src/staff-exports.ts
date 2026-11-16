import type { QueryResult, QueryResultRow } from 'pg';
import { errorResponse, type ErrorResponse } from '../../../packages/shared/src/index.ts';
import type { StaffTenantContext } from './staff-tenant-context.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

type StaffExportType = 'auction-results' | 'bidder-registrations' | 'lot-results';

export interface StaffExportRequest {
  auctionId: string | null;
  exportType: StaffExportType;
}

export interface StaffCsvExport {
  body: string;
  filename: string;
  rowCount: number;
  truncated: boolean;
}

interface CsvCellRow {
  [key: string]: string | number | boolean | Date | null;
}

export class StaffExportForbiddenError extends Error {
  readonly code = 'staff_export_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_export_forbidden');
    this.name = 'StaffExportForbiddenError';
  }
}

export class StaffExportInputError extends Error {
  readonly code = 'invalid_staff_export_filter';
  readonly statusCode = 400;

  constructor() {
    super('invalid_staff_export_filter');
    this.name = 'StaffExportInputError';
  }
}

export class StaffExportNotFoundError extends Error {
  readonly code = 'staff_export_not_found';
  readonly statusCode = 404;

  constructor() {
    super('staff_export_not_found');
    this.name = 'StaffExportNotFoundError';
  }
}

const allowedExportRoles = new Set(['account_owner', 'auction_manager']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const exportPathPattern = /^\/staff\/tenants\/[^/]+\/exports\/([^/]+)$/;
const exportTypes = new Set<StaffExportType>([
  'auction-results',
  'bidder-registrations',
  'lot-results',
]);
const exportRowLimit = 10_000;

const auctionResultsColumns = [
  'tenant_id',
  'auction_id',
  'auction_title',
  'lot_id',
  'lot_number',
  'lot_title',
  'lot_status',
  'outcome',
  'final_winner_bidder_profile_id',
  'final_winner_bidder_label',
  'final_winner_auction_registration_id',
  'final_sale_amount',
  'current_bid_amount',
  'bid_count',
  'effective_close_at',
  'finalized_at',
];

const bidderRegistrationColumns = [
  'tenant_id',
  'auction_id',
  'auction_title',
  'auction_registration_id',
  'bidder_profile_id',
  'bidder_label',
  'registration_status',
  'readiness_status',
  'manual_blocked',
  'manual_block_reason',
  'max_winning_lot_limit',
  'is_limit_unlimited',
  'current_leading_lot_count',
  'sold_lot_count',
  'total_winning_lot_count',
  'proof_status',
  'proof_upload_count',
  'latest_proof_status',
  'deposit_status',
  'verified_deposit_amount',
  'verified_deposit_currency',
  'latest_deposit_review_decision',
  'accepted_terms_at',
  'reviewed_at',
];

const lotResultsColumns = [
  'tenant_id',
  'auction_id',
  'auction_title',
  'lot_id',
  'lot_number',
  'lot_title',
  'lot_status',
  'outcome',
  'current_leading_auction_registration_id',
  'current_leading_bidder_label',
  'final_winner_auction_registration_id',
  'final_winner_bidder_label',
  'current_bid_amount',
  'final_sale_amount',
  'scheduled_close_at',
  'effective_close_at',
  'finalized_at',
  'withdrawn_reason',
  'passed_reason',
];

export function staffExportRequestFromPath(
  path: string,
  query: URLSearchParams,
): StaffExportRequest | null {
  const match = exportPathPattern.exec(path);

  if (!match || !exportTypes.has(match[1] as StaffExportType)) {
    return null;
  }

  const auctionId = query.get('auctionId') || query.get('auction_id');

  if (auctionId && !uuidPattern.test(auctionId)) {
    throw new StaffExportInputError();
  }

  return {
    auctionId,
    exportType: match[1] as StaffExportType,
  };
}

export async function createStaffCsvExport(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  request: StaffExportRequest | null,
): Promise<StaffCsvExport> {
  if (!request) {
    throw new StaffExportNotFoundError();
  }

  authorizeStaffExportRole(tenantContext);

  const auctionExists = await tenantAuctionFilterExists(client, tenantContext, request.auctionId);
  const exportRows = auctionExists
    ? await rowsForExport(client, tenantContext, request)
    : { columns: columnsForExportType(request.exportType), rows: [], truncated: false };
  const body = csvString(exportRows.columns, exportRows.rows);

  await insertExportGeneratedAuditEvent(
    client,
    tenantContext,
    request,
    exportRows.rows.length,
    exportRows.truncated,
    auctionExists ? request.auctionId : null,
  );

  return {
    body,
    filename: `${request.exportType}.csv`,
    rowCount: exportRows.rows.length,
    truncated: exportRows.truncated,
  };
}

export function staffExportErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffExportForbiddenError ||
    error instanceof StaffExportInputError ||
    error instanceof StaffExportNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_export_error', requestId),
    statusCode: 500,
  };
}

function authorizeStaffExportRole(tenantContext: StaffTenantContext): void {
  if (!allowedExportRoles.has(tenantContext.role)) {
    throw new StaffExportForbiddenError();
  }
}

async function tenantAuctionFilterExists(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string | null,
): Promise<boolean> {
  if (!auctionId) {
    return true;
  }

  const result = await client.query(
    `
    select 1
    from auctions
    where tenant_id = $1
      and id = $2
    limit 1
    `,
    [tenantContext.tenantId, auctionId],
  );

  return result.rowCount === 1;
}

async function rowsForExport(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  request: StaffExportRequest,
): Promise<{ columns: string[]; rows: CsvCellRow[]; truncated: boolean }> {
  let rows: CsvCellRow[];

  if (request.exportType === 'auction-results') {
    rows = await auctionResultsRows(client, tenantContext, request.auctionId);
  } else if (request.exportType === 'bidder-registrations') {
    rows = await bidderRegistrationRows(client, tenantContext, request.auctionId);
  } else {
    rows = await lotResultsRows(client, tenantContext, request.auctionId);
  }

  return {
    columns: columnsForExportType(request.exportType),
    rows: rows.slice(0, exportRowLimit),
    truncated: rows.length > exportRowLimit,
  };
}

async function auctionResultsRows(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string | null,
): Promise<CsvCellRow[]> {
  const result = await client.query<CsvCellRow>(
    `
    select
      l.tenant_id::text,
      a.id::text as auction_id,
      a.title as auction_title,
      l.id::text as lot_id,
      l.lot_number,
      l.title as lot_title,
      l.status as lot_status,
      case
        when l.status in ('sold', 'passed', 'withdrawn') then l.status
        else null
      end as outcome,
      l.final_winner_bidder_profile_id::text,
      winner.first_name || ' ' || winner.last_name || ' <' || winner.email::text || '>' as final_winner_bidder_label,
      l.final_winner_auction_registration_id::text,
      l.final_sale_amount::text,
      l.current_bid_amount::text,
      l.bid_count,
      l.effective_close_at,
      l.finalized_at
    from lots l
    join auctions a on a.tenant_id = l.tenant_id and a.id = l.auction_id
    left join bidder_profiles winner
      on winner.tenant_id = l.tenant_id
      and winner.id = l.final_winner_bidder_profile_id
    where l.tenant_id = $1
      and ($2::uuid is null or l.auction_id = $2)
    order by a.title, l.lot_number, l.id
    limit $3
    `,
    [tenantContext.tenantId, auctionId, exportRowLimit + 1],
  );

  return result.rows;
}

async function bidderRegistrationRows(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string | null,
): Promise<CsvCellRow[]> {
  const result = await client.query<CsvCellRow>(
    `
    select
      ar.tenant_id::text,
      a.id::text as auction_id,
      a.title as auction_title,
      ar.id::text as auction_registration_id,
      bp.id::text as bidder_profile_id,
      bp.first_name || ' ' || bp.last_name || ' <' || bp.email::text || '>' as bidder_label,
      ar.registration_status,
      ar.readiness_status,
      ar.manual_blocked,
      ar.manual_block_reason,
      ar.max_winning_lot_limit,
      ar.is_limit_unlimited,
      ar.current_leading_lot_count,
      ar.sold_lot_count,
      ar.total_winning_lot_count,
      ar.proof_status,
      coalesce(proof_summary.proof_upload_count, 0)::int as proof_upload_count,
      proof_summary.latest_proof_status,
      ar.deposit_status,
      ar.verified_deposit_amount::text,
      ar.verified_deposit_currency::text,
      deposit_summary.latest_deposit_review_decision,
      ar.accepted_terms_at,
      ar.reviewed_at
    from auction_registrations ar
    join auctions a on a.tenant_id = ar.tenant_id and a.id = ar.auction_id
    join bidder_profiles bp on bp.tenant_id = ar.tenant_id and bp.id = ar.bidder_profile_id
    left join lateral (
      select
        count(*)::int as proof_upload_count,
        (array_agg(pu.status order by pu.uploaded_at desc, pu.id desc))[1] as latest_proof_status
      from proof_uploads pu
      where pu.tenant_id = ar.tenant_id
        and pu.auction_id = ar.auction_id
        and pu.auction_registration_id = ar.id
    ) proof_summary on true
    left join lateral (
      select dr.decision as latest_deposit_review_decision
      from deposit_reviews dr
      where dr.tenant_id = ar.tenant_id
        and dr.auction_id = ar.auction_id
        and dr.auction_registration_id = ar.id
      order by dr.reviewed_at desc, dr.id desc
      limit 1
    ) deposit_summary on true
    where ar.tenant_id = $1
      and ($2::uuid is null or ar.auction_id = $2)
    order by a.title, bp.last_name, bp.first_name, bp.id
    limit $3
    `,
    [tenantContext.tenantId, auctionId, exportRowLimit + 1],
  );

  return result.rows;
}

async function lotResultsRows(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string | null,
): Promise<CsvCellRow[]> {
  const result = await client.query<CsvCellRow>(
    `
    select
      l.tenant_id::text,
      a.id::text as auction_id,
      a.title as auction_title,
      l.id::text as lot_id,
      l.lot_number,
      l.title as lot_title,
      l.status as lot_status,
      case
        when l.status in ('sold', 'passed', 'withdrawn') then l.status
        else null
      end as outcome,
      l.current_leading_auction_registration_id::text,
      current_leader.first_name || ' ' || current_leader.last_name || ' <' || current_leader.email::text || '>' as current_leading_bidder_label,
      l.final_winner_auction_registration_id::text,
      winner.first_name || ' ' || winner.last_name || ' <' || winner.email::text || '>' as final_winner_bidder_label,
      l.current_bid_amount::text,
      l.final_sale_amount::text,
      l.scheduled_close_at,
      l.effective_close_at,
      l.finalized_at,
      l.withdrawn_reason,
      l.passed_reason
    from lots l
    join auctions a on a.tenant_id = l.tenant_id and a.id = l.auction_id
    left join bidder_profiles current_leader
      on current_leader.tenant_id = l.tenant_id
      and current_leader.id = l.current_leading_bidder_profile_id
    left join bidder_profiles winner
      on winner.tenant_id = l.tenant_id
      and winner.id = l.final_winner_bidder_profile_id
    where l.tenant_id = $1
      and ($2::uuid is null or l.auction_id = $2)
    order by a.title, l.lot_number, l.id
    limit $3
    `,
    [tenantContext.tenantId, auctionId, exportRowLimit + 1],
  );

  return result.rows;
}

function columnsForExportType(exportType: StaffExportType): string[] {
  if (exportType === 'auction-results') {
    return auctionResultsColumns;
  }

  if (exportType === 'bidder-registrations') {
    return bidderRegistrationColumns;
  }

  return lotResultsColumns;
}

function csvString(columns: string[], rows: CsvCellRow[]): string {
  const lines = [
    columns.map(csvCell).join(','),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(',')),
  ];

  return `${lines.join('\r\n')}\r\n`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '""';
  }

  const text = value instanceof Date ? value.toISOString() : String(value);

  return `"${text.replaceAll('"', '""')}"`;
}

async function insertExportGeneratedAuditEvent(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  request: StaffExportRequest,
  rowCount: number,
  truncated: boolean,
  auditAuctionId: string | null,
): Promise<void> {
  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      actor_type,
      actor_user_id,
      action,
      metadata,
      request_id
    )
    values ($1, $2, 'staff_user', $3, 'export.generated', $4::jsonb, $5)
    `,
    [
      tenantContext.tenantId,
      auditAuctionId,
      tenantContext.userId,
      JSON.stringify({
        exportType: request.exportType,
        auctionId: auditAuctionId,
        rowCount,
        truncated,
      }),
      tenantContext.requestId,
    ],
  );
}
