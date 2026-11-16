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
export const bidderRoutes: Route[] = [
  {
    method: 'POST',
    path: '/auctions/{auctionId}/websocket-ticket',
    handler: async (context, response) => {
      if (hasClientBidderContext(context.query)) {
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }
      try {
        const principal = await authenticateBidder(context.headers);
        const client = await apiDatabaseClient();
        await client.connect();
        try {
          const tenant = await resolvePublicTenant({ client, headers: context.headers });
          context.tenantId = tenant.tenantId;
          const bidderUser = await resolveBidderUserContext(principal, { client });
          await client.query('begin');
          try {
            await setBidderTenantContext(client, {
              requestId: context.requestId,
              tenantId: tenant.tenantId,
              userId: bidderUser.userId,
            });
            const profile = await getBidderProfile(client, tenant, bidderUser);
            const registration = await getAuctionRegistration(
              client,
              tenant,
              profile,
              websocketTicketAuctionId(context.path),
            );
            if (registration.registrationStatus !== 'approved') {
              await client.query('rollback');
              writeJson(
                response,
                403,
                errorResponse('websocket_subscription_forbidden', context.requestId),
              );
              return;
            }
            await client.query('commit');
            writeJson(response, 201, {
              ...createWebSocketConnectionTicket({
                actorType: 'bidder',
                actorUserId: bidderUser.userId,
                auctionId: registration.auctionId,
                secret: websocketTicketSecret(),
                tenantId: tenant.tenantId,
              }),
              request_id: context.requestId,
            });
          } catch (error) {
            await client.query('rollback');
            writeBidderProfileOrRegistrationError(error, context, response);
          }
        } finally {
          await client.end();
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      }
    },
  },
  {
    method: 'POST',
    path: '/bidder/profile',
    handler: async (context, response, request) => {
      if (hasClientBidderContext(context.query)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let body;

      try {
        body = await readJsonBody(request, () => new BidderProfileInputError());
      } catch (error) {
        const failure = jsonBodyFailureResponse(
          error,
          bidderProfileErrorResponse,
          context.requestId,
        );
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      if (hasClientBidderContextBody(body)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let input;

      try {
        input = parseCreateBidderProfileInput(body);
      } catch (error) {
        const failure = bidderProfileErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await createBidderProfile(client, tenant, bidderUser, input);

          await client.query('commit');
          writeJson(response, 201, {
            profile: bidderProfileJson(profile),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const failure = bidderProfileErrorResponse(error, context.requestId);
          context.errorCode = failure.body.error;
          writeJson(response, failure.statusCode, failure.body);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/bidder/profile',
    handler: async (context, response) => {
      if (hasClientBidderContext(context.query)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);

          await client.query('commit');
          writeJson(response, 200, {
            profile: bidderProfileJson(profile),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          const failure = bidderProfileErrorResponse(error, context.requestId);
          context.errorCode = failure.body.error;
          writeJson(response, failure.statusCode, failure.body);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/auctions/{auctionId}/registration',
    handler: async (context, response, request) => {
      const body = await readOptionalRegistrationBody(context, response, request);

      if (body === invalidOptionalBody) {
        return;
      }

      if (hasClientBidderContext(context.query) || hasClientBidderContextBody(body)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);
          const registration = await createAuctionRegistration(
            client,
            tenant,
            profile,
            auctionRegistrationAuctionIdFromPath(context.path),
            context.requestId,
          );

          await client.query('commit');
          writeJson(response, 201, {
            registration: auctionRegistrationJson(registration),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeBidderProfileOrRegistrationError(error, context, response);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/auctions/{auctionId}/registration',
    handler: async (context, response) => {
      if (hasClientBidderContext(context.query)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);
          const registration = await getAuctionRegistration(
            client,
            tenant,
            profile,
            auctionRegistrationAuctionIdFromPath(context.path),
          );

          await client.query('commit');
          writeJson(response, 200, {
            registration: auctionRegistrationJson(registration),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeBidderProfileOrRegistrationError(error, context, response);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/auctions/{auctionId}/registration/accept-terms',
    handler: async (context, response, request) => {
      const body = await readOptionalRegistrationBody(context, response, request);

      if (body === invalidOptionalBody) {
        return;
      }

      if (hasClientBidderContext(context.query) || hasClientBidderContextBody(body)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);
          const registration = await acceptAuctionRegistrationTerms(
            client,
            tenant,
            profile,
            auctionRegistrationTermsAuctionIdFromPath(context.path),
            context.requestId,
          );

          await client.query('commit');
          writeJson(response, 200, {
            registration: auctionRegistrationJson(registration),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeBidderProfileOrRegistrationError(error, context, response);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/auctions/{auctionId}/registration/proof-upload-url',
    handler: async (context, response, request) => {
      let body;

      try {
        body = await readJsonBody(request, () => new ProofUploadInputError());
      } catch (error) {
        const failure = jsonBodyFailureResponse(error, proofUploadErrorResponse, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      if (hasClientBidderContext(context.query) || hasClientBidderContextBody(body)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let input;

      try {
        input = parseProofUploadMetadataInput(body);
      } catch (error) {
        const failure = proofUploadErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);
          const uploadRequest = await createProofUploadUrlRequest(
            client,
            tenant,
            profile,
            proofUploadAuctionIdFromPath(context.path),
            input,
          );

          await client.query('commit');
          writeJson(response, 200, {
            upload: proofUploadRequestJson(uploadRequest),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeBidderProofUploadError(error, context, response);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/auctions/{auctionId}/registration/proof-upload-complete',
    handler: async (context, response, request) => {
      let body;

      try {
        body = await readJsonBody(request, () => new ProofUploadInputError());
      } catch (error) {
        const failure = jsonBodyFailureResponse(error, proofUploadErrorResponse, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      if (hasClientBidderContext(context.query) || hasClientBidderContextBody(body)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let input;

      try {
        input = parseProofUploadCompletionInput(body);
      } catch (error) {
        const failure = proofUploadErrorResponse(error, context.requestId);
        context.errorCode = failure.body.error;
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let preparation;
      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);
          preparation = await prepareProofUploadCompletion(
            client,
            tenant,
            profile,
            proofUploadCompletionAuctionIdFromPath(context.path),
            input,
          );
          await client.query('commit');
        } catch (error) {
          await client.query('rollback');
          writeBidderProofUploadError(error, context, response);
          return;
        }

        if (preparation.status === 'completed') {
          writeJson(response, 201, {
            proofUpload: proofUploadJson(preparation.proof),
            requestId: context.requestId,
          });
          return;
        }

        try {
          await verifyProofObject(preparation.intent);
        } catch (error) {
          writeBidderProofUploadError(error, context, response);
          return;
        }

        try {
          await client.query('begin');
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);
          const proof = await finalizeProofUploadCompletion(
            client,
            tenant,
            profile,
            proofUploadCompletionAuctionIdFromPath(context.path),
            input,
            context.requestId,
          );
          await client.query('commit');
          writeJson(response, 201, {
            proofUpload: proofUploadJson(proof),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeBidderProofUploadError(error, context, response);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/auctions/{auctionId}/registration/readiness',
    handler: async (context, response) => {
      if (hasClientBidderContext(context.query)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        await client.query('begin');

        try {
          await setBidderTenantContext(client, {
            requestId: context.requestId,
            tenantId: tenant.tenantId,
            userId: bidderUser.userId,
          });
          const profile = await getBidderProfile(client, tenant, bidderUser);
          const readiness = await getBidderReadiness(
            client,
            tenant,
            profile,
            bidderReadinessAuctionIdFromPath(context.path),
          );

          await client.query('commit');
          writeJson(response, 200, {
            readiness: bidderReadinessJson(readiness),
            requestId: context.requestId,
          });
        } catch (error) {
          await client.query('rollback');
          writeBidderReadinessRouteError(error, context, response);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'POST',
    path: '/auctions/{auctionId}/lots/{lotId}/bids',
    handler: async (context, response, request) => {
      let ids;

      try {
        ids = bidPlacementIdsFromPath(context.path);
      } catch (error) {
        const failure = bidPlacementErrorResponse(error, context.requestId);
        context.errorCode = bidPlacementFailureCode(failure.body);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let body;

      try {
        body = await readJsonBody(request, () => new BidPlacementInputError());
      } catch (error) {
        if (error instanceof JsonBodyTooLargeError) {
          context.errorCode = 'request_body_too_large';
          writeJson(response, 413, errorResponse('request_body_too_large', context.requestId));
          return;
        }

        const failure = bidPlacementErrorResponse(error, context.requestId);
        context.errorCode = bidPlacementFailureCode(failure.body);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      if (hasClientBidderContext(context.query) || hasClientBidderContextBody(body)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      let input;

      try {
        input = parsePlaceBidInput(body);
      } catch (error) {
        const failure = bidPlacementErrorResponse(error, context.requestId);
        context.errorCode = bidPlacementFailureCode(failure.body);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      let principal;

      try {
        principal = await authenticateBidder(context.headers);
      } catch (error) {
        const failure = bidderAuthErrorResponse(error, context.requestId);
        context.errorCode = bidderAuthErrorCode(error);
        writeJson(response, failure.statusCode, failure.body);
        return;
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = await resolveBidderUserContext(principal, { client });

        try {
          let result;

          for (let attempt = 0; attempt < 2; attempt += 1) {
            await client.query('begin');

            try {
              await setBidderTenantContext(client, {
                requestId: context.requestId,
                tenantId: tenant.tenantId,
                userId: bidderUser.userId,
              });
              result = await placeBid(client, bidderUser, ids, input, {
                ipAddress: request.socket?.remoteAddress || null,
                requestId: context.requestId,
                userAgent: Array.isArray(context.headers['user-agent'])
                  ? context.headers['user-agent'][0] || null
                  : context.headers['user-agent'] || null,
              });
              if (
                isLocalOrTest() &&
                context.headers['x-auctionpro-test-force-bid-rollback'] === 'true'
              ) {
                throw new Error('forced_bid_rollback');
              }
              await client.query('commit');
              await publishBroadcastWakeups(
                result?.broadcastOutboxIds,
                context.requestId,
                (entry) => log(entry as JsonObject),
              );
              break;
            } catch (error) {
              await client.query('rollback');
              if (attempt === 0 && isRetryableBidTransactionError(error)) {
                log({
                  action: 'bid_placement.transaction_retry',
                  auction_id: ids.auctionId,
                  environment: environmentLabel(),
                  lot_id: ids.lotId,
                  request_id: context.requestId,
                  result: 'retrying',
                  tenant_id: context.tenantId,
                });
                continue;
              }
              throw error;
            }
          }

          const statusCode = bidPlacementHttpStatus(result!);
          context.errorCode =
            result!.status === 'rejected' && typeof result!.reason === 'string'
              ? result!.reason
              : undefined;
          writeJson(response, statusCode, { ...result!, requestId: context.requestId });
        } catch (error) {
          log({
            request_id: context.requestId,
            environment: environmentLabel(),
            action: 'bid_placement.transaction',
            result: 'error',
            error_code: unhandledErrorCode(error),
            error_message: error instanceof Error ? error.message.slice(0, 300) : 'unknown',
            tenant_id: context.tenantId,
            auction_id: ids.auctionId,
            lot_id: ids.lotId,
          });
          const failure = bidPlacementErrorResponse(error, context.requestId);
          context.errorCode = bidPlacementFailureCode(failure.body);
          writeJson(response, failure.statusCode, failure.body);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
  {
    method: 'GET',
    path: '/auctions/{auctionId}/lots/{lotId}/state',
    handler: async (context, response) => {
      if (hasClientBidderContext(context.query)) {
        context.errorCode = 'invalid_bidder_context';
        writeJson(response, 400, errorResponse('invalid_request', context.requestId));
        return;
      }

      const ids = lotStateIdsFromPath(context.path);

      if (!ids) {
        writeJson(response, 404, errorResponse('not_found', context.requestId));
        return;
      }

      let principal;

      if (hasAuthorizationHeader(context.headers)) {
        try {
          principal = await authenticateBidder(context.headers);
        } catch (error) {
          const failure = bidderAuthErrorResponse(error, context.requestId);
          context.errorCode = bidderAuthErrorCode(error);
          writeJson(response, failure.statusCode, failure.body);
          return;
        }
      }

      const client = await apiDatabaseClient();
      await client.connect();

      try {
        const tenant = await resolvePublicTenant({
          client,
          headers: context.headers,
        });
        context.tenantId = tenant.tenantId;

        const bidderUser = principal
          ? await resolveBidderUserContext(principal, { client })
          : undefined;

        await client.query('begin');

        try {
          if (bidderUser) {
            await setBidderTenantContext(client, {
              requestId: context.requestId,
              tenantId: tenant.tenantId,
              userId: bidderUser.userId,
            });
          } else {
            await setPublicTenantContext(client, tenant, context.requestId);
          }

          const lotState = await getLotState(client, tenant, ids, bidderUser);

          await client.query('commit');
          writeJson(
            response,
            200,
            {
              lotState: lotStateJson(lotState),
              requestId: context.requestId,
            },
            {
              pragma: 'no-cache',
            },
          );
        } catch (error) {
          await client.query('rollback');
          const failure = lotStateErrorResponse(error, context.requestId);
          context.errorCode = failure.body.error;
          writeJson(response, failure.statusCode, failure.body);
        }
      } catch (error) {
        writeBidderTenantOrIdentityError(error, context, response);
      } finally {
        await client.end();
      }
    },
  },
];
