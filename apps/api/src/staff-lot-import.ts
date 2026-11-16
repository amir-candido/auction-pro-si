import { z } from 'zod';
import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { StaffTenantContext } from './staff-tenant-context.ts';
import {
  createStaffLot,
  StaffLotAuctionNotFoundError,
  StaffLotDuplicateError,
  type StaffLot,
} from './staff-lots.ts';
import {
  validateBulkLotImportCsv,
  type BulkLotImportRowError,
  type BulkLotImportValidationResult,
} from './staff-lot-import-validation.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface ExistingLotNumberRow {
  lot_number: string;
}

export interface BulkLotImportRequest {
  csv: string;
  mode: 'import' | 'validate';
}

export interface BulkLotImportResult {
  errors: BulkLotImportRowError[];
  lots: StaffLot[];
  mode: BulkLotImportRequest['mode'];
  rowCount: number;
}

export class StaffBulkLotImportInputError extends Error {
  readonly code = 'invalid_bulk_lot_import_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_bulk_lot_import_input');
    this.name = 'StaffBulkLotImportInputError';
  }
}

export class StaffBulkLotImportConflictError extends Error {
  readonly code = 'bulk_lot_import_conflict';
  readonly statusCode = 409;

  constructor() {
    super('bulk_lot_import_conflict');
    this.name = 'StaffBulkLotImportConflictError';
  }
}

const bulkLotImportRequestSchema = z
  .object({
    csv: z.string(),
    mode: z.enum(['import', 'validate']),
  })
  .strict();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseStaffBulkLotImportRequest(value: unknown): BulkLotImportRequest {
  const parsed = bulkLotImportRequestSchema.safeParse(value);

  if (!parsed.success) {
    throw new StaffBulkLotImportInputError();
  }

  return parsed.data;
}

export function staffBulkLotImportIdsFromPath(
  path: string,
): { auctionId: string; tenantId: string } | null {
  const match = /^\/staff\/tenants\/([^/]+)\/auctions\/([^/]+)\/lots\/bulk-import$/.exec(path);

  if (!match || !uuidPattern.test(match[1]) || !uuidPattern.test(match[2])) {
    return null;
  }

  return { auctionId: match[2], tenantId: match[1] };
}

export async function prepareStaffBulkLotImport(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
  request: BulkLotImportRequest,
): Promise<BulkLotImportResult> {
  await assertTenantAuctionExists(client, tenantContext, auctionId);

  const validation = validateBulkLotImportCsv(request.csv);
  const errors = await withExistingLotNumberErrors(client, tenantContext, auctionId, validation);

  return {
    errors,
    lots: [],
    mode: request.mode,
    rowCount: validation.rows.length,
  };
}

export async function importStaffBulkLots(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
  request: BulkLotImportRequest,
): Promise<BulkLotImportResult> {
  const prepared = await prepareStaffBulkLotImport(client, tenantContext, auctionId, request);

  if (prepared.errors.length > 0) {
    return prepared;
  }

  if (request.mode === 'validate') {
    return prepared;
  }

  const validation = validateBulkLotImportCsv(request.csv);
  const lots: StaffLot[] = [];

  try {
    await recordStaffBulkLotImportAudit(
      client,
      tenantContext,
      auctionId,
      'lot.bulk_import_requested',
      {
        createdCount: 0,
        errorCodeCounts: {},
        rowCount: validation.rows.length,
      },
    );
    for (const row of validation.rows) {
      lots.push(await createStaffLot(client, tenantContext, auctionId, row.input));
    }
    await recordStaffBulkLotImportAudit(
      client,
      tenantContext,
      auctionId,
      'lot.bulk_import_completed',
      {
        createdCount: lots.length,
        errorCodeCounts: {},
        rowCount: lots.length,
      },
    );
  } catch (error) {
    if (error instanceof StaffLotDuplicateError || isUniqueLotNumberError(error)) {
      throw new StaffBulkLotImportConflictError();
    }

    throw error;
  }

  return { errors: [], lots, mode: request.mode, rowCount: lots.length };
}

export function staffBulkLotImportErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffBulkLotImportInputError ||
    error instanceof StaffBulkLotImportConflictError
  ) {
    return { body: errorResponse(error.code, requestId), statusCode: error.statusCode };
  }

  return { body: errorResponse('staff_bulk_lot_import_error', requestId), statusCode: 500 };
}

export function staffBulkLotImportJson(result: BulkLotImportResult): JsonObject {
  return {
    errors: result.errors.map((error) => ({
      code: error.code,
      ...(error.fields ? { fields: error.fields } : {}),
      line: error.line,
    })),
    mode: result.mode,
    rowCount: result.rowCount,
  };
}

export async function recordStaffBulkLotImportAudit(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
  action: 'lot.bulk_import_completed' | 'lot.bulk_import_failed' | 'lot.bulk_import_requested',
  summary: { createdCount: number; errorCodeCounts: Record<string, number>; rowCount: number },
): Promise<void> {
  await client.query(
    `
    insert into audit_events (
      tenant_id, auction_id, actor_type, actor_user_id, action, metadata, request_id
    ) values (
      $1, $2, 'staff_user', $3, $4,
      jsonb_build_object(
        'created_count', $5::int,
        'error_code_counts', $6::jsonb,
        'row_count', $7::int
      ), $8
    )
    `,
    [
      tenantContext.tenantId,
      auctionId,
      tenantContext.userId,
      action,
      summary.createdCount,
      JSON.stringify(summary.errorCodeCounts),
      summary.rowCount,
      tenantContext.requestId,
    ],
  );
}

export function bulkLotImportErrorCodeCounts(
  errors: BulkLotImportRowError[],
): Record<string, number> {
  return errors.reduce<Record<string, number>>((counts, error) => {
    counts[error.code] = (counts[error.code] || 0) + 1;
    return counts;
  }, {});
}

async function assertTenantAuctionExists(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<void> {
  const result = await client.query('select 1 from auctions where tenant_id = $1 and id = $2', [
    tenantContext.tenantId,
    auctionId,
  ]);

  if (result.rowCount !== 1) {
    throw new StaffLotAuctionNotFoundError();
  }
}

async function withExistingLotNumberErrors(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
  validation: BulkLotImportValidationResult,
): Promise<BulkLotImportRowError[]> {
  if (validation.errors.length > 0 || validation.rows.length === 0) {
    return validation.errors;
  }

  const result = await client.query<ExistingLotNumberRow>(
    `
    select lot_number
    from lots
    where tenant_id = $1
      and auction_id = $2
      and lot_number = any($3::text[])
    `,
    [tenantContext.tenantId, auctionId, validation.rows.map((row) => row.input.lotNumber)],
  );
  const existingLotNumbers = new Set(result.rows.map((row) => row.lot_number));

  return validation.rows.flatMap((row) =>
    existingLotNumbers.has(row.input.lotNumber)
      ? [{ code: 'duplicate_lot_number' as const, fields: ['lot_number'], line: row.line }]
      : [],
  );
}

function isUniqueLotNumberError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { code?: unknown }).code === '23505' &&
    (error as { constraint?: unknown }).constraint === 'lots_tenant_id_auction_id_lot_number_key'
  );
}
