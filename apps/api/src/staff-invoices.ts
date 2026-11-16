import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  renderInvoiceEmail,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { StaffTenantContext } from './staff-tenant-context.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

type InvoiceRole = 'account_owner' | 'auction_manager' | 'finance_staff';
const roles = new Set<InvoiceRole>(['account_owner', 'auction_manager', 'finance_staff']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const auctionPath = /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/settlement/;
const invoicePath =
  /^\/staff\/tenants\/[^/]+\/auctions\/[^/]+\/settlement-invoices\/([^/]+)(?:\/preview)?$/;
const invoiceMutationPath =
  /^\/staff\/tenants\/[^/]+\/auctions\/[^/]+\/settlement-invoices\/([^/]+)\/(approve|void)$/;
const maxPageSize = 100;
const mutationRoles = roles;

export class StaffInvoiceError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode: number) {
    super(code);
    this.code = code;
    this.statusCode = statusCode;
    this.name = 'StaffInvoiceError';
  }
}

export interface InvoiceLine {
  lineNumber: number;
  lotNumber: string;
  lotTitle: string;
  currency: string;
  hammerAmount: string;
  buyerPremiumAmount: string;
  taxAmount: string;
  lineTotal: string;
}

export interface StaffInvoice {
  id: string;
  auctionId: string;
  auctionRegistrationId: string;
  invoiceNumber: string;
  invoiceYear: number;
  currency: string;
  auctionTitle: string;
  status: string;
  subtotal: string;
  buyerPremiumTotal: string;
  taxTotal: string;
  total: string;
  paymentTerms: string;
  invoiceFooter: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  delivery: {
    status: string;
    outboxStatus: string;
    sentAt: string | null;
    failedAt: string | null;
    retryCount: number;
  } | null;
  lines: InvoiceLine[];
}

export interface StaffInvoicePage {
  invoices: Array<Omit<StaffInvoice, 'lines' | 'delivery' | 'paymentTerms' | 'invoiceFooter'>>;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export function auctionSettlementIdsFromPath(path: string): string | null {
  const match = auctionPath.exec(path);
  return match && uuid.test(match[1]) ? match[1] : null;
}

export function invoiceIdFromPath(path: string): string | null {
  const match = invoicePath.exec(path);
  return match && uuid.test(match[1]) ? match[1] : null;
}

export function invoiceMutationFromPath(
  path: string,
): { invoiceId: string; action: 'approve' | 'void' } | null {
  const match = invoiceMutationPath.exec(path);
  if (!match || !uuid.test(match[1])) return null;
  return { invoiceId: match[1], action: match[2] as 'approve' | 'void' };
}

export function isInvoiceBulkApprovalPath(path: string): boolean {
  return /^\/staff\/tenants\/[^/]+\/auctions\/[^/]+\/settlement-invoices\/approve-all$/.test(path);
}

export function invoiceRouteRequiresInvoiceId(
  kind: 'job' | 'list' | 'detail' | 'preview' | 'approve' | 'approveAll' | 'void',
): boolean {
  return kind === 'detail' || kind === 'preview' || kind === 'approve' || kind === 'void';
}

export function authorizeInvoiceRead(context: StaffTenantContext): void {
  if (!roles.has(context.role as InvoiceRole))
    throw new StaffInvoiceError('staff_invoice_forbidden', 403);
}

export function authorizeInvoiceMutation(context: StaffTenantContext): void {
  if (!mutationRoles.has(context.role as InvoiceRole))
    throw new StaffInvoiceError('staff_invoice_forbidden', 403);
}

export function parseInvoiceVoidInput(value: unknown): { reason: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new StaffInvoiceError('invoice_void_reason_required', 400);
  const reason = (value as { reason?: unknown }).reason;
  if (typeof reason !== 'string' || reason.trim().length < 1 || reason.trim().length > 1000) {
    throw new StaffInvoiceError('invoice_void_reason_required', 400);
  }
  return { reason: reason.trim() };
}

export async function approveStaffInvoice(
  client: QueryClient,
  context: StaffTenantContext,
  auctionId: string,
  invoiceId: string,
): Promise<JsonObject> {
  authorizeInvoiceMutation(context);
  const result = await client.query<{ result: JsonObject }>(
    `select approve_invoice($1::uuid, $2::text) as result`,
    [invoiceId, context.requestId],
  );
  const value = result.rows[0]?.result;
  if (!value?.invoiceId) throw new StaffInvoiceError('invoice_not_found', 404);
  if (String(value.auctionId ?? auctionId) !== auctionId)
    throw new StaffInvoiceError('invoice_not_found', 404);
  return { approval: value };
}

export async function approveAllStaffInvoices(
  client: QueryClient,
  context: StaffTenantContext,
  auctionId: string,
): Promise<JsonObject> {
  authorizeInvoiceMutation(context);
  const result = await client.query<{ result: JsonObject }>(
    `select approve_invoices_for_auction($1::uuid, 100, $2::text) as result`,
    [auctionId, context.requestId],
  );
  return {
    approval: result.rows[0]?.result ?? { status: 'completed', approvedCount: 0, outboxCount: 0 },
  };
}

export async function voidStaffInvoice(
  client: QueryClient,
  context: StaffTenantContext,
  auctionId: string,
  invoiceId: string,
  reason: string,
): Promise<JsonObject> {
  authorizeInvoiceMutation(context);
  const result = await client.query<{ result: JsonObject }>(
    `select void_invoice($1::uuid, $2::text, $3::text) as result`,
    [invoiceId, reason, context.requestId],
  );
  const value = result.rows[0]?.result;
  if (!value?.invoiceId) throw new StaffInvoiceError('invoice_not_found', 404);
  if (String(value.auctionId ?? auctionId) !== auctionId)
    throw new StaffInvoiceError('invoice_not_found', 404);
  return { void: value };
}

export function parseInvoicePage(query: URLSearchParams): { page: number; pageSize: number } {
  const page = Number(query.get('page') ?? '1');
  const pageSize = Number(query.get('pageSize') ?? '25');
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > 10000 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > maxPageSize
  ) {
    throw new StaffInvoiceError('staff_invoice_invalid_pagination', 400);
  }
  return { page, pageSize };
}

export async function getSettlementJobStatus(
  client: QueryClient,
  context: StaffTenantContext,
  auctionId: string,
): Promise<JsonObject> {
  authorizeInvoiceRead(context);
  const result = await client.query<Record<string, unknown>>(
    `select id::text, status, attempt_count, max_attempts,
            last_error_message as last_error, next_attempt_at as available_at,
            started_at, completed_at, updated_at
       from settlement_jobs where tenant_id = $1 and auction_id = $2
       order by created_at desc, id desc limit 1`,
    [context.tenantId, auctionId],
  );
  if (!result.rowCount) throw new StaffInvoiceError('settlement_not_found', 404);
  return { job: result.rows[0] } as JsonObject;
}

export async function listStaffInvoices(
  client: QueryClient,
  context: StaffTenantContext,
  auctionId: string,
  pagination: { page: number; pageSize: number },
): Promise<StaffInvoicePage> {
  authorizeInvoiceRead(context);
  const result = await client.query<Record<string, unknown>>(
    `select id::text, auction_id::text, auction_registration_id::text, invoice_number,
            invoice_year, currency, auction_title_snapshot as auction_title, status,
            subtotal::text, buyer_premium_total::text, tax_total::text, total::text,
            approved_at, created_at, updated_at
       from invoices where tenant_id = $1 and auction_id = $2
       order by created_at desc, id desc limit $3 offset $4`,
    [
      context.tenantId,
      auctionId,
      pagination.pageSize + 1,
      (pagination.page - 1) * pagination.pageSize,
    ],
  );
  const hasMore = result.rows.length > pagination.pageSize;
  return {
    invoices: result.rows.slice(0, pagination.pageSize).map(invoiceSummary),
    page: pagination.page,
    pageSize: pagination.pageSize,
    hasMore,
  };
}

export async function getStaffInvoice(
  client: QueryClient,
  context: StaffTenantContext,
  auctionId: string,
  invoiceId: string,
): Promise<StaffInvoice> {
  authorizeInvoiceRead(context);
  const invoice = await client.query<Record<string, unknown>>(
    `select id::text, auction_id::text, auction_registration_id::text, invoice_number,
            invoice_year, currency, auction_title_snapshot as auction_title, status,
            subtotal::text, buyer_premium_total::text, tax_total::text, total::text,
            payment_terms_snapshot as payment_terms, invoice_footer_snapshot as invoice_footer,
            approved_at, created_at, updated_at
       from invoices where tenant_id = $1 and auction_id = $2 and id = $3`,
    [context.tenantId, auctionId, invoiceId],
  );
  if (!invoice.rowCount) throw new StaffInvoiceError('invoice_not_found', 404);
  const row = invoice.rows[0];
  const lines = await client.query<Record<string, unknown>>(
    `select line_number, lot_number_snapshot, lot_title_snapshot, currency,
            hammer_amount::text, buyer_premium_amount::text, tax_amount::text, line_total::text
       from invoice_lines where tenant_id = $1 and auction_id = $2 and invoice_id = $3
       order by line_number`,
    [context.tenantId, auctionId, invoiceId],
  );
  const outbox = await client.query<Record<string, unknown>>(
    `select status, sent_at, failed_at, retry_count from email_outbox
       where tenant_id = $1 and invoice_id = $2 and template_key in ('invoice_winner', 'winner_invoice')
       order by created_at desc limit 1`,
    [context.tenantId, invoiceId],
  );
  return {
    ...invoiceSummary(row),
    paymentTerms: String(row.payment_terms),
    invoiceFooter: row.invoice_footer as string | null,
    delivery: outbox.rowCount
      ? {
          status: deliveryStatus(String(outbox.rows[0].status)),
          outboxStatus: String(outbox.rows[0].status),
          sentAt: iso(outbox.rows[0].sent_at),
          failedAt: iso(outbox.rows[0].failed_at),
          retryCount: Number(outbox.rows[0].retry_count),
        }
      : null,
    lines: lines.rows.map((line) => ({
      lineNumber: Number(line.line_number),
      lotNumber: String(line.lot_number_snapshot),
      lotTitle: String(line.lot_title_snapshot),
      currency: String(line.currency),
      hammerAmount: String(line.hammer_amount),
      buyerPremiumAmount: String(line.buyer_premium_amount),
      taxAmount: String(line.tax_amount),
      lineTotal: String(line.line_total),
    })),
  };
}

function deliveryStatus(status: string): string {
  if (status === 'sent') return 'provider_accepted';
  if (status === 'bounced') return 'bounced';
  if (status === 'complained') return 'complained';
  if (status === 'failed') return 'failed';
  return 'queued';
}

export function renderInvoiceWinnerPreview(
  invoice: StaffInvoice,
  recipient = 'winner@example.invalid',
): { subject: string; htmlBody: string; textBody: string; to: string } {
  return renderInvoiceEmail(
    {
      invoiceNumber: invoice.invoiceNumber,
      auctionTitle: invoice.auctionTitle,
      currency: invoice.currency,
      total: invoice.total,
      paymentTerms: invoice.paymentTerms,
      invoiceFooter: invoice.invoiceFooter,
      lines: invoice.lines,
    },
    recipient,
  );
}

export function staffInvoiceErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffInvoiceError)
    return { body: errorResponse(error.code, requestId), statusCode: error.statusCode };
  const databaseError = error as { code?: string; message?: string };
  if (databaseError.code === 'P0002')
    return { body: errorResponse('invoice_not_found', requestId), statusCode: 404 };
  if (databaseError.code === '42501')
    return { body: errorResponse('staff_invoice_forbidden', requestId), statusCode: 403 };
  if (databaseError.code === '22023')
    return { body: errorResponse('invoice_invalid_request', requestId), statusCode: 400 };
  if (databaseError.code === 'P0001')
    return { body: errorResponse('invoice_invalid_state', requestId), statusCode: 409 };
  return { body: errorResponse('staff_invoice_error', requestId), statusCode: 500 };
}

export const staffInvoiceJson = (value: unknown): JsonObject => value as JsonObject;
function invoiceSummary(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    auctionId: String(row.auction_id),
    auctionRegistrationId: String(row.auction_registration_id),
    invoiceNumber: String(row.invoice_number),
    invoiceYear: Number(row.invoice_year),
    currency: String(row.currency),
    auctionTitle: String(row.auction_title),
    status: String(row.status),
    subtotal: String(row.subtotal),
    buyerPremiumTotal: String(row.buyer_premium_total),
    taxTotal: String(row.tax_total),
    total: String(row.total),
    approvedAt: iso(row.approved_at),
    createdAt: String(iso(row.created_at)),
    updatedAt: String(iso(row.updated_at)),
  };
}
function iso(value: unknown): string | null {
  return value instanceof Date ? value.toISOString() : value == null ? null : String(value);
}
