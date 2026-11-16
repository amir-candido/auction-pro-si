import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { BidderProfile } from './bidder-profile.ts';
import type { PublicTenant } from './public-tenant.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface AuctionRegistrationRow {
  accepted_terms_at: Date | null;
  auction_id: string;
  bidder_profile_id: string;
  created_at: Date;
  deposit_status: string;
  id: string;
  proof_status: string;
  readiness_status: string;
  registration_status: string;
  tenant_id: string;
  updated_at: Date;
}

interface RegistrableAuctionRow {
  id: string;
  status: string;
  title: string;
}

export interface AuctionRegistration {
  acceptedTermsAt: string | null;
  auctionId: string;
  auctionRegistrationId: string;
  bidderProfileId: string;
  createdAt: string;
  depositStatus: string;
  proofStatus: string;
  readinessStatus: string;
  registrationStatus: string;
  tenantId: string;
  updatedAt: string;
}

export class AuctionRegistrationNotFoundError extends Error {
  readonly code = 'auction_registration_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_registration_not_found');
    this.name = 'AuctionRegistrationNotFoundError';
  }
}

export class RegistrableAuctionNotFoundError extends Error {
  readonly code = 'auction_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_not_found');
    this.name = 'RegistrableAuctionNotFoundError';
  }
}

export class BidderProfileInactiveError extends Error {
  readonly code = 'bidder_profile_inactive';
  readonly statusCode = 403;

  constructor() {
    super('bidder_profile_inactive');
    this.name = 'BidderProfileInactiveError';
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function auctionRegistrationAuctionIdFromPath(path: string): string | null {
  const match = /^\/auctions\/([^/]+)\/registration$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function auctionRegistrationTermsAuctionIdFromPath(path: string): string | null {
  const match = /^\/auctions\/([^/]+)\/registration\/accept-terms$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export async function createAuctionRegistration(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
  requestId: string,
): Promise<AuctionRegistration> {
  ensureActiveBidderProfile(profile);
  const auction = await getRegistrableAuction(client, tenant, auctionId);
  const insertResult = await client.query<AuctionRegistrationRow>(
    `
    insert into auction_registrations (
      tenant_id,
      auction_id,
      bidder_profile_id,
      user_id
    )
    select $1, $2, $3, bp.user_id
    from bidder_profiles bp
    where bp.tenant_id = $1
      and bp.id = $3
      and bp.status = 'active'
    on conflict (tenant_id, auction_id, bidder_profile_id) do nothing
    returning
      id::text,
      tenant_id::text,
      auction_id::text,
      bidder_profile_id::text,
      registration_status,
      accepted_terms_at,
      proof_status,
      deposit_status,
      readiness_status,
      created_at,
      updated_at
    `,
    [tenant.tenantId, auction.id, profile.bidderProfileId],
  );

  if (insertResult.rowCount === 1) {
    const registration = rowToAuctionRegistration(insertResult.rows[0]);

    await insertAuditEvent(client, {
      action: 'bidder.registered',
      afterState: {
        auction_id: registration.auctionId,
        auction_registration_id: registration.auctionRegistrationId,
        bidder_profile_id: registration.bidderProfileId,
        registration_status: registration.registrationStatus,
      },
      auctionId: registration.auctionId,
      bidderProfileId: registration.bidderProfileId,
      registrationId: registration.auctionRegistrationId,
      requestId,
      tenantId: tenant.tenantId,
    });

    return registration;
  }

  return getAuctionRegistration(client, tenant, profile, auction.id);
}

export async function getAuctionRegistration(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
): Promise<AuctionRegistration> {
  ensureActiveBidderProfile(profile);
  const auction = await getRegistrableAuction(client, tenant, auctionId);
  const result = await client.query<AuctionRegistrationRow>(
    `
    select
      id::text,
      tenant_id::text,
      auction_id::text,
      bidder_profile_id::text,
      registration_status,
      accepted_terms_at,
      proof_status,
      deposit_status,
      readiness_status,
      created_at,
      updated_at
    from auction_registrations
    where tenant_id = $1
      and auction_id = $2
      and bidder_profile_id = $3
    `,
    [tenant.tenantId, auction.id, profile.bidderProfileId],
  );

  if (result.rowCount !== 1) {
    throw new AuctionRegistrationNotFoundError();
  }

  return rowToAuctionRegistration(result.rows[0]);
}

export async function acceptAuctionRegistrationTerms(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
  requestId: string,
): Promise<AuctionRegistration> {
  ensureActiveBidderProfile(profile);
  const auction = await getRegistrableAuction(client, tenant, auctionId);
  const result = await client.query<AuctionRegistrationRow>(
    `
    update auction_registrations
    set accepted_terms_at = now()
    where tenant_id = $1
      and auction_id = $2
      and bidder_profile_id = $3
      and accepted_terms_at is null
    returning
      id::text,
      tenant_id::text,
      auction_id::text,
      bidder_profile_id::text,
      registration_status,
      accepted_terms_at,
      proof_status,
      deposit_status,
      readiness_status,
      created_at,
      updated_at
    `,
    [tenant.tenantId, auction.id, profile.bidderProfileId],
  );

  if (result.rowCount === 1) {
    const registration = rowToAuctionRegistration(result.rows[0]);

    await insertAuditEvent(client, {
      action: 'bidder.terms_accepted',
      afterState: {
        accepted_terms_at: registration.acceptedTermsAt,
        auction_id: registration.auctionId,
        auction_registration_id: registration.auctionRegistrationId,
        bidder_profile_id: registration.bidderProfileId,
      },
      auctionId: registration.auctionId,
      bidderProfileId: registration.bidderProfileId,
      registrationId: registration.auctionRegistrationId,
      requestId,
      tenantId: tenant.tenantId,
    });

    return registration;
  }

  return getAuctionRegistration(client, tenant, profile, auction.id);
}

export function auctionRegistrationErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof AuctionRegistrationNotFoundError ||
    error instanceof RegistrableAuctionNotFoundError ||
    error instanceof BidderProfileInactiveError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('auction_registration_error', requestId),
    statusCode: 500,
  };
}

export function auctionRegistrationJson(registration: AuctionRegistration): JsonObject {
  return {
    auctionRegistrationId: registration.auctionRegistrationId,
    auctionId: registration.auctionId,
    bidderProfileId: registration.bidderProfileId,
    tenantId: registration.tenantId,
    registrationStatus: registration.registrationStatus,
    acceptedTermsAt: registration.acceptedTermsAt,
    proofStatus: registration.proofStatus,
    depositStatus: registration.depositStatus,
    readinessStatus: registration.readinessStatus,
    createdAt: registration.createdAt,
    updatedAt: registration.updatedAt,
  };
}

function ensureActiveBidderProfile(profile: BidderProfile): void {
  if (profile.status !== 'active') {
    throw new BidderProfileInactiveError();
  }
}

async function getRegistrableAuction(
  client: QueryClient,
  tenant: PublicTenant,
  auctionId: string | null,
): Promise<RegistrableAuctionRow> {
  if (!auctionId) {
    throw new RegistrableAuctionNotFoundError();
  }

  const result = await client.query<RegistrableAuctionRow>(
    `
    select id::text, title, status
    from auctions
    where tenant_id = $1
      and id = $2
      and status in ('published', 'open')
    `,
    [tenant.tenantId, auctionId],
  );

  if (result.rowCount !== 1) {
    throw new RegistrableAuctionNotFoundError();
  }

  return result.rows[0];
}

async function insertAuditEvent(
  client: QueryClient,
  event: {
    action: string;
    afterState: JsonObject;
    auctionId: string;
    bidderProfileId: string;
    registrationId: string;
    requestId: string;
    tenantId: string;
  },
): Promise<void> {
  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      bidder_profile_id,
      auction_registration_id,
      actor_type,
      actor_user_id,
      action,
      after_state,
      request_id
    )
    values (
      $1,
      $2,
      $3,
      $4,
      'bidder',
      nullif(current_setting('app.current_actor_user_id', true), '')::uuid,
      $5,
      $6::jsonb,
      $7
    )
    `,
    [
      event.tenantId,
      event.auctionId,
      event.bidderProfileId,
      event.registrationId,
      event.action,
      JSON.stringify(event.afterState),
      event.requestId,
    ],
  );
}

function rowToAuctionRegistration(row: AuctionRegistrationRow): AuctionRegistration {
  return {
    acceptedTermsAt: row.accepted_terms_at ? row.accepted_terms_at.toISOString() : null,
    auctionId: row.auction_id,
    auctionRegistrationId: row.id,
    bidderProfileId: row.bidder_profile_id,
    createdAt: row.created_at.toISOString(),
    depositStatus: row.deposit_status,
    proofStatus: row.proof_status,
    readinessStatus: row.readiness_status,
    registrationStatus: row.registration_status,
    tenantId: row.tenant_id,
    updatedAt: row.updated_at.toISOString(),
  };
}
