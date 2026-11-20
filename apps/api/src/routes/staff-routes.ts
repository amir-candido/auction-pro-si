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
} from '../../../../packages/shared/src/index.ts';
import {
  authenticateBidder,
  bidderAuthErrorCode,
  bidderAuthErrorResponse,
} from '../bidder-auth.ts';
import { apiDatabaseClient } from '../db.ts';
import { publishBroadcastWakeups } from '../broadcast-wakeup.ts';
import {
  bidPlacementErrorResponse,
  bidPlacementHttpStatus,
  bidPlacementIdsFromPath,
  BidPlacementInputError,
  parsePlaceBidInput,
  placeBid,
} from '../bid-placement.ts';
import {
  acceptAuctionRegistrationTerms,
  auctionRegistrationAuctionIdFromPath,
  auctionRegistrationErrorResponse,
  auctionRegistrationJson,
  auctionRegistrationTermsAuctionIdFromPath,
  createAuctionRegistration,
  getAuctionRegistration,
} from '../auction-registration.ts';
import {
  bidderReadinessAuctionIdFromPath,
  bidderReadinessErrorResponse,
  bidderReadinessJson,
  getBidderReadiness,
} from '../bidder-readiness.ts';
import { resolveBidderUserContext, bidderIdentityErrorResponse } from '../bidder-identity.ts';
import {
  bidderProfileErrorResponse,
  bidderProfileJson,
  createBidderProfile,
  parseCreateBidderProfileInput,
  setBidderTenantContext,
  BidderProfileInputError,
  getBidderProfile,
} from '../bidder-profile.ts';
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
} from '../bidder-proof-upload.ts';
import { checkDatabaseHealth, tenantTestRecordsForSlug } from '../db.ts';
import {
  getPublicAuction,
  listPublicAuctions,
  publicAuctionErrorResponse,
  publicAuctionIdFromPath,
  publicAuctionJson,
  setPublicTenantContext,
} from '../public-auctions.ts';
import {
  getPublicLot,
  listPublicLots,
  publicAuctionIdForLotsFromPath,
  publicLotErrorResponse,
  publicLotIdsFromPath,
  publicLotJson,
} from '../public-lots.ts';
import {
  getLotState,
  lotStateErrorResponse,
  lotStateIdsFromPath,
  lotStateJson,
} from '../lot-state.ts';
import {
  PublicTenantResolutionError,
  resolvePublicTenant,
  type PublicTenant,
} from '../public-tenant.ts';
import { authenticateStaff, staffAuthErrorCode, staffAuthErrorResponse } from '../staff-auth.ts';
import {
  listStaffAuditEvents,
  parseStaffAuditEventFilters,
  staffAuditEventErrorResponse,
  staffAuditEventJson,
  StaffAuditEventInputError,
} from '../staff-audit-events.ts';
import {
  getStaffAuctionSummary,
  staffAuctionSummaryErrorResponse,
  staffAuctionSummaryIdsFromPath,
  staffAuctionSummaryJson,
} from '../staff-auction-summary.ts';
import {
  getStaffDashboardSummary,
  staffDashboardSummaryErrorResponse,
  staffDashboardSummaryIdsFromPath,
  staffDashboardSummaryJson,
} from '../staff-dashboard-summary.ts';
import {
  getStaffEmailOutboxDetail,
  getStaffEmailOutboxSummary,
  staffEmailOutboxDetailIdsFromPath,
  staffEmailOutboxDetailJson,
  staffEmailOutboxErrorResponse,
  staffEmailOutboxSummaryJson,
} from '../staff-email-outbox.ts';
import {
  createStaffCsvExport,
  staffExportErrorResponse,
  staffExportRequestFromPath,
  StaffExportInputError,
} from '../staff-exports.ts';
import {
  createStaffAuction,
  getStaffAuction,
  listStaffAuctions,
  parseCreateStaffAuctionInput,
  StaffAuctionInputError,
  staffAuctionErrorResponse,
  staffAuctionIdFromPath,
  staffAuctionJson,
} from '../staff-auctions.ts';
import {
  parseStaffAuctionPublishInput,
  runStaffLifecycle,
  staffLifecycleErrorResponse,
  staffLifecycleIdsFromPath,
  StaffLifecycleError,
  type StaffLifecycleAction,
} from '../staff-auction-lifecycle.ts';
import {
  getStaffBidAttempt,
  listStaffBidAttempts,
  parseStaffBidAttemptFilters,
  staffBidAttemptErrorResponse,
  staffBidAttemptIdFromPath,
  staffBidAttemptJson,
} from '../staff-bid-attempts.ts';
import { resolveStaffUserContext, staffIdentityErrorResponse } from '../staff-identity.ts';
import {
  authorizeStaffTenantContext,
  StaffTenantContextError,
  staffTenantContextErrorResponse,
  staffTenantIdFromPath,
} from '../staff-tenant-context.ts';
import {
  createStaffLot,
  listStaffLots,
  parseCreateStaffLotInput,
  staffAuctionLotIdsFromPath,
  StaffLotInputError,
  staffLotErrorResponse,
  staffLotJson,
} from '../staff-lots.ts';
import {
  bulkLotImportErrorCodeCounts,
  importStaffBulkLots,
  parseStaffBulkLotImportRequest,
  staffBulkLotImportErrorResponse,
  staffBulkLotImportIdsFromPath,
  staffBulkLotImportJson,
  recordStaffBulkLotImportAudit,
  StaffBulkLotImportInputError,
} from '../staff-lot-import.ts';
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
} from '../staff-proof-review.ts';
import {
  applyStaffRegistrationDecision,
  parseStaffRegistrationDecisionInput,
  staffRegistrationDecisionErrorResponse,
  staffRegistrationDecisionIdsFromPath,
  staffRegistrationDecisionResultJson,
  StaffRegistrationDecisionInputError,
} from '../staff-registration-decisions.ts';
import {
  parseStaffRegistrationLimitInput,
  setStaffRegistrationLimit,
  staffRegistrationLimitErrorResponse,
  staffRegistrationLimitIdsFromPath,
  staffRegistrationLimitResultJson,
  StaffRegistrationLimitInputError,
} from '../staff-registration-limits.ts';
import {
  getStaffReadinessRegistration,
  listStaffReadinessRegistrations,
  parseStaffReadinessFilters,
  staffReadinessAuctionIdFromPath,
  staffReadinessErrorResponse,
  staffReadinessIdsFromPath,
  staffReadinessRegistrationJson,
} from '../staff-readiness.ts';
import { listStaffTenants } from '../staff-tenants.ts';
import {
  getStaffAuctionSettlementConfiguration,
  getStaffSettlementDefaults,
  parseStaffSettlementConfigurationInput,
  staffSettlementAuctionIdFromPath,
  staffSettlementConfigurationErrorResponse,
  updateStaffAuctionSettlementConfiguration,
  updateStaffSettlementDefaults,
  type AuctionSettlementConfiguration,
  type SettlementDefaults,
  StaffSettlementConfigurationError,
} from '../staff-settlement-configuration.ts';
import { createWebSocketConnectionTicket } from '../websocket-ticket-service.ts';
import {
  getSettlementJobStatus,
  getStaffInvoice,
  approveAllStaffInvoices,
  approveStaffInvoice,
  isInvoiceBulkApprovalPath,
  invoiceIdFromPath,
  invoiceRouteRequiresInvoiceId,
  invoiceMutationFromPath,
  listStaffInvoices,
  parseInvoiceVoidInput,
  parseInvoicePage,
  renderInvoiceWinnerPreview,
  StaffInvoiceError,
  staffInvoiceErrorResponse,
  staffInvoiceJson,
  auctionSettlementIdsFromPath,
  voidStaffInvoice,
} from '../staff-invoices.ts';

import {
  JsonBodyTooLargeError,
  bidPlacementFailureCode,
  hasAuthorizationHeader,
  hasClientBidderContext,
  hasClientBidderContextBody,
  hasClientTenantContext,
  invalidOptionalBody,
  isLocalOrTest,
  isRetryableBidTransactionError,
  jsonBodyFailureResponse,
  log,
  logSettlementConfigurationMetrics,
  publicTenantJson,
  readJsonBody,
  readOptionalRegistrationBody,
  writeCsv,
  writeStaffBidAttemptRouteError,
  staffWebsocketTicketAuctionId,
  websocketTicketAuctionId,
  websocketTicketSecret,
  writeBidderProofUploadError,
  writeBidderProfileOrRegistrationError,
  writeBidderReadinessRouteError,
  writeBidderTenantOrIdentityError,
  writeJson,
  writePublicTenantAuctionOrLotError,
  writePublicTenantOrAuctionError,
  writeStaffProofReviewRouteError,
  writeStaffReadinessRouteError,
  writeStaffRegistrationDecisionRouteError,
  writeStaffRegistrationLimitRouteError,
} from '../api-app.ts';
import type { Route } from '../api-app.ts';

function draftEditHandler(lotEdit: boolean): Route['handler'] {
  return async (context, response, request) => {
    let principal;
    try { principal = await authenticateStaff(context.headers); }
    catch (error) { const failure = staffAuthErrorResponse(error, context.requestId); writeJson(response, failure.statusCode, failure.body); return; }
    let staffUser;
    try { staffUser = await resolveStaffUserContext(principal); }
    catch (error) { const failure = staffIdentityErrorResponse(error, context.requestId); writeJson(response, failure.statusCode, failure.body); return; }
    const match = /^\/staff\/tenants\/([0-9a-f-]{36})\/auctions\/([0-9a-f-]{36})(?:\/lots\/([0-9a-f-]{36}))?$/i.exec(context.path);
    if (!match || Boolean(match[3]) !== lotEdit) { writeJson(response, 404, errorResponse('draft_edit_not_found', context.requestId)); return; }
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(request, () => new StaffAuctionInputError()) as Record<string, unknown>;
      if (!body || typeof body !== 'object' || typeof body.expectedVersion !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.expectedVersion)) throw new StaffAuctionInputError();
      if (lotEdit) parseCreateStaffLotInput(body); else parseCreateStaffAuctionInput(body);
    } catch { writeJson(response, 400, errorResponse('draft_edit_invalid', context.requestId)); return; }
    const client = await apiDatabaseClient();
    await client.connect();
    try {
      await client.query('begin');
      try {
        const tenant = await authorizeStaffTenantContext(staffUser, { client, requestId: context.requestId, selectedTenantId: match[1] });
        context.tenantId = tenant.tenantId;
        await client.query('select edit_staff_draft($1::uuid, $2::uuid, $3::uuid, $4::jsonb)', [match[2], match[3] || null, body.expectedVersion, JSON.stringify(body)]);
        await client.query('commit');
        writeJson(response, 200, { result: 'updated', requestId: context.requestId });
      } catch (error) {
        await client.query('rollback');
        const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);
        if (tenantFailure.statusCode !== 500) { writeJson(response, tenantFailure.statusCode, tenantFailure.body); return; }
        const code = typeof error === 'object' && error !== null && 'code' in error ? (error as {code?: string}).code : undefined;
        const status = code === '42501' ? 403 : code === 'P0002' ? 404 : code === 'P0001' || code === '23505' ? 409 : code?.startsWith('22') || code === '23514' ? 400 : 500;
        context.errorCode = 'draft_edit_' + (status === 409 ? 'conflict' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 400 ? 'invalid' : 'error');
        writeJson(response, status, errorResponse(context.errorCode, context.requestId));
      }
    } finally { await client.end(); }
  };
}

function staffLifecycleHandler(action: StaffLifecycleAction): Route['handler'] {
  return async (context, response, request) => {
    let principal;
    try {
      principal = await authenticateStaff(context.headers);
    } catch (error) {
      const failure = staffAuthErrorResponse(error, context.requestId);
      context.errorCode = staffAuthErrorCode(error);
      writeJson(response, failure.statusCode, failure.body);
      return;
    }

    let staffUser;
    try {
      staffUser = await resolveStaffUserContext(principal);
    } catch (error) {
      const failure = staffIdentityErrorResponse(error, context.requestId);
      context.errorCode = failure.body.error;
      writeJson(response, failure.statusCode, failure.body);
      return;
    }

    const ids = staffLifecycleIdsFromPath(context.path, action);
    if (!ids) {
      context.errorCode = 'staff_lifecycle_not_found';
      writeJson(response, 404, errorResponse('staff_lifecycle_not_found', context.requestId));
      return;
    }

    let expectedRevision: number | undefined;
    if (action === 'publishAuction') {
      try {
        expectedRevision = parseStaffAuctionPublishInput(
          await readJsonBody(
            request,
            () => new StaffLifecycleError('auction_publication_invalid', 400),
          ),
        );
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          staffLifecycleErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }
    }

    const client = await apiDatabaseClient();
    await client.connect();
    try {
      await client.query('begin');
      try {
        const tenant = await authorizeStaffTenantContext(staffUser, {
          client,
          requestId: context.requestId,
          selectedTenantId: staffTenantIdFromPath(context.path),
        });
        context.tenantId = tenant.tenantId;
        const result = await runStaffLifecycle(client, tenant, action, ids, expectedRevision);
        await client.query('commit');
        writeJson(response, 200, { result, requestId: context.requestId });
      } catch (error) {
        await client.query('rollback');
        const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);
        const failure =
          tenantFailure.statusCode !== 500
            ? tenantFailure
            : staffLifecycleErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
      }
    } finally {
      await client.end();
    }
  };
}

function staffSettlementRouteHandler(options: {
  auction: boolean;
  write: boolean;
}): Route['handler'] {
  return async (context, response, request) => {
    let principal;

    try {
      principal = await authenticateStaff(context.headers);
    } catch (error) {
      const failure = staffAuthErrorResponse(error, context.requestId);
      context.errorCode = staffAuthErrorCode(error);
      writeJson(response, failure.statusCode, failure.body);
      return;
    }

    let staffUser;

    try {
      staffUser = await resolveStaffUserContext(principal);
    } catch (error) {
      const failure = staffIdentityErrorResponse(error, context.requestId);
      context.errorCode = failure.body.error;
      writeJson(response, failure.statusCode, failure.body);
      return;
    }

    let input;
    if (options.write) {
      try {
        input = parseStaffSettlementConfigurationInput(
          await readJsonBody(
            request,
            () => new StaffSettlementConfigurationError('settlement_configuration_invalid', 400),
          ),
        );
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          staffSettlementConfigurationErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }
    }

    const auctionId = options.auction ? staffSettlementAuctionIdFromPath(context.path) : null;
    const client = await apiDatabaseClient();
    await client.connect();

    try {
      await client.query('begin');
      try {
        const tenantContext = await authorizeStaffTenantContext(staffUser, {
          client,
          requestId: context.requestId,
          selectedTenantId: staffTenantIdFromPath(context.path),
        });
        context.tenantId = tenantContext.tenantId;
        const value = options.auction
          ? options.write
            ? await updateStaffAuctionSettlementConfiguration(
                client,
                tenantContext,
                auctionId,
                input!,
              )
            : await getStaffAuctionSettlementConfiguration(client, tenantContext, auctionId)
          : options.write
            ? await updateStaffSettlementDefaults(client, tenantContext, input!)
            : await getStaffSettlementDefaults(client, tenantContext);

        await client.query('commit');
        const auctionValue = options.auction ? (value as AuctionSettlementConfiguration) : null;
        const defaultsValue = options.auction ? null : (value as SettlementDefaults | null);
        const body = options.auction
          ? { settlementConfiguration: value, requestId: context.requestId }
          : { settlementDefaults: value, requestId: context.requestId };
        log({
          action: options.auction
            ? 'auction.settlement_configuration'
            : 'tenant.settlement_defaults',
          auctionId,
          environment: environmentLabel(),
          frozen: auctionValue ? auctionValue.frozenAt !== null : false,
          isReady: auctionValue ? auctionValue.isReady : false,
          requestId: context.requestId,
          result: 'success',
          revision: auctionValue?.revision || defaultsValue?.revision || 0,
          statusCode: 200,
          tenantId: tenantContext.tenantId,
        });
        writeJson(response, 200, body as unknown as JsonObject);
      } catch (error) {
        await client.query('rollback');
        const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);
        if (
          tenantFailure.statusCode !== 500 ||
          tenantFailure.body.error !== 'staff_tenant_context_error'
        ) {
          context.errorCode = tenantFailure.body.error;
          writeJson(response, tenantFailure.statusCode, tenantFailure.body);
          return;
        }
        const failure = staffSettlementConfigurationErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
      }
    } finally {
      await client.end();
    }
  };
}

function staffInvoiceRouteHandler(
  kind: 'job' | 'list' | 'detail' | 'preview' | 'approve' | 'approveAll' | 'void',
): Route['handler'] {
  return async (context, response, request) => {
    let principal;
    try {
      principal = await authenticateStaff(context.headers);
    } catch (error) {
      const failure = staffAuthErrorResponse(error, context.requestId);
      context.errorCode = staffAuthErrorCode(error);
      writeJson(response, failure.statusCode, failure.body);
      return;
    }
    let staffUser;
    try {
      staffUser = await resolveStaffUserContext(principal);
    } catch (error) {
      const failure = staffIdentityErrorResponse(error, context.requestId);
      context.errorCode = failure.body.error;
      writeJson(response, failure.statusCode, failure.body);
      return;
    }
    const auctionId = auctionSettlementIdsFromPath(context.path);
    const mutation = invoiceMutationFromPath(context.path);
    const invoiceId =
      kind === 'approve' || kind === 'void'
        ? (mutation?.invoiceId ?? null)
        : invoiceIdFromPath(context.path);
    if (!auctionId || (invoiceRouteRequiresInvoiceId(kind) && !invoiceId)) {
      writeJson(
        response,
        404,
        errorResponse(
          kind === 'job' ? 'settlement_not_found' : 'invoice_not_found',
          context.requestId,
        ),
      );
      return;
    }
    if ((kind === 'approve' || kind === 'void') && mutation?.action !== kind) {
      writeJson(response, 404, errorResponse('invoice_not_found', context.requestId));
      return;
    }
    if (kind === 'approveAll' && !isInvoiceBulkApprovalPath(context.path)) {
      writeJson(response, 404, errorResponse('invoice_not_found', context.requestId));
      return;
    }
    const client = await apiDatabaseClient();
    await client.connect();
    try {
      await client.query('begin');
      try {
        const tenantContext = await authorizeStaffTenantContext(staffUser, {
          client,
          requestId: context.requestId,
          selectedTenantId: staffTenantIdFromPath(context.path),
        });
        context.tenantId = tenantContext.tenantId;
        let body: JsonObject;
        if (kind === 'job') body = await getSettlementJobStatus(client, tenantContext, auctionId);
        else if (kind === 'list')
          body = {
            ...(await listStaffInvoices(
              client,
              tenantContext,
              auctionId,
              parseInvoicePage(context.query),
            )),
          } as unknown as JsonObject;
        else if (kind === 'approve')
          body = await approveStaffInvoice(client, tenantContext, auctionId, invoiceId!);
        else if (kind === 'approveAll')
          body = await approveAllStaffInvoices(client, tenantContext, auctionId);
        else if (kind === 'void') {
          const input = parseInvoiceVoidInput(
            await readJsonBody(
              request,
              () => new StaffInvoiceError('invoice_void_reason_required', 400),
            ),
          );
          body = await voidStaffInvoice(client, tenantContext, auctionId, invoiceId!, input.reason);
        } else {
          const invoice = await getStaffInvoice(client, tenantContext, auctionId, invoiceId!);
          body =
            kind === 'preview'
              ? { preview: renderInvoiceWinnerPreview(invoice), invoice: staffInvoiceJson(invoice) }
              : { invoice: staffInvoiceJson(invoice) };
        }
        await client.query('commit');
        writeJson(response, 200, { ...body, requestId: context.requestId });
      } catch (error) {
        await client.query('rollback');
        const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);
        if (
          tenantFailure.statusCode !== 500 ||
          tenantFailure.body.error !== 'staff_tenant_context_error'
        ) {
          context.errorCode = tenantFailure.body.error;
          writeJson(response, tenantFailure.statusCode, tenantFailure.body);
          return;
        }
        const failure = jsonBodyFailureResponse(
          error,
          staffInvoiceErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
      }
    } finally {
      await client.end();
    }
  };
}

export const staffRoutes: Route[] = [
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-job',
    handler: staffInvoiceRouteHandler('job'),
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-invoices',
    handler: staffInvoiceRouteHandler('list'),
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-invoices/{invoiceId}',
    handler: staffInvoiceRouteHandler('detail'),
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-invoices/{invoiceId}/preview',
    handler: staffInvoiceRouteHandler('preview'),
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-invoices/{invoiceId}/approve',
    handler: staffInvoiceRouteHandler('approve'),
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-invoices/approve-all',
    handler: staffInvoiceRouteHandler('approveAll'),
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-invoices/{invoiceId}/void',
    handler: staffInvoiceRouteHandler('void'),
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/settlement-defaults',
    handler: staffSettlementRouteHandler({ auction: false, write: false }),
  },
  {
    method: 'PUT',
    path: '/staff/tenants/{tenantId}/settlement-defaults',
    handler: staffSettlementRouteHandler({ auction: false, write: true }),
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-configuration',
    handler: staffSettlementRouteHandler({ auction: true, write: false }),
  },
  {
    method: 'PUT',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/settlement-configuration',
    handler: staffSettlementRouteHandler({ auction: true, write: true }),
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/websocket-ticket',
    handler: async (context, response) => {
      try {
        const principal = await authenticateStaff(context.headers);
        const staffUser = await resolveStaffUserContext(principal);
        const client = await apiDatabaseClient();
        await client.connect();
        try {
          await client.query('begin');
          try {
            const tenant = await authorizeStaffTenantContext(staffUser, {
              client,
              requestId: context.requestId,
              selectedTenantId: staffTenantIdFromPath(context.path),
            });
            const auctionId = staffWebsocketTicketAuctionId(context.path);
            if (!auctionId) throw new Error('websocket_ticket_auction_invalid');
            const auction = await getStaffAuction(client, tenant, auctionId);
            await client.query('commit');
            writeJson(response, 201, {
              ...createWebSocketConnectionTicket({
                actorType: 'staff_user',
                actorUserId: staffUser.userId,
                auctionId: auction.auctionId,
                secret: websocketTicketSecret(),
                tenantId: tenant.tenantId,
              }),
              request_id: context.requestId,
            });
          } catch (error) {
            await client.query('rollback');
            const failure = staffTenantContextErrorResponse(error, context.requestId);
            writeJson(response, failure.statusCode, failure.body);
          }
        } finally {
          await client.end();
        }
      } catch (error) {
        const failure =
          error instanceof Error && error.name === 'StaffIdentityError'
            ? staffIdentityErrorResponse(error, context.requestId)
            : staffAuthErrorResponse(error, context.requestId);
        writeJson(response, failure.statusCode, failure.body);
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/registrations/readiness',
    handler: async (context, response) => {
      let filters;

      try {
        filters = parseStaffReadinessFilters(context.query);
      } catch (error) {
        const failure = staffReadinessErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const registrations = await listStaffReadinessRegistrations(
            client,
            tenantContext,
            staffReadinessAuctionIdFromPath(context.path),
            filters,
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            registrations: registrations.map(staffReadinessRegistrationJson),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffReadinessRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/registrations/{registrationId}/readiness',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const registration = await getStaffReadinessRegistration(
            client,
            tenantContext,
            staffReadinessIdsFromPath(context.path),
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            registration: staffReadinessRegistrationJson(registration),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffReadinessRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/bid-attempts',
    handler: async (context, response) => {
      let filters;

      try {
        filters = parseStaffBidAttemptFilters(context.query);
      } catch (error) {
        const failure = staffBidAttemptErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const bidAttempts = await listStaffBidAttempts(client, tenantContext, filters);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            bidAttempts: bidAttempts.map(staffBidAttemptJson),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffBidAttemptRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/bid-attempts/{bidAttemptId}',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const bidAttempt = await getStaffBidAttempt(
            client,
            tenantContext,
            staffBidAttemptIdFromPath(context.path),
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            bidAttempt: staffBidAttemptJson(bidAttempt),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffBidAttemptRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/proof-uploads',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const proofUploads = await listStaffProofUploads(client, tenantContext);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            proofUploads: proofUploads.map(staffProofUploadJson),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffProofReviewRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/proof-uploads/{proofUploadId}',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const proofUpload = await getStaffProofUpload(
            client,
            tenantContext,
            staffProofUploadIdFromPath(context.path),
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            proofUpload: staffProofUploadJson(proofUpload),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffProofReviewRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/registrations/{registrationId}/winning-lot-limit',
    handler: async (context, response, request) => {
      let body;

      try {
        body = await readJsonBody(request, () => new StaffRegistrationLimitInputError());
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          staffRegistrationLimitErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let input;

      try {
        input = parseStaffRegistrationLimitInput(body);
      } catch (error) {
        const failure = staffRegistrationLimitErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const result = await setStaffRegistrationLimit(
            client,
            tenantContext,
            staffRegistrationLimitIdsFromPath(context.path),
            input,
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            limit: staffRegistrationLimitResultJson(result),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffRegistrationLimitRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/registrations/{registrationId}/decision',
    handler: async (context, response, request) => {
      let body;

      try {
        body = await readJsonBody(request, () => new StaffRegistrationDecisionInputError());
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          staffRegistrationDecisionErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let input;

      try {
        input = parseStaffRegistrationDecisionInput(body);
      } catch (error) {
        const failure = staffRegistrationDecisionErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const result = await applyStaffRegistrationDecision(
            client,
            tenantContext,
            staffRegistrationDecisionIdsFromPath(context.path),
            input,
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            decision: staffRegistrationDecisionResultJson(result),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffRegistrationDecisionRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/proof-uploads/{proofUploadId}/view-url',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const viewUrl = await createStaffProofViewUrl(
            client,
            tenantContext,
            staffProofViewUploadIdFromPath(context.path),
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            proofView: staffProofViewUrlJson(viewUrl),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffProofReviewRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/proof-uploads/{proofUploadId}/deposit-review',
    handler: async (context, response, request) => {
      let body;

      try {
        body = await readJsonBody(request, () => new StaffDepositReviewInputError());
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          staffProofReviewErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let input;

      try {
        input = parseStaffDepositReviewInput(body);
      } catch (error) {
        const failure = staffProofReviewErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const result = await reviewStaffDeposit(
            client,
            tenantContext,
            staffDepositReviewUploadIdFromPath(context.path),
            input,
          );

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            review: staffDepositReviewResultJson(result),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeStaffProofReviewRouteError(error, context, response);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/me',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      try {
        const staffUser = await resolveStaffUserContext(principal);

        writeJson(response, 200, {
          user: {
            id: staffUser.userId,
            email: staffUser.email,
            firstName: staffUser.firstName,
            lastName: staffUser.lastName,
            status: staffUser.status,
          },
          identityKind: staffUser.identityKind,
          requestId: context.requestId,
        });
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      try {
        const tenants = await listStaffTenants(staffUser, { requestId: context.requestId });

        writeJson(response, 200, {
          tenants: tenants.map((tenant) => ({
            tenantId: tenant.tenantId,
            slug: tenant.slug,
            companyName: tenant.companyName,
            membershipId: tenant.membershipId,
            role: tenant.role,
          })),
          requestId: context.requestId,
        });
      } catch {
        context.errorCode = 'staff_tenants_error';
        writeJson(response, 500, errorResponse('staff_tenants_error', context.requestId));
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/access-check',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });

          await client.query('commit');
          writeJson(response, 200, {
            status: 'ok',
            tenantId: tenantContext.tenantId,
            membershipId: tenantContext.membershipId,
            role: tenantContext.role,
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const failure = staffTenantContextErrorResponse(error, context.requestId);
          context.errorCode = failure.body.error;
          writeJson(response, failure.statusCode, failure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  { method: 'PUT', path: '/staff/tenants/{tenantId}/auctions/{auctionId}', handler: draftEditHandler(false) },
  { method: 'PUT', path: '/staff/tenants/{tenantId}/auctions/{auctionId}/lots/{lotId}', handler: draftEditHandler(true) },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions',
    handler: async (context, response, request) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let input;

      try {
        input = parseCreateStaffAuctionInput(
          await readJsonBody(request, () => new StaffAuctionInputError()),
        );
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          staffAuctionErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          context.tenantId = tenantContext.tenantId;
          if (tenantContext.role !== 'account_owner' && tenantContext.role !== 'auction_manager') {
            throw new StaffTenantContextError('staff_auction_create_forbidden');
          }
          const auction = await createStaffAuction(client, tenantContext, input);

          await client.query('commit');
          writeJson(response, 201, {
            auction: staffAuctionJson(auction),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const auctionFailure = staffAuctionErrorResponse(error, context.requestId);
          context.errorCode = auctionFailure.body.error;
          logSettlementConfigurationMetrics({
            errorCode: auctionFailure.body.error,
            latencyMs: Date.now() - context.startedAt,
            operation: 'auction_initialization',
            resultMetricName: 'settlement_configuration.initialization.failed.count',
            statusCode: auctionFailure.statusCode,
            write: false,
          });
          writeJson(response, auctionFailure.statusCode, auctionFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/publish',
    handler: staffLifecycleHandler('publishAuction'),
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/lots/{lotId}/publish',
    handler: staffLifecycleHandler('publishLot'),
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/open',
    handler: staffLifecycleHandler('openAuction'),
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const auctions = await listStaffAuctions(client, tenantContext);

          await client.query('commit');
          writeJson(response, 200, {
            auctions: auctions.map(staffAuctionJson),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const failure = staffTenantContextErrorResponse(error, context.requestId);
          context.errorCode = failure.body.error;
          writeJson(response, failure.statusCode, failure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const auctionId = staffAuctionIdFromPath(context.path);

      if (!auctionId) {
        context.errorCode = 'auction_not_found';
        writeJson(response, 404, errorResponse('auction_not_found', context.requestId));
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const auction = await getStaffAuction(client, tenantContext, auctionId);

          await client.query('commit');
          writeJson(response, 200, {
            auction: staffAuctionJson(auction),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const auctionFailure = staffAuctionErrorResponse(error, context.requestId);
          context.errorCode = auctionFailure.body.error;
          writeJson(response, auctionFailure.statusCode, auctionFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/summary',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const pathIds = staffAuctionSummaryIdsFromPath(context.path);

      if (!pathIds) {
        writeJson(response, 404, errorResponse('auction_not_found', context.requestId));
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const summary = await getStaffAuctionSummary(client, tenantContext, pathIds);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            summary: staffAuctionSummaryJson(summary),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const summaryFailure = staffAuctionSummaryErrorResponse(error, context.requestId);
          context.errorCode = summaryFailure.body.error;
          writeJson(response, summaryFailure.statusCode, summaryFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/dashboard-summary',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const pathIds = staffDashboardSummaryIdsFromPath(context.path);

      if (!pathIds) {
        writeJson(response, 404, errorResponse('auction_not_found', context.requestId));
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const dashboardSummary = await getStaffDashboardSummary(client, tenantContext, pathIds);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            dashboardSummary: staffDashboardSummaryJson(dashboardSummary),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const dashboardFailure = staffDashboardSummaryErrorResponse(error, context.requestId);
          context.errorCode = dashboardFailure.body.error;
          writeJson(response, dashboardFailure.statusCode, dashboardFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/exports/{exportType}',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let exportRequest;

      try {
        exportRequest = staffExportRequestFromPath(context.path, context.query);
      } catch (error) {
        if (error instanceof StaffExportInputError) {
          const failure = staffExportErrorResponse(error, context.requestId);
          context.errorCode = failure.body.error;
          writeJson(response, failure.statusCode, failure.body);
          return;
        }

        throw error;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const csvExport = await createStaffCsvExport(client, tenantContext, exportRequest);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeCsv(response, 200, csvExport.body, csvExport.filename, csvExport.truncated);
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const exportFailure = staffExportErrorResponse(error, context.requestId);
          context.errorCode = exportFailure.body.error;
          writeJson(response, exportFailure.statusCode, exportFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/audit-events',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let filters;

      try {
        filters = parseStaffAuditEventFilters(context.query);
      } catch (error) {
        if (error instanceof StaffAuditEventInputError) {
          const failure = staffAuditEventErrorResponse(error, context.requestId);
          context.errorCode = failure.body.error;
          writeJson(response, failure.statusCode, failure.body);
          return;
        }

        throw error;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const auditList = await listStaffAuditEvents(client, tenantContext, filters);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            auditEvents: auditList.auditEvents.map(staffAuditEventJson),
            pagination: auditList.pagination,
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const auditFailure = staffAuditEventErrorResponse(error, context.requestId);
          context.errorCode = auditFailure.body.error;
          writeJson(response, auditFailure.statusCode, auditFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/email-outbox/failures',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const emailSummary = await getStaffEmailOutboxSummary(client, tenantContext);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            emailSummary: staffEmailOutboxSummaryJson(emailSummary),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const emailFailure = staffEmailOutboxErrorResponse(error, context.requestId);
          context.errorCode = emailFailure.body.error;
          writeJson(response, emailFailure.statusCode, emailFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/email-outbox/failures/{emailOutboxId}',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const pathIds = staffEmailOutboxDetailIdsFromPath(context.path);

      if (!pathIds) {
        writeJson(response, 404, errorResponse('email_outbox_not_found', context.requestId));
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: staffTenantIdFromPath(context.path),
          });
          const email = await getStaffEmailOutboxDetail(client, tenantContext, pathIds);

          context.tenantId = tenantContext.tenantId;
          await client.query('commit');
          writeJson(response, 200, {
            email: staffEmailOutboxDetailJson(email),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const emailFailure = staffEmailOutboxErrorResponse(error, context.requestId);
          context.errorCode = emailFailure.body.error;
          writeJson(response, emailFailure.statusCode, emailFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/lots',
    handler: async (context, response, request) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const pathIds = staffAuctionLotIdsFromPath(context.path);

      if (!pathIds) {
        context.errorCode = 'auction_not_found';
        writeJson(response, 404, errorResponse('auction_not_found', context.requestId));
        return;
      }

      let input;

      try {
        input = parseCreateStaffLotInput(
          await readJsonBody(request, () => new StaffLotInputError()),
        );
      } catch (error) {
        const failure = jsonBodyFailureResponse(error, staffLotErrorResponse, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: pathIds.tenantId,
          });
          const lot = await createStaffLot(client, tenantContext, pathIds.auctionId, input);

          await client.query('commit');
          writeJson(response, 201, {
            lot: staffLotJson(lot),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const lotFailure = staffLotErrorResponse(error, context.requestId);
          context.errorCode = lotFailure.body.error;
          writeJson(response, lotFailure.statusCode, lotFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/lots/bulk-import',
    handler: async (context, response, request) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const pathIds = staffBulkLotImportIdsFromPath(context.path);

      if (!pathIds) {
        context.errorCode = 'auction_not_found';
        writeJson(response, 404, errorResponse('auction_not_found', context.requestId));
        return;
      }

      let input;

      try {
        input = parseStaffBulkLotImportRequest(
          await readJsonBody(request, () => new StaffBulkLotImportInputError()),
        );
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          staffBulkLotImportErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: pathIds.tenantId,
          });
          const result = await importStaffBulkLots(client, tenantContext, pathIds.auctionId, input);

          if (result.errors.length > 0) {
            await client.query('rollback');
            await client.query('begin');
            const auditTenantContext = await authorizeStaffTenantContext(staffUser, {
              client,
              requestId: context.requestId,
              selectedTenantId: pathIds.tenantId,
            });
            const errorCodeCounts = bulkLotImportErrorCodeCounts(result.errors);
            await recordStaffBulkLotImportAudit(
              client,
              auditTenantContext,
              pathIds.auctionId,
              'lot.bulk_import_requested',
              { createdCount: 0, errorCodeCounts, rowCount: result.rowCount },
            );
            await recordStaffBulkLotImportAudit(
              client,
              auditTenantContext,
              pathIds.auctionId,
              'lot.bulk_import_failed',
              { createdCount: 0, errorCodeCounts, rowCount: result.rowCount },
            );
            await client.query('commit');
            log({
              action: 'bulk_lot_import',
              auction_id: pathIds.auctionId,
              error_code_counts: errorCodeCounts,
              request_id: context.requestId,
              result: 'rejected',
              row_count: result.rowCount,
              tenant_id: auditTenantContext.tenantId,
            });
            context.errorCode = 'bulk_lot_import_invalid';
            writeJson(response, 422, {
              import: staffBulkLotImportJson(result),
              requestId: context.requestId,
            });
            return;
          }

          await client.query('commit');
          log({
            action: 'bulk_lot_import',
            auction_id: pathIds.auctionId,
            created_count: result.rowCount,
            request_id: context.requestId,
            result: input.mode === 'import' ? 'completed' : 'validated',
            row_count: result.rowCount,
            tenant_id: tenantContext.tenantId,
          });
          writeJson(response, input.mode === 'import' ? 201 : 200, {
            import: staffBulkLotImportJson(result),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const lotFailure = staffLotErrorResponse(error, context.requestId);

          if (lotFailure.statusCode !== 500 || lotFailure.body.error !== 'staff_lot_error') {
            context.errorCode = lotFailure.body.error;
            writeJson(response, lotFailure.statusCode, lotFailure.body);
            return;
          }

          const importFailure = staffBulkLotImportErrorResponse(error, context.requestId);
          context.errorCode = importFailure.body.error;
          writeJson(response, importFailure.statusCode, importFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/staff/tenants/{tenantId}/auctions/{auctionId}/lots',
    handler: async (context, response) => {
      let principal;

      try {
        principal = await authenticateStaff(context.headers);
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let staffUser;

      try {
        staffUser = await resolveStaffUserContext(principal);
      } catch (error) {
        const failure = staffIdentityErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const pathIds = staffAuctionLotIdsFromPath(context.path);

      if (!pathIds) {
        context.errorCode = 'auction_not_found';
        writeJson(response, 404, errorResponse('auction_not_found', context.requestId));
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        await client.query('begin');

        try {
          const tenantContext = await authorizeStaffTenantContext(staffUser, {
            client,
            requestId: context.requestId,
            selectedTenantId: pathIds.tenantId,
          });
          const lots = await listStaffLots(client, tenantContext, pathIds.auctionId);

          await client.query('commit');
          writeJson(response, 200, {
            lots: lots.map(staffLotJson),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const tenantFailure = staffTenantContextErrorResponse(error, context.requestId);

          if (
            tenantFailure.statusCode !== 500 ||
            tenantFailure.body.error !== 'staff_tenant_context_error'
          ) {
            context.errorCode = tenantFailure.body.error;
            writeJson(response, tenantFailure.statusCode, tenantFailure.body);
            return;
          }

          const lotFailure = staffLotErrorResponse(error, context.requestId);
          context.errorCode = lotFailure.body.error;
          writeJson(response, lotFailure.statusCode, lotFailure.body);
        }
      } finally {
        await client.end();
      }
    },
  },
];
