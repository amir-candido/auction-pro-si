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

interface AuctionRow {
  edit_version: string;
  bidding_closes_at: Date;
  bidding_opens_at: Date;
  created_at: Date;
  currency: string;
  description: string | null;
  effective_close_at: Date | null;
  id: string;
  status: string;
  tenant_id: string;
  trailing_close_enabled: boolean;
  trailing_close_extension_seconds: number;
  trailing_close_max_extensions: number | null;
  trailing_close_trigger_seconds: number;
  timezone: string;
  title: string;
  updated_at: Date;
}

export interface StaffAuction {
  editVersion: string;
  auctionId: string;
  biddingClosesAt: string;
  biddingOpensAt: string;
  createdAt: string;
  currency: string;
  description: string | null;
  effectiveCloseAt: string | null;
  status: string;
  tenantId: string;
  trailingClose: {
    enabled: boolean;
    extensionSeconds: number;
    maxExtensions: number | null;
    triggerSeconds: number;
  };
  timezone: string;
  title: string;
  updatedAt: string;
}

export interface CreateStaffAuctionInput {
  biddingClosesAt: string;
  biddingOpensAt: string;
  currency: string;
  description: string | null;
  timezone: string;
  trailingClose: {
    enabled: boolean;
    extensionSeconds: number;
    maxExtensions: number | null;
    triggerSeconds: number;
  };
  title: string;
}

export class StaffAuctionInputError extends Error {
  readonly code = 'invalid_auction_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_auction_input');
    this.name = 'StaffAuctionInputError';
  }
}

export class StaffAuctionNotFoundError extends Error {
  readonly code = 'auction_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_not_found');
    this.name = 'StaffAuctionNotFoundError';
  }
}

const createAuctionSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).nullable().optional(),
    timezone: z.string().trim().min(1).max(100),
    currency: z.string().regex(/^[A-Z]{3}$/),
    bidding_opens_at: z.string().datetime({ offset: true }),
    bidding_closes_at: z.string().datetime({ offset: true }),
    trailing_close_enabled: z.boolean().optional().default(false),
    trailing_close_trigger_seconds: z.number().int().min(1).max(86400).optional().default(120),
    trailing_close_extension_seconds: z.number().int().min(1).max(86400).optional().default(120),
    trailing_close_max_extensions: z
      .number()
      .int()
      .min(1)
      .max(1000)
      .nullable()
      .optional()
      .default(null),
  })
  .passthrough()
  .superRefine((value, context) => {
    if (!isSupportedTimeZone(value.timezone)) {
      context.addIssue({
        code: 'custom',
        message: 'Unsupported timezone.',
        path: ['timezone'],
      });
    }

    if (Date.parse(value.bidding_closes_at) <= Date.parse(value.bidding_opens_at)) {
      context.addIssue({
        code: 'custom',
        message: 'Bidding close time must be after open time.',
        path: ['bidding_closes_at'],
      });
    }
  });

export function parseCreateStaffAuctionInput(value: unknown): CreateStaffAuctionInput {
  const parsed = createAuctionSchema.safeParse(value);

  if (!parsed.success) {
    throw new StaffAuctionInputError();
  }

  return {
    biddingClosesAt: parsed.data.bidding_closes_at,
    biddingOpensAt: parsed.data.bidding_opens_at,
    currency: parsed.data.currency,
    description: parsed.data.description || null,
    timezone: parsed.data.timezone,
    title: parsed.data.title,
    trailingClose: {
      enabled: parsed.data.trailing_close_enabled,
      extensionSeconds: parsed.data.trailing_close_extension_seconds,
      maxExtensions: parsed.data.trailing_close_max_extensions,
      triggerSeconds: parsed.data.trailing_close_trigger_seconds,
    },
  };
}

export async function createStaffAuction(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  input: CreateStaffAuctionInput,
): Promise<StaffAuction> {
  const result = await client.query<AuctionRow>(
    `
    insert into auctions (
      tenant_id,
      title,
      description,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      soft_close_enabled,
      trailing_close_enabled,
      trailing_close_trigger_seconds,
      trailing_close_extension_seconds,
      trailing_close_max_extensions,
      effective_close_at,
      created_by_user_id,
      updated_by_user_id
    )
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $7, $13, $13)
    returning
      id::text,
      tenant_id::text,
      title,
      description,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      trailing_close_enabled,
      trailing_close_trigger_seconds,
      trailing_close_extension_seconds,
      trailing_close_max_extensions,
      effective_close_at,
      status,
      created_at,
      updated_at,
      edit_version::text
    `,
    [
      tenantContext.tenantId,
      input.title,
      input.description,
      input.timezone,
      input.currency,
      input.biddingOpensAt,
      input.biddingClosesAt,
      !input.trailingClose.enabled,
      input.trailingClose.enabled,
      input.trailingClose.triggerSeconds,
      input.trailingClose.extensionSeconds,
      input.trailingClose.maxExtensions,
      tenantContext.userId,
    ],
  );
  const auction = rowToStaffAuction(result.rows[0]);

  const settlementConfiguration = await client.query<{
    buyer_premium_rate: string | null;
    invoice_approval_mode: string | null;
    invoice_footer: string | null;
    payment_terms: string | null;
    revision: string;
    rounding_policy: string;
    source_revision: string | null;
    tax_base: string | null;
    tax_rate: string | null;
  }>(
    `
    insert into auction_settlement_configurations (
      tenant_id,
      auction_id,
      currency_minor_unit_scale,
      buyer_premium_rate,
      tax_rate,
      tax_base,
      invoice_approval_mode,
      payment_terms,
      invoice_footer,
      created_by_user_id,
      updated_by_user_id
    )
    select
      $1,
      $2::uuid,
      2,
      defaults.buyer_premium_rate,
      defaults.tax_rate,
      defaults.tax_base,
      defaults.invoice_approval_mode,
      defaults.payment_terms,
      defaults.invoice_footer,
      $3,
      $3
    from (select 1) as seed
    left join tenant_settlement_defaults defaults
      on defaults.tenant_id = $1
    returning
      buyer_premium_rate,
      tax_rate,
      tax_base,
      rounding_policy,
      invoice_approval_mode,
      payment_terms,
      invoice_footer,
      revision
    `,
    [tenantContext.tenantId, auction.auctionId, tenantContext.userId],
  );

  const configuration = settlementConfiguration.rows[0];
  const sourceRevision = await client.query<{ revision: string }>(
    `
    select revision
    from tenant_settlement_defaults
    where tenant_id = $1
    `,
    [tenantContext.tenantId],
  );

  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      actor_type,
      actor_user_id,
      action,
      after_state,
      metadata,
      request_id
    )
    values (
      $1,
      $2::uuid,
      'staff_user',
      $3,
      'auction.settlement_configuration_initialized',
      jsonb_build_object(
        'revision', $4::bigint,
        'buyerPremiumRate', $5::text,
        'taxRate', $6::text,
        'taxBase', $7::text,
        'roundingPolicy', $8::text,
        'invoiceApprovalMode', $9::text,
        'paymentTermsPresent', $10::text is not null,
        'invoiceFooterPresent', $11::text is not null
      ),
      jsonb_build_object(
        'source', 'tenant_defaults',
        'sourceRevision', $12::bigint
      ),
      $13
    )
    `,
    [
      tenantContext.tenantId,
      auction.auctionId,
      tenantContext.userId,
      configuration.revision,
      configuration.buyer_premium_rate,
      configuration.tax_rate,
      configuration.tax_base,
      configuration.rounding_policy,
      configuration.invoice_approval_mode,
      configuration.payment_terms,
      configuration.invoice_footer,
      sourceRevision.rows[0]?.revision ?? null,
      tenantContext.requestId,
    ],
  );

  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      actor_type,
      actor_user_id,
      action,
      after_state,
      request_id
    )
    values (
      $1,
      $2::uuid,
      'staff_user',
      $3,
      'auction.created',
      jsonb_build_object(
        'auction_id', ($2::uuid)::text,
        'title', $4::text,
        'status', 'draft',
        'trailingClose', jsonb_build_object(
          'enabled', $5::boolean,
          'triggerSeconds', $6::integer,
          'extensionSeconds', $7::integer,
          'maxExtensions', $8::integer
        )
      ),
      $9
    )
    `,
    [
      tenantContext.tenantId,
      auction.auctionId,
      tenantContext.userId,
      auction.title,
      input.trailingClose.enabled,
      input.trailingClose.triggerSeconds,
      input.trailingClose.extensionSeconds,
      input.trailingClose.maxExtensions,
      tenantContext.requestId,
    ],
  );

  return auction;
}

export async function listStaffAuctions(
  client: QueryClient,
  tenantContext: StaffTenantContext,
): Promise<StaffAuction[]> {
  const result = await client.query<AuctionRow>(
    `
    select
      id::text,
      tenant_id::text,
      title,
      description,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      trailing_close_enabled,
      trailing_close_trigger_seconds,
      trailing_close_extension_seconds,
      trailing_close_max_extensions,
      effective_close_at,
      status,
      created_at,
      updated_at,
      edit_version::text
    from auctions
    where tenant_id = $1
    order by created_at desc, id
    `,
    [tenantContext.tenantId],
  );

  return result.rows.map(rowToStaffAuction);
}

export async function getStaffAuction(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string,
): Promise<StaffAuction> {
  const result = await client.query<AuctionRow>(
    `
    select
      id::text,
      tenant_id::text,
      title,
      description,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      trailing_close_enabled,
      trailing_close_trigger_seconds,
      trailing_close_extension_seconds,
      trailing_close_max_extensions,
      effective_close_at,
      status,
      created_at,
      updated_at,
      edit_version::text
    from auctions
    where tenant_id = $1
      and id = $2
    `,
    [tenantContext.tenantId, auctionId],
  );

  if (result.rowCount !== 1) {
    throw new StaffAuctionNotFoundError();
  }

  return rowToStaffAuction(result.rows[0]);
}

export function staffAuctionIdFromPath(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function staffAuctionErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffAuctionInputError || error instanceof StaffAuctionNotFoundError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_auction_error', requestId),
    statusCode: 500,
  };
}

export function staffAuctionJson(auction: StaffAuction): JsonObject {
  return {
    auctionId: auction.auctionId,
    tenantId: auction.tenantId,
    title: auction.title,
    description: auction.description,
    timezone: auction.timezone,
    currency: auction.currency,
    biddingOpensAt: auction.biddingOpensAt,
    biddingClosesAt: auction.biddingClosesAt,
    effectiveCloseAt: auction.effectiveCloseAt,
    trailingClose: auction.trailingClose,
    status: auction.status,
    createdAt: auction.createdAt,
    updatedAt: auction.updatedAt,
    editVersion: auction.editVersion,
  };
}

function rowToStaffAuction(row: AuctionRow): StaffAuction {
  return {
    auctionId: row.id,
    biddingClosesAt: row.bidding_closes_at.toISOString(),
    biddingOpensAt: row.bidding_opens_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    currency: row.currency,
    description: row.description,
    effectiveCloseAt: row.effective_close_at?.toISOString() ?? null,
    status: row.status,
    tenantId: row.tenant_id,
    trailingClose: {
      enabled: row.trailing_close_enabled,
      extensionSeconds: row.trailing_close_extension_seconds,
      maxExtensions: row.trailing_close_max_extensions,
      triggerSeconds: row.trailing_close_trigger_seconds,
    },
    timezone: row.timezone,
    title: row.title,
    updatedAt: row.updated_at.toISOString(),
    editVersion: row.edit_version,
  };
}

function isSupportedTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
