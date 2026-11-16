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

interface ConfigurationRow {
  auction_id?: string;
  buyer_premium_rate: string | null;
  currency: string | null;
  frozen_at?: Date | null;
  invoice_approval_mode: string | null;
  invoice_footer: string | null;
  payment_terms: string | null;
  revision: string;
  rounding_policy: string;
  tax_base: string | null;
  tax_rate: string | null;
  tenant_id: string;
  updated_at: Date;
}

export interface SettlementConfigurationInput {
  buyerPremiumRate: string | null;
  invoiceApprovalMode: 'approval_required' | 'automatic' | null;
  invoiceFooter: string | null;
  paymentTerms: string | null;
  taxBase: 'hammer' | 'premium' | 'hammer_plus_premium' | null;
  taxRate: string | null;
  expectedRevision: number;
}

export interface SettlementDefaults {
  buyerPremiumRate: string | null;
  invoiceApprovalMode: 'approval_required' | 'automatic' | null;
  invoiceFooter: string | null;
  paymentTerms: string | null;
  revision: number;
  roundingPolicy: string;
  taxBase: 'hammer' | 'premium' | 'hammer_plus_premium' | null;
  taxRate: string | null;
  updatedAt: string;
}

export interface AuctionSettlementConfiguration extends SettlementDefaults {
  auctionId: string;
  currency: string;
  frozenAt: string | null;
  isReady: boolean;
  missingFields: string[];
}

export class StaffSettlementConfigurationError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode: number) {
    super(code);
    this.name = 'StaffSettlementConfigurationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const decimalPattern = /^(?:0|[1-9][0-9]{0,2})\.[0-9]{4}$/;
const viewRoles = new Set(['account_owner', 'auction_manager', 'finance_staff']);
const writeAuctionRoles = new Set(['account_owner', 'auction_manager']);

const inputSchema = z
  .object({
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    buyerPremiumRate: z.union([z.string(), z.null()]),
    taxRate: z.union([z.string(), z.null()]),
    taxBase: z.union([z.enum(['hammer', 'premium', 'hammer_plus_premium']), z.null()]),
    invoiceApprovalMode: z.union([z.enum(['approval_required', 'automatic']), z.null()]),
    paymentTerms: z.union([z.string(), z.null()]),
    invoiceFooter: z.union([z.string(), z.null()]),
  })
  .strict();

export function parseStaffSettlementConfigurationInput(
  value: unknown,
): SettlementConfigurationInput {
  const parsed = inputSchema.safeParse(value);

  if (!parsed.success) {
    throw new StaffSettlementConfigurationError('settlement_configuration_invalid', 400);
  }

  const { data } = parsed;
  const rates = [data.buyerPremiumRate, data.taxRate];
  if (rates.some((rate) => rate !== null && (!decimalPattern.test(rate) || Number(rate) > 100))) {
    throw new StaffSettlementConfigurationError('settlement_configuration_invalid', 400);
  }

  if ((data.taxRate === null) !== (data.taxBase === null)) {
    throw new StaffSettlementConfigurationError('settlement_configuration_invalid', 400);
  }

  if (
    data.paymentTerms !== null &&
    (data.paymentTerms.trim().length === 0 || data.paymentTerms.length > 4000)
  ) {
    throw new StaffSettlementConfigurationError('settlement_configuration_invalid', 400);
  }

  if (data.invoiceFooter !== null && data.invoiceFooter.length > 4000) {
    throw new StaffSettlementConfigurationError('settlement_configuration_invalid', 400);
  }

  return {
    buyerPremiumRate: data.buyerPremiumRate,
    invoiceApprovalMode: data.invoiceApprovalMode,
    invoiceFooter: data.invoiceFooter,
    paymentTerms: data.paymentTerms,
    taxBase: data.taxBase,
    taxRate: data.taxRate,
    expectedRevision: data.expectedRevision,
  };
}

export function staffSettlementAuctionIdFromPath(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/settlement-configuration$/.exec(path);
  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function staffSettlementConfigurationErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffSettlementConfigurationError) {
    return { body: errorResponse(error.code, requestId), statusCode: error.statusCode };
  }

  return { body: errorResponse('settlement_configuration_error', requestId), statusCode: 500 };
}

export async function getStaffSettlementDefaults(
  client: QueryClient,
  tenantContext: StaffTenantContext,
): Promise<SettlementDefaults | null> {
  ensureRole(tenantContext, viewRoles);
  const result = await client.query<ConfigurationRow>(
    `
    select tenant_id::text, buyer_premium_rate::text, tax_rate::text, tax_base,
           rounding_policy, invoice_approval_mode, payment_terms, invoice_footer,
           revision::text, updated_at
    from tenant_settlement_defaults
    where tenant_id = $1
    `,
    [tenantContext.tenantId],
  );
  return result.rowCount === 0 ? null : defaultsJson(result.rows[0]);
}

export async function updateStaffSettlementDefaults(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  input: SettlementConfigurationInput,
): Promise<SettlementDefaults> {
  ensureRole(tenantContext, new Set(['account_owner']));
  const before = await getDefaultsRow(client, tenantContext.tenantId);
  if (input.expectedRevision === 0 && before) {
    throw new StaffSettlementConfigurationError('settlement_configuration_conflict', 409);
  }
  if (
    input.expectedRevision > 0 &&
    (!before || Number(before.revision) !== input.expectedRevision)
  ) {
    throw new StaffSettlementConfigurationError('settlement_configuration_conflict', 409);
  }

  let result: QueryResult<ConfigurationRow>;
  if (!before) {
    if (input.expectedRevision !== 0) {
      throw new StaffSettlementConfigurationError('settlement_configuration_conflict', 409);
    }
    result = await client.query<ConfigurationRow>(
      `
      insert into tenant_settlement_defaults (
        tenant_id, buyer_premium_rate, tax_rate, tax_base, invoice_approval_mode,
        payment_terms, invoice_footer, created_by_user_id, updated_by_user_id
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $8)
      returning tenant_id::text, buyer_premium_rate::text, tax_rate::text, tax_base,
                rounding_policy, invoice_approval_mode, payment_terms, invoice_footer,
                revision::text, updated_at
      `,
      [
        tenantContext.tenantId,
        input.buyerPremiumRate,
        input.taxRate,
        input.taxBase,
        input.invoiceApprovalMode,
        input.paymentTerms,
        input.invoiceFooter,
        tenantContext.userId,
      ],
    );
  } else {
    result = await client.query<ConfigurationRow>(
      `
      update tenant_settlement_defaults
      set buyer_premium_rate = $1, tax_rate = $2, tax_base = $3,
          invoice_approval_mode = $4, payment_terms = $5, invoice_footer = $6,
          revision = revision + 1, updated_by_user_id = $7, updated_at = now()
      where tenant_id = $8 and revision = $9
      returning tenant_id::text, buyer_premium_rate::text, tax_rate::text, tax_base,
                rounding_policy, invoice_approval_mode, payment_terms, invoice_footer,
                revision::text, updated_at
      `,
      [
        input.buyerPremiumRate,
        input.taxRate,
        input.taxBase,
        input.invoiceApprovalMode,
        input.paymentTerms,
        input.invoiceFooter,
        tenantContext.userId,
        tenantContext.tenantId,
        input.expectedRevision,
      ],
    );
  }

  if (result.rowCount !== 1) {
    throw new StaffSettlementConfigurationError('settlement_configuration_conflict', 409);
  }
  const after = result.rows[0];
  await insertAudit(
    client,
    tenantContext,
    'tenant.settlement_defaults_updated',
    before,
    after,
    null,
  );
  return defaultsJson(after);
}

export async function getStaffAuctionSettlementConfiguration(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string | null,
): Promise<AuctionSettlementConfiguration> {
  ensureRole(tenantContext, viewRoles);
  const row = await getAuctionConfigurationRow(client, tenantContext.tenantId, auctionId);
  const readiness = await readinessFor(client, tenantContext.tenantId, auctionId);
  return configurationJson(row, readiness);
}

export async function updateStaffAuctionSettlementConfiguration(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  auctionId: string | null,
  input: SettlementConfigurationInput,
): Promise<AuctionSettlementConfiguration> {
  ensureRole(tenantContext, writeAuctionRoles);
  const row = await getAuctionConfigurationRow(client, tenantContext.tenantId, auctionId);
  if (row.frozen_at) {
    throw new StaffSettlementConfigurationError('settlement_configuration_frozen', 409);
  }
  if (Number(row.revision) !== input.expectedRevision) {
    throw new StaffSettlementConfigurationError('settlement_configuration_conflict', 409);
  }

  const result = await client.query<ConfigurationRow>(
    `
    update auction_settlement_configurations
    set buyer_premium_rate = $1, tax_rate = $2, tax_base = $3,
        invoice_approval_mode = $4, payment_terms = $5, invoice_footer = $6,
        revision = revision + 1, updated_by_user_id = $7, updated_at = now()
    where tenant_id = $8 and auction_id = $9 and revision = $10 and frozen_at is null
    returning tenant_id::text, auction_id::text, buyer_premium_rate::text, tax_rate::text,
              tax_base, rounding_policy, invoice_approval_mode, payment_terms, invoice_footer,
              revision::text, frozen_at, updated_at,
              (select currency from auctions where tenant_id = $8 and id = $9) as currency
    `,
    [
      input.buyerPremiumRate,
      input.taxRate,
      input.taxBase,
      input.invoiceApprovalMode,
      input.paymentTerms,
      input.invoiceFooter,
      tenantContext.userId,
      tenantContext.tenantId,
      auctionId,
      input.expectedRevision,
    ],
  );
  if (result.rowCount !== 1) {
    throw new StaffSettlementConfigurationError('settlement_configuration_conflict', 409);
  }
  const after = result.rows[0];
  const readiness = await readinessFor(client, tenantContext.tenantId, auctionId);
  await insertAudit(client, tenantContext, 'auction.settlement_configuration_updated', row, after, {
    auctionId,
    readiness: readiness.isReady,
  });
  return configurationJson(after, readiness);
}

function ensureRole(context: StaffTenantContext, roles: Set<string>): void {
  if (!roles.has(context.role)) {
    throw new StaffSettlementConfigurationError('staff_settlement_configuration_forbidden', 403);
  }
}

async function getDefaultsRow(
  client: QueryClient,
  tenantId: string,
): Promise<ConfigurationRow | null> {
  const result = await client.query<ConfigurationRow>(
    `select tenant_id::text, buyer_premium_rate::text, tax_rate::text, tax_base,
            rounding_policy, invoice_approval_mode, payment_terms, invoice_footer,
            revision::text, updated_at
     from tenant_settlement_defaults where tenant_id = $1`,
    [tenantId],
  );
  return result.rowCount === 0 ? null : result.rows[0];
}

async function getAuctionConfigurationRow(
  client: QueryClient,
  tenantId: string,
  auctionId: string | null,
): Promise<ConfigurationRow> {
  if (!auctionId) {
    throw new StaffSettlementConfigurationError('auction_not_found', 404);
  }
  const result = await client.query<ConfigurationRow>(
    `
    select c.tenant_id::text, c.auction_id::text, a.currency, c.buyer_premium_rate::text,
           c.tax_rate::text, c.tax_base, c.rounding_policy, c.invoice_approval_mode,
           c.payment_terms, c.invoice_footer, c.revision::text, c.frozen_at, c.updated_at
    from auctions a
    left join auction_settlement_configurations c
      on c.tenant_id = a.tenant_id and c.auction_id = a.id
    where a.tenant_id = $1 and a.id = $2
    `,
    [tenantId, auctionId],
  );
  if (result.rowCount === 0) {
    throw new StaffSettlementConfigurationError('auction_not_found', 404);
  }
  if (!result.rows[0].revision) {
    throw new StaffSettlementConfigurationError('settlement_configuration_not_found', 404);
  }
  return result.rows[0];
}

async function readinessFor(
  client: QueryClient,
  tenantId: string,
  auctionId: string | null,
): Promise<{ isReady: boolean; missingFields: string[] }> {
  if (!auctionId) throw new StaffSettlementConfigurationError('auction_not_found', 404);
  const result = await client.query<{ readiness: { isReady?: boolean; missingFields?: string[] } }>(
    `select settlement_configuration_readiness($1) as readiness`,
    [auctionId],
  );
  const readiness = result.rows[0]?.readiness || {};
  return { isReady: readiness.isReady === true, missingFields: readiness.missingFields || [] };
}

function defaultsJson(row: ConfigurationRow): SettlementDefaults {
  return {
    buyerPremiumRate: row.buyer_premium_rate,
    invoiceApprovalMode: row.invoice_approval_mode as SettlementDefaults['invoiceApprovalMode'],
    invoiceFooter: row.invoice_footer,
    paymentTerms: row.payment_terms,
    revision: Number(row.revision),
    roundingPolicy: row.rounding_policy,
    taxBase: row.tax_base as SettlementDefaults['taxBase'],
    taxRate: row.tax_rate,
    updatedAt: row.updated_at.toISOString(),
  };
}

function configurationJson(
  row: ConfigurationRow,
  readiness: { isReady: boolean; missingFields: string[] },
): AuctionSettlementConfiguration {
  return {
    ...defaultsJson(row),
    auctionId: row.auction_id!,
    currency: row.currency!,
    frozenAt: row.frozen_at?.toISOString() || null,
    isReady: readiness.isReady,
    missingFields: readiness.missingFields,
  };
}

function auditState(row: ConfigurationRow | null): JsonObject | null {
  if (!row) return null;
  return {
    revision: Number(row.revision),
    buyerPremiumRate: row.buyer_premium_rate,
    taxRate: row.tax_rate,
    taxBase: row.tax_base,
    roundingPolicy: row.rounding_policy,
    invoiceApprovalMode: row.invoice_approval_mode,
    paymentTermsPresent: row.payment_terms !== null,
    invoiceFooterPresent: row.invoice_footer !== null,
    frozenAt: row.frozen_at?.toISOString() || null,
  };
}

async function insertAudit(
  client: QueryClient,
  context: StaffTenantContext,
  action: string,
  before: ConfigurationRow | null,
  after: ConfigurationRow,
  metadata: JsonObject | null,
): Promise<void> {
  await client.query(
    `
    insert into audit_events (
      tenant_id, auction_id, actor_type, actor_user_id, action,
      before_state, after_state, metadata, request_id
    ) values ($1, $2, 'staff_user', $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8)
    `,
    [
      context.tenantId,
      after.auction_id || null,
      context.userId,
      action,
      JSON.stringify(auditState(before)),
      JSON.stringify(auditState(after)),
      JSON.stringify(metadata),
      context.requestId,
    ],
  );
}
