/* eslint-disable @typescript-eslint/no-unused-vars */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { URL } from 'node:url';
import {
  appEnvironment,
  environmentLabel,
  errorResponse,
  type ErrorResponse,
  type JsonObject,
  isLocalOrTestEnvironment,
  parseTenantSlug,
  requestIdFromHeader,
  requestLogFields,
  unhandledErrorCode,
} from '../../../packages/shared/src/index.ts';
import { authenticateBidder, bidderAuthErrorCode, bidderAuthErrorResponse } from './bidder-auth.ts';
import { apiDatabaseClient } from './db.ts';
import { publishBroadcastWakeups } from './broadcast-wakeup.ts';
import {
  bidPlacementErrorResponse,
  bidPlacementHttpStatus,
  bidPlacementIdsFromPath,
  BidPlacementInputError,
  parsePlaceBidInput,
  placeBid,
} from './bid-placement.ts';
import {
  acceptAuctionRegistrationTerms,
  auctionRegistrationAuctionIdFromPath,
  auctionRegistrationErrorResponse,
  auctionRegistrationJson,
  auctionRegistrationTermsAuctionIdFromPath,
  createAuctionRegistration,
  getAuctionRegistration,
} from './auction-registration.ts';
import {
  bidderReadinessAuctionIdFromPath,
  bidderReadinessErrorResponse,
  bidderReadinessJson,
  getBidderReadiness,
} from './bidder-readiness.ts';
import { resolveBidderUserContext, bidderIdentityErrorResponse } from './bidder-identity.ts';
import {
  bidderProfileErrorResponse,
  bidderProfileJson,
  createBidderProfile,
  parseCreateBidderProfileInput,
  setBidderTenantContext,
  BidderProfileInputError,
  getBidderProfile,
} from './bidder-profile.ts';
import {
  finalizeProofUploadCompletion,
  createProofUploadUrlRequest,
  parseProofUploadCompletionInput,
  parseProofUploadMetadataInput,
  proofUploadAuctionIdFromPath,
  proofUploadCompletionAuctionIdFromPath,
  proofUploadErrorResponse,
  proofUploadJson,
  proofUploadRequestJson,
  prepareProofUploadCompletion,
  ProofUploadInputError,
  verifyProofObject,
} from './bidder-proof-upload.ts';
import { checkDatabaseHealth, tenantTestRecordsForSlug } from './db.ts';
import {
  getPublicAuction,
  listPublicAuctions,
  publicAuctionErrorResponse,
  publicAuctionIdFromPath,
  publicAuctionJson,
  setPublicTenantContext,
} from './public-auctions.ts';
import {
  getPublicLot,
  listPublicLots,
  publicAuctionIdForLotsFromPath,
  publicLotErrorResponse,
  publicLotIdsFromPath,
  publicLotJson,
} from './public-lots.ts';
import {
  getLotState,
  lotStateErrorResponse,
  lotStateIdsFromPath,
  lotStateJson,
} from './lot-state.ts';
import {
  PublicTenantResolutionError,
  resolvePublicTenant,
  type PublicTenant,
} from './public-tenant.ts';
import { authenticateStaff, staffAuthErrorCode, staffAuthErrorResponse } from './staff-auth.ts';
import {
  listStaffAuditEvents,
  parseStaffAuditEventFilters,
  staffAuditEventErrorResponse,
  staffAuditEventJson,
  StaffAuditEventInputError,
} from './staff-audit-events.ts';
import {
  getStaffAuctionSummary,
  staffAuctionSummaryErrorResponse,
  staffAuctionSummaryIdsFromPath,
  staffAuctionSummaryJson,
} from './staff-auction-summary.ts';
import {
  getStaffDashboardSummary,
  staffDashboardSummaryErrorResponse,
  staffDashboardSummaryIdsFromPath,
  staffDashboardSummaryJson,
} from './staff-dashboard-summary.ts';
import {
  getStaffEmailOutboxDetail,
  getStaffEmailOutboxSummary,
  staffEmailOutboxDetailIdsFromPath,
  staffEmailOutboxDetailJson,
  staffEmailOutboxErrorResponse,
  staffEmailOutboxSummaryJson,
} from './staff-email-outbox.ts';
import {
  createStaffCsvExport,
  staffExportErrorResponse,
  staffExportRequestFromPath,
  StaffExportInputError,
} from './staff-exports.ts';
import {
  createStaffAuction,
  getStaffAuction,
  listStaffAuctions,
  parseCreateStaffAuctionInput,
  StaffAuctionInputError,
  staffAuctionErrorResponse,
  staffAuctionIdFromPath,
  staffAuctionJson,
} from './staff-auctions.ts';
import {
  getStaffBidAttempt,
  listStaffBidAttempts,
  parseStaffBidAttemptFilters,
  staffBidAttemptErrorResponse,
  staffBidAttemptIdFromPath,
  staffBidAttemptJson,
} from './staff-bid-attempts.ts';
import { resolveStaffUserContext, staffIdentityErrorResponse } from './staff-identity.ts';
import {
  authorizeStaffTenantContext,
  staffTenantContextErrorResponse,
  staffTenantIdFromPath,
} from './staff-tenant-context.ts';
import {
  createStaffLot,
  listStaffLots,
  parseCreateStaffLotInput,
  staffAuctionLotIdsFromPath,
  StaffLotInputError,
  staffLotErrorResponse,
  staffLotJson,
} from './staff-lots.ts';
import {
  bulkLotImportErrorCodeCounts,
  importStaffBulkLots,
  parseStaffBulkLotImportRequest,
  staffBulkLotImportErrorResponse,
  staffBulkLotImportIdsFromPath,
  staffBulkLotImportJson,
  recordStaffBulkLotImportAudit,
  StaffBulkLotImportInputError,
} from './staff-lot-import.ts';
import {
  createStaffProofViewUrl,
  getStaffProofUpload,
  listStaffProofUploads,
  parseStaffDepositReviewInput,
  reviewStaffDeposit,
  staffDepositReviewResultJson,
  staffDepositReviewUploadIdFromPath,
  staffProofReviewErrorResponse,
  staffProofUploadIdFromPath,
  staffProofUploadJson,
  staffProofViewUploadIdFromPath,
  staffProofViewUrlJson,
  StaffDepositReviewInputError,
} from './staff-proof-review.ts';
import {
  applyStaffRegistrationDecision,
  parseStaffRegistrationDecisionInput,
  staffRegistrationDecisionErrorResponse,
  staffRegistrationDecisionIdsFromPath,
  staffRegistrationDecisionResultJson,
  StaffRegistrationDecisionInputError,
} from './staff-registration-decisions.ts';
import {
  parseStaffRegistrationLimitInput,
  setStaffRegistrationLimit,
  staffRegistrationLimitErrorResponse,
  staffRegistrationLimitIdsFromPath,
  staffRegistrationLimitResultJson,
  StaffRegistrationLimitInputError,
} from './staff-registration-limits.ts';
import {
  getStaffReadinessRegistration,
  listStaffReadinessRegistrations,
  parseStaffReadinessFilters,
  staffReadinessAuctionIdFromPath,
  staffReadinessErrorResponse,
  staffReadinessIdsFromPath,
  staffReadinessRegistrationJson,
} from './staff-readiness.ts';
import { listStaffTenants } from './staff-tenants.ts';
import { createWebSocketConnectionTicket } from './websocket-ticket-service.ts';

import { routes } from './routes.ts';
import { matchRoute } from './http-router.ts';

export interface RequestContext {
  errorCode?: string;
  headers: IncomingHttpHeaders;
  method: string;
  path: string;
  query: URLSearchParams;
  requestId: string;
  routeTemplate?: string;
  startedAt: number;
  tenantId?: string;
}

export interface Route {
  method: string;
  path: string;
  handler: (
    context: RequestContext,
    response: ServerResponse,
    request: IncomingMessage,
  ) => Promise<void> | void;
}

export function log(fields: JsonObject): void {
  console.log(JSON.stringify(fields));
}

function requestIdFrom(request: IncomingMessage): string {
  return requestIdFromHeader(request.headers['x-request-id']);
}

export function writeJson(
  response: ServerResponse,
  statusCode: number,
  body: JsonObject | ErrorResponse,
  extraHeaders: Record<string, string> = {},
): void {
  response.writeHead(statusCode, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  response.end(JSON.stringify(body));
}

export function writeCsv(
  response: ServerResponse,
  statusCode: number,
  body: string,
  filename: string,
  truncated = false,
): void {
  response.writeHead(statusCode, {
    'cache-control': 'no-store',
    'content-disposition': `attachment; filename="${filename.replaceAll('"', '')}"`,
    'content-type': 'text/csv; charset=utf-8',
    'x-auctionpro-export-truncated': String(truncated),
  });
  response.end(body);
}

export function publicTenantJson(tenant: PublicTenant): JsonObject {
  return {
    tenantId: tenant.tenantId,
    slug: tenant.tenantSlug,
    companyName: tenant.companyName,
    publicDisplayName: tenant.publicDisplayName,
    publicBrandColor: tenant.publicBrandColor,
    publicAccentColor: tenant.publicAccentColor,
    hostname: tenant.hostname,
  };
}

export function hasClientTenantContext(query: URLSearchParams): boolean {
  return query.has('tenant_id') || query.has('tenantId') || query.has('tenantSlug');
}

export function hasClientBidderContext(query: URLSearchParams): boolean {
  return (
    hasClientTenantContext(query) ||
    query.has('bidder_profile_id') ||
    query.has('bidderProfileId') ||
    query.has('auction_registration_id') ||
    query.has('auctionRegistrationId') ||
    query.has('proof_upload_id') ||
    query.has('proofUploadId')
  );
}

export function hasClientBidderContextBody(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const body = value as Record<string, unknown>;

  return [
    'tenant_id',
    'tenantId',
    'tenantSlug',
    'bidder_profile_id',
    'bidderProfileId',
    'auction_registration_id',
    'auctionRegistrationId',
    'auction_id',
    'auctionId',
    'lot_id',
    'lotId',
    'proof_upload_id',
    'proofUploadId',
  ].some((key) => Object.prototype.hasOwnProperty.call(body, key));
}

export function hasAuthorizationHeader(headers: IncomingHttpHeaders): boolean {
  const header = headers.authorization;

  return Array.isArray(header) ? header.length > 0 : typeof header === 'string' && !!header.trim();
}

export const invalidOptionalBody = Symbol('invalid_optional_body');

export async function readOptionalRegistrationBody(
  context: RequestContext,
  response: ServerResponse,
  request: IncomingMessage,
): Promise<unknown | typeof invalidOptionalBody> {
  try {
    return await readOptionalJsonBody(request);
  } catch (error) {
    if (error instanceof JsonBodyTooLargeError) {
      context.errorCode = 'request_body_too_large';
      writeJson(response, 413, errorResponse('request_body_too_large', context.requestId));
      return invalidOptionalBody;
    }

    context.errorCode = 'invalid_request';
    writeJson(response, 400, errorResponse('invalid_request', context.requestId));
    return invalidOptionalBody;
  }
}

export function writeBidderProfileOrRegistrationError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const profileFailure = bidderProfileErrorResponse(error, context.requestId);

  if (profileFailure.statusCode !== 500 || profileFailure.body.error !== 'bidder_profile_error') {
    context.errorCode = profileFailure.body.error;
    writeJson(response, profileFailure.statusCode, profileFailure.body);
    return;
  }

  const registrationFailure = auctionRegistrationErrorResponse(error, context.requestId);
  context.errorCode = registrationFailure.body.error;
  writeJson(response, registrationFailure.statusCode, registrationFailure.body);
}

export function writeBidderProofUploadError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const profileFailure = bidderProfileErrorResponse(error, context.requestId);

  if (profileFailure.statusCode !== 500 || profileFailure.body.error !== 'bidder_profile_error') {
    context.errorCode = profileFailure.body.error;
    writeJson(response, profileFailure.statusCode, profileFailure.body);
    return;
  }

  const proofFailure = proofUploadErrorResponse(error, context.requestId);
  context.errorCode = proofFailure.body.error;
  writeJson(response, proofFailure.statusCode, proofFailure.body);
}

export function writeBidderReadinessRouteError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const profileFailure = bidderProfileErrorResponse(error, context.requestId);

  if (profileFailure.statusCode !== 500 || profileFailure.body.error !== 'bidder_profile_error') {
    context.errorCode = profileFailure.body.error;
    writeJson(response, profileFailure.statusCode, profileFailure.body);
    return;
  }

  const readinessFailure = bidderReadinessErrorResponse(error, context.requestId);
  context.errorCode = readinessFailure.body.error;
  writeJson(response, readinessFailure.statusCode, readinessFailure.body);
}

export function writeStaffProofReviewRouteError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

  if (
    tenantFailure.statusCode !== 500 ||
    tenantFailure.body.error !== 'staff_tenant_context_error'
  ) {
    context.errorCode = tenantFailure.body.error;
    writeJson(response, tenantFailure.statusCode, tenantFailure.body);
    return;
  }

  const proofFailure = staffProofReviewErrorResponse(error, context.requestId);
  context.errorCode = proofFailure.body.error;
  writeJson(response, proofFailure.statusCode, proofFailure.body);
}

export function writeStaffBidAttemptRouteError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

  if (
    tenantFailure.statusCode !== 500 ||
    tenantFailure.body.error !== 'staff_tenant_context_error'
  ) {
    context.errorCode = tenantFailure.body.error;
    writeJson(response, tenantFailure.statusCode, tenantFailure.body);
    return;
  }

  const bidAttemptFailure = staffBidAttemptErrorResponse(error, context.requestId);
  context.errorCode = bidAttemptFailure.body.error;
  writeJson(response, bidAttemptFailure.statusCode, bidAttemptFailure.body);
}

export function writeStaffRegistrationDecisionRouteError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

  if (
    tenantFailure.statusCode !== 500 ||
    tenantFailure.body.error !== 'staff_tenant_context_error'
  ) {
    context.errorCode = tenantFailure.body.error;
    writeJson(response, tenantFailure.statusCode, tenantFailure.body);
    return;
  }

  const decisionFailure = staffRegistrationDecisionErrorResponse(error, context.requestId);
  context.errorCode = decisionFailure.body.error;
  writeJson(response, decisionFailure.statusCode, decisionFailure.body);
}

export function writeStaffRegistrationLimitRouteError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

  if (
    tenantFailure.statusCode !== 500 ||
    tenantFailure.body.error !== 'staff_tenant_context_error'
  ) {
    context.errorCode = tenantFailure.body.error;
    writeJson(response, tenantFailure.statusCode, tenantFailure.body);
    return;
  }

  const limitFailure = staffRegistrationLimitErrorResponse(error, context.requestId);
  context.errorCode = limitFailure.body.error;
  writeJson(response, limitFailure.statusCode, limitFailure.body);
}

export function writeStaffReadinessRouteError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

  if (
    tenantFailure.statusCode !== 500 ||
    tenantFailure.body.error !== 'staff_tenant_context_error'
  ) {
    context.errorCode = tenantFailure.body.error;
    writeJson(response, tenantFailure.statusCode, tenantFailure.body);
    return;
  }

  const readinessFailure = staffReadinessErrorResponse(error, context.requestId);
  context.errorCode = readinessFailure.body.error;
  writeJson(response, readinessFailure.statusCode, readinessFailure.body);
}

export function writeBidderTenantOrIdentityError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  if (error instanceof PublicTenantResolutionError) {
    context.errorCode = error.code;
    writeJson(response, 404, errorResponse('not_found', context.requestId));
    return;
  }

  const identityFailure = bidderIdentityErrorResponse(error, context.requestId);

  if (
    identityFailure.statusCode !== 500 ||
    identityFailure.body.error !== 'bidder_identity_error'
  ) {
    context.errorCode = identityFailure.body.error;
    writeJson(response, identityFailure.statusCode, identityFailure.body);
    return;
  }

  context.errorCode = 'bidder_context_error';
  writeJson(response, 500, errorResponse('bidder_context_error', context.requestId));
}

export function writePublicTenantOrAuctionError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  if (error instanceof PublicTenantResolutionError) {
    context.errorCode = error.code;
    writeJson(response, 404, errorResponse('not_found', context.requestId));
    return;
  }

  const failure = publicAuctionErrorResponse(error, context.requestId);
  context.errorCode = failure.statusCode === 404 ? 'public_auction_not_found' : failure.body.error;
  writeJson(response, failure.statusCode, failure.body);
}

export function writePublicTenantAuctionOrLotError(
  error: unknown,
  context: RequestContext,
  response: ServerResponse,
): void {
  if (error instanceof PublicTenantResolutionError) {
    context.errorCode = error.code;
    writeJson(response, 404, errorResponse('not_found', context.requestId));
    return;
  }

  const lotFailure = publicLotErrorResponse(error, context.requestId);

  if (lotFailure.statusCode !== 500 || lotFailure.body.error !== 'public_lot_error') {
    context.errorCode =
      lotFailure.statusCode === 404 ? 'public_lot_not_found' : lotFailure.body.error;
    writeJson(response, lotFailure.statusCode, lotFailure.body);
    return;
  }

  const auctionFailure = publicAuctionErrorResponse(error, context.requestId);
  context.errorCode =
    auctionFailure.statusCode === 404 ? 'public_auction_not_found' : auctionFailure.body.error;
  writeJson(response, auctionFailure.statusCode, auctionFailure.body);
}

function routeFor(method: string, path: string): Route | undefined {
  return matchRoute(routes, method, path);
}
export function websocketTicketAuctionId(path: string): string | null {
  const match = /^\/auctions\/([^/]+)\/websocket-ticket$/.exec(path);
  return match ? match[1] : null;
}

export function staffWebsocketTicketAuctionId(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/auctions\/([^/]+)\/websocket-ticket$/.exec(path);
  return match ? match[1] : null;
}

export function websocketTicketSecret(): string {
  const secret = process.env.WEBSOCKET_TICKET_SECRET;
  if (!secret) throw new Error('websocket_ticket_secret_missing');
  return secret;
}

export function isLocalOrTest(): boolean {
  return isLocalOrTestEnvironment(appEnvironment());
}

export async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const requestId = requestIdFrom(request);
  const url = new URL(request.url || '/', 'http://localhost');
  const context: RequestContext = {
    headers: request.headers,
    method: request.method || 'GET',
    path: url.pathname,
    query: url.searchParams,
    requestId,
    startedAt: Date.now(),
  };

  try {
    const route = routeFor(context.method, context.path);

    if (!route) {
      writeJson(response, 404, errorResponse('not_found', requestId));
      logRequest(context, 404);
      return;
    }

    context.routeTemplate = route.path;
    await route.handler(context, response, request);
    logRequest(context, response.statusCode);
  } catch (error) {
    writeJson(response, 500, errorResponse('internal_error', requestId));
    logRequest(context, 500, error);
  }
}

const maxJsonBodyBytes = 64 * 1024;

export class JsonBodyTooLargeError extends Error {
  constructor() {
    super('request_body_too_large');
  }
}

export function jsonBodyFailureResponse(
  error: unknown,
  inputErrorResponse: (
    error: unknown,
    requestId: string,
  ) => { body: ErrorResponse; statusCode: number },
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof JsonBodyTooLargeError) {
    return {
      body: errorResponse('request_body_too_large', requestId),
      statusCode: 413,
    };
  }

  return inputErrorResponse(error, requestId);
}

export async function readJsonBody(
  request: IncomingMessage,
  inputError: () => Error,
): Promise<unknown> {
  const body = await readJsonBodyBuffer(request);

  if (!body) {
    throw inputError();
  }

  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw inputError();
  }
}

async function readOptionalJsonBody(request: IncomingMessage): Promise<unknown | null> {
  const body = await readJsonBodyBuffer(request);

  if (!body) {
    return null;
  }

  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new Error('invalid_json_body');
  }
}

async function readJsonBodyBuffer(request: IncomingMessage): Promise<Buffer | null> {
  const contentLength = request.headers['content-length'];
  const declaredLength = typeof contentLength === 'string' ? Number(contentLength) : NaN;

  if (Number.isFinite(declaredLength) && declaredLength > maxJsonBodyBytes) {
    request.resume();
    throw new JsonBodyTooLargeError();
  }

  const chunks: Buffer[] = [];
  let byteLength = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    byteLength += buffer.length;

    if (byteLength > maxJsonBodyBytes) {
      throw new JsonBodyTooLargeError();
    }

    chunks.push(buffer);
  }

  if (chunks.length === 0) {
    return null;
  }

  return Buffer.concat(chunks, byteLength);
}

export function bidPlacementFailureCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') {
    return undefined;
  }

  const record = body as Record<string, unknown>;

  if (typeof record.error === 'string') {
    return record.error;
  }

  if (typeof record.reason === 'string') {
    return record.reason;
  }

  return undefined;
}

export function isRetryableBidTransactionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const code = (error as { code?: unknown }).code;
  return code === '40001' || code === '40P01';
}

function logRequest(context: RequestContext, statusCode: number, error?: unknown): void {
  const latencyMs = Date.now() - context.startedAt;

  log(
    requestLogFields({
      request_id: context.requestId,
      environment: environmentLabel(),
      action: `${context.method} ${context.path}`,
      result: statusCode >= 500 ? 'error' : 'ok',
      status_code: statusCode,
      latency_ms: latencyMs,
      error_code: context.errorCode || (error ? unhandledErrorCode(error) : null),
      tenant_id: context.tenantId,
    }),
  );
  logRequestMetrics(context, statusCode, latencyMs, error);
}

function logRequestMetrics(
  context: RequestContext,
  statusCode: number,
  latencyMs: number,
  error?: unknown,
): void {
  const route = context.routeTemplate || 'unmatched';
  const errorCode = context.errorCode || (error ? unhandledErrorCode(error) : 'none') || 'none';

  log({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Service', 'Environment', 'Route']],
          Metrics: [
            { Name: 'api.request.count', Unit: 'Count' },
            { Name: 'api.request.latency_ms', Unit: 'Milliseconds' },
            { Name: 'api.4xx.count', Unit: 'Count' },
            { Name: 'api.5xx.count', Unit: 'Count' },
          ],
          Namespace: 'AuctionPro/API',
        },
      ],
      Timestamp: Date.now(),
    },
    Environment: environmentLabel(),
    Route: route,
    Service: 'api',
    'api.4xx.count': statusCode >= 400 && statusCode < 500 ? 1 : 0,
    'api.5xx.count': statusCode >= 500 ? 1 : 0,
    'api.request.count': 1,
    'api.request.latency_ms': latencyMs,
  });

  if (route === '/auctions/{auctionId}/lots/{lotId}/bids') {
    const rejected = statusCode >= 400 && statusCode < 500 ? 1 : 0;

    log({
      _aws: {
        CloudWatchMetrics: [
          {
            Dimensions: [
              ['Service', 'Environment', 'Route'],
              ['Service', 'Environment', 'Route', 'Reason'],
            ],
            Metrics: [
              { Name: 'bid.request.count', Unit: 'Count' },
              { Name: 'bid.request.latency_ms', Unit: 'Milliseconds' },
              { Name: 'bid.rejected.count', Unit: 'Count' },
            ],
            Namespace: 'AuctionPro/BidAPI',
          },
        ],
        Timestamp: Date.now(),
      },
      Environment: environmentLabel(),
      Reason: rejected ? errorCode : 'none',
      Route: route,
      Service: 'bid-api',
      'bid.rejected.count': rejected,
      'bid.request.count': 1,
      'bid.request.latency_ms': latencyMs,
    });
  }

  if (
    route === '/auctions/{auctionId}/registration/proof-upload-url' ||
    route === '/auctions/{auctionId}/registration/proof-upload-complete'
  ) {
    log({
      _aws: {
        CloudWatchMetrics: [
          {
            Dimensions: [['Service', 'Environment', 'Route']],
            Metrics: [{ Name: 'proof_upload.failed.count', Unit: 'Count' }],
            Namespace: 'AuctionPro/ProofUpload',
          },
        ],
        Timestamp: Date.now(),
      },
      Environment: environmentLabel(),
      Route: route,
      Service: 'proof-upload',
      'proof_upload.failed.count': statusCode >= 400 ? 1 : 0,
    });
  }

  if (
    route === '/staff/tenants/{tenantId}/settlement-defaults' ||
    route === '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-configuration'
  ) {
    logSettlementConfigurationMetrics({
      errorCode,
      latencyMs,
      operation: route.includes('settlement-defaults')
        ? 'tenant_defaults'
        : 'auction_configuration',
      statusCode,
      write: context.method === 'PUT',
    });
  }
}

export function logSettlementConfigurationMetrics(options: {
  errorCode: string;
  latencyMs: number;
  operation: 'tenant_defaults' | 'auction_configuration' | 'auction_initialization';
  resultMetricName?:
    | 'settlement_configuration.write.success.count'
    | 'settlement_configuration.write.conflict.count'
    | 'settlement_configuration.write.frozen_rejected.count'
    | 'settlement_configuration.publication_blocked_incomplete.count'
    | 'settlement_configuration.initialization.failed.count';
  statusCode: number;
  write: boolean;
}): void {
  const metricValues: JsonObject = {
    Environment: environmentLabel(),
    Operation: options.operation,
    'settlement_configuration.request.latency_ms': options.latencyMs,
  };
  const metrics = [{ Name: 'settlement_configuration.request.latency_ms', Unit: 'Milliseconds' }];

  const metricName =
    options.resultMetricName ||
    (options.write && options.statusCode === 200
      ? 'settlement_configuration.write.success.count'
      : options.write && options.statusCode === 409
        ? options.errorCode === 'settlement_configuration_frozen'
          ? 'settlement_configuration.write.frozen_rejected.count'
          : 'settlement_configuration.write.conflict.count'
        : options.errorCode === 'settlement_configuration_incomplete'
          ? 'settlement_configuration.publication_blocked_incomplete.count'
          : undefined);

  if (metricName) {
    metrics.push({ Name: metricName, Unit: 'Count' });
    metricValues[metricName] = 1;
  }

  log({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Environment', 'Operation']],
          Metrics: metrics,
          Namespace: 'AuctionPro/SettlementConfiguration',
        },
      ],
      Timestamp: Date.now(),
    },
    ...metricValues,
  });
}

export function logApiListenError(error: unknown, config: { host: string; port: number }): void {
  log(
    requestLogFields({
      environment: environmentLabel(),
      action: 'api.listen',
      result: 'error',
      host: config.host,
      port: config.port,
      error_code: unhandledErrorCode(error),
    }),
  );
}

export function logApiListenSuccess(
  config: { host: string; port: number },
  listeningPort: number,
): void {
  log(
    requestLogFields({
      environment: environmentLabel(),
      action: 'api.listen',
      result: 'ok',
      host: config.host,
      port: listeningPort,
      status_code: 200,
    }),
  );
}
