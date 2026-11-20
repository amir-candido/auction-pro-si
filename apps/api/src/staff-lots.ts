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

interface LotRow {
  edit_version: string;
  auction_id: string;
  category: string | null;
  created_at: Date;
  description: string | null;
  effective_close_at: Date;
  id: string;
  lot_number: string;
  minimum_bid_increment: string;
  opening_bid_amount: string;
  scheduled_close_at: Date;
  status: string;
  tenant_id: string;
  title: string;
  updated_at: Date;
}

export interface StaffLot {
  editVersion: string;
  auctionId: string;
  category: string | null;
  createdAt: string;
  description: string | null;
  effectiveCloseAt: string;
  lotId: string;
  lotNumber: string;
  minimumBidIncrement: string;
  openingBidAmount: string;
  scheduledCloseAt: string;
  status: string;
  tenantId: string;
  title: string;
  updatedAt: string;
}

export interface CreateStaffLotInput {
  category: string | null;
  description: string | null;
  effectiveCloseAt: string;
  lotNumber: string;
  minimumBidIncrement: string;
  openingBidAmount: string;
  scheduledCloseAt: string;
  title: string;
}

export interface StaffLotInputIssue {
  field: string;
}

export class StaffLotInputError extends Error {
  readonly code = 'invalid_lot_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_lot_input');
    this.name = 'StaffLotInputError';
  }
}

export class StaffLotDuplicateError extends Error {
  readonly code = 'duplicate_lot_number';
  readonly statusCode = 409;

  constructor() {
    super('duplicate_lot_number');
    this.name = 'StaffLotDuplicateError';
  }
}

export class StaffLotAuctionNotFoundError extends Error {
  readonly code = 'auction_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_not_found');
    this.name = 'StaffLotAuctionNotFoundError';
  }
}

export class StaffLotCreationForbiddenError extends Error {
  readonly code = 'staff_lot_create_forbidden';
  readonly statusCode = 403;
}

export class StaffLotAuctionNotDraftError extends Error {
  readonly code = 'auction_not_draft';
  readonly statusCode = 409;
}

export async function lockStaffDraftAuctionForLotCreation(
  client: QueryClient, auctionId: string,
): Promise<void> {
  const result = await client.query<{ result: string }>(
    'select lock_staff_draft_auction_for_lot_creation($1::uuid) as result', [auctionId],
  );
  switch (result.rows[0]?.result) {
    case 'ready': return;
    case 'forbidden': throw new StaffLotCreationForbiddenError();
    case 'not_found': throw new StaffLotAuctionNotFoundError();
    case 'not_draft': throw new StaffLotAuctionNotDraftError();
    default: throw new Error('Unexpected lot creation authorization result');
  }
}

const moneyPattern = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;
const amountSchema = z.string().trim().regex(moneyPattern);

const createLotSchema = z
  .object({
    lot_number: z.string().trim().min(1).max(50),
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).nullable().optional(),
    category: z.string().trim().max(200).nullable().optional(),
    opening_bid_amount: amountSchema,
    minimum_bid_increment: amountSchema,
    scheduled_close_at: z.string().datetime({ offset: true }),
    effective_close_at: z.string().datetime({ offset: true }),
  })
  .passthrough()
  .superRefine((value, context) => {
    if (moneyToMinorUnits(value.minimum_bid_increment) <= 0n) {
      context.addIssue({
        code: 'custom',
        message: 'Minimum bid increment must be positive.',
        path: ['minimum_bid_increment'],
      });
    }

    if (Date.parse(value.effective_close_at) < Date.parse(value.scheduled_close_at)) {
      context.addIssue({
        code: 'custom',
        message: 'Effective close time must be at or after scheduled close time.',
        path: ['effective_close_at'],
      });
    }
  });

export function parseCreateStaffLotInput(value: unknown): CreateStaffLotInput {
  const validation = validateCreateStaffLotInput(value);

  if (!validation.input) {
    throw new StaffLotInputError();
  }

  return validation.input;
}

export function validateCreateStaffLotInput(value: unknown): {
  input: CreateStaffLotInput | null;
  issues: StaffLotInputIssue[];
} {
  const parsed = createLotSchema.safeParse(value);

  if (!parsed.success) {
    return {
      input: null,
      issues: parsed.error.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join('.') : 'row',
      })),
    };
  }

  return {
    input: {
      category: parsed.data.category || null,
      description: parsed.data.description || null,
      effectiveCloseAt: parsed.data.effective_close_at,
      lotNumber: parsed.data.lot_number,
      minimumBidIncrement: parsed.data.minimum_bid_increment,
      openingBidAmount: parsed.data.opening_bid_amount,
      scheduledCloseAt: parsed.data.scheduled_close_at,
      title: parsed.data.title,
    },
    issues: [],
  };
}

export async function createStaffLot(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
  input: CreateStaffLotInput,
): Promise<StaffLot> {
  await lockStaffDraftAuctionForLotCreation(client, auctionId);

  let result;

  try {
    result = await client.query<LotRow>(
      `
      insert into lots (
        tenant_id,
        auction_id,
        lot_number,
        title,
        description,
        category,
        opening_bid_amount,
        minimum_bid_increment,
        scheduled_close_at,
        effective_close_at,
        created_by_user_id,
        updated_by_user_id
      )
      values ($1, $2, $3, $4, $5, $6, $7::numeric, $8::numeric, $9, $10, $11, $11)
      returning
        id::text,
        tenant_id::text,
        auction_id::text,
        lot_number,
        title,
        description,
        category,
        opening_bid_amount::text,
        minimum_bid_increment::text,
        scheduled_close_at,
        effective_close_at,
        status,
        created_at,
        updated_at,
      edit_version::text
      `,
      [
        tenantContext.tenantId,
        auctionId,
        input.lotNumber,
        input.title,
        input.description,
        input.category,
        input.openingBidAmount,
        input.minimumBidIncrement,
        input.scheduledCloseAt,
        input.effectiveCloseAt,
        tenantContext.userId,
      ],
    );
  } catch (error) {
    if (isUniqueLotNumberError(error)) {
      throw new StaffLotDuplicateError();
    }

    throw error;
  }

  const lot = rowToStaffLot(result.rows[0]);

  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      lot_id,
      actor_type,
      actor_user_id,
      action,
      after_state,
      request_id
    )
    values (
      $1,
      $2::uuid,
      $3::uuid,
      'staff_user',
      $4,
      'lot.created',
      jsonb_build_object(
        'auction_id', ($2::uuid)::text,
        'lot_id', ($3::uuid)::text,
        'lot_number', $5::text,
        'title', $6::text,
        'status', 'draft'
      ),
      $7
    )
    `,
    [
      tenantContext.tenantId,
      lot.auctionId,
      lot.lotId,
      tenantContext.userId,
      lot.lotNumber,
      lot.title,
      tenantContext.requestId,
    ],
  );

  return lot;
}

function moneyToMinorUnits(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');

  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export async function listStaffLots(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<StaffLot[]> {
  await assertTenantAuctionExists(client, tenantContext, auctionId);

  const result = await client.query<LotRow>(
    `
    select
      id::text,
      tenant_id::text,
      auction_id::text,
      lot_number,
      title,
      description,
      category,
      opening_bid_amount::text,
      minimum_bid_increment::text,
      scheduled_close_at,
      effective_close_at,
      status,
      created_at,
      updated_at,
      edit_version::text
    from lots
    where tenant_id = $1
      and auction_id = $2
    order by lot_number, created_at, id
    `,
    [tenantContext.tenantId, auctionId],
  );

  return result.rows.map(rowToStaffLot);
}

export function staffAuctionLotIdsFromPath(
  path: string,
): { auctionId: string; tenantId: string } | null {
  const match = /^\/staff\/tenants\/([^/]+)\/auctions\/([^/]+)\/lots$/.exec(path);

  if (!match || !uuidPattern.test(match[1]) || !uuidPattern.test(match[2])) {
    return null;
  }

  return {
    auctionId: match[2],
    tenantId: match[1],
  };
}

export function staffLotErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffLotInputError ||
    error instanceof StaffLotDuplicateError ||
    error instanceof StaffLotCreationForbiddenError ||
    error instanceof StaffLotAuctionNotDraftError ||
    error instanceof StaffLotAuctionNotFoundError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_lot_error', requestId),
    statusCode: 500,
  };
}

export function staffLotJson(lot: StaffLot): JsonObject {
  return {
    lotId: lot.lotId,
    tenantId: lot.tenantId,
    auctionId: lot.auctionId,
    lotNumber: lot.lotNumber,
    title: lot.title,
    description: lot.description,
    category: lot.category,
    openingBidAmount: lot.openingBidAmount,
    minimumBidIncrement: lot.minimumBidIncrement,
    scheduledCloseAt: lot.scheduledCloseAt,
    effectiveCloseAt: lot.effectiveCloseAt,
    status: lot.status,
    createdAt: lot.createdAt,
    updatedAt: lot.updatedAt,
    editVersion: lot.editVersion,
  };
}

async function assertTenantAuctionExists(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<void> {
  const result = await client.query(
    `
    select 1
    from auctions
    where tenant_id = $1
      and id = $2
    `,
    [tenantContext.tenantId, auctionId],
  );

  if (result.rowCount !== 1) {
    throw new StaffLotAuctionNotFoundError();
  }
}

function rowToStaffLot(row: LotRow): StaffLot {
  return {
    auctionId: row.auction_id,
    category: row.category,
    createdAt: row.created_at.toISOString(),
    description: row.description,
    effectiveCloseAt: row.effective_close_at.toISOString(),
    lotId: row.id,
    lotNumber: row.lot_number,
    minimumBidIncrement: row.minimum_bid_increment,
    openingBidAmount: row.opening_bid_amount,
    scheduledCloseAt: row.scheduled_close_at.toISOString(),
    status: row.status,
    tenantId: row.tenant_id,
    title: row.title,
    updatedAt: row.updated_at.toISOString(),
    editVersion: row.edit_version,
  };
}

function isUniqueLotNumberError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505' &&
    'constraint' in error &&
    error.constraint === 'lots_tenant_id_auction_id_lot_number_key'
  );
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
