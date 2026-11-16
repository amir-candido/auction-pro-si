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
import { createWebSocketConnectionTicket } from '../websocket-ticket-service.ts';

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
export const systemRoutes: Route[] = [
  {
    method: 'GET',
    path: '/health',
    handler: (context, response) => {
      writeJson(response, 200, {
        status: 'ok',
        request_id: context.requestId,
      });
    },
  },
  {
    method: 'GET',
    path: '/debug/db-health',
    handler: async (context, response) => {
      if (!isLocalOrTest()) {
        writeJson(response, 404, errorResponse('not_found', context.requestId));
        return;
      }

      try {
        const database = await checkDatabaseHealth();

        writeJson(response, 200, {
          status: 'ok',
          database: 'connected',
          current_user: database.currentUser,
          current_database: database.currentDatabase,
          request_id: context.requestId,
        });
      } catch {
        writeJson(response, 503, errorResponse('database_unavailable', context.requestId));
      }
    },
  },
  {
    method: 'GET',
    path: '/debug/tenant-test',
    handler: async (context, response) => {
      if (!isLocalOrTest()) {
        writeJson(response, 404, errorResponse('not_found', context.requestId));
        return;
      }

      if (context.query.has('tenant_id') || context.query.has('tenantId')) {
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      const tenantSlug = parseTenantSlug(context.query.get('tenantSlug'));

      if (!tenantSlug) {
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      try {
        const tenantRecords = await tenantTestRecordsForSlug(tenantSlug, context.requestId);

        if (!tenantRecords) {
          writeJson(response, 404, errorResponse('not_found', context.requestId));
          return;
        }

        writeJson(response, 200, {
          tenant_slug: tenantRecords.tenantSlug,
          records: tenantRecords.records.map((record) => ({
            id: record.id,
            label: record.label,
          })),
          request_id: context.requestId,
        });
      } catch {
        writeJson(response, 503, errorResponse('database_unavailable', context.requestId));
      }
    },
  },
  {
    method: 'GET',
    path: '/debug/staff-auth',
    handler: async (context, response) => {
      if (!isLocalOrTest()) {
        writeJson(response, 404, errorResponse('not_found', context.requestId));
        return;
      }

      try {
        const principal = await authenticateStaff(context.headers);

        writeJson(response, 200, {
          authenticated: true,
          principal: {
            client_id: principal.clientId,
            cognito_sub: principal.cognitoSub,
            email: principal.email || null,
            provider: principal.provider,
            token_use: principal.tokenUse,
            user_pool_id: principal.userPoolId,
            username: principal.username || null,
          },
          request_id: context.requestId,
        });
      } catch (error) {
        const failure = staffAuthErrorResponse(error, context.requestId);
        context.errorCode = staffAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
      }
    },
  },
];
