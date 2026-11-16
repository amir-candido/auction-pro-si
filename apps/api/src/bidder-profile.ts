import { z } from 'zod';
import type { QueryResult, QueryResultRow } from 'pg';
import {
  errorResponse,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { BidderUserContext } from './bidder-identity.ts';
import type { PublicTenant } from './public-tenant.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface BidderProfileRow {
  address: JsonObject | null;
  country: string | null;
  created_at: Date;
  email: string;
  first_name: string;
  id: string;
  last_name: string;
  phone: string | null;
  status: string;
  tenant_id: string;
  updated_at: Date;
}

export interface BidderProfile {
  address: JsonObject | null;
  bidderProfileId: string;
  country: string | null;
  createdAt: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  status: string;
  tenantId: string;
  updatedAt: string;
}

export interface CreateBidderProfileInput {
  address: JsonObject | null;
  country: string | null;
  firstName: string;
  lastName: string;
  phone: string | null;
}

export class BidderProfileInputError extends Error {
  readonly code = 'invalid_bidder_profile_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_bidder_profile_input');
    this.name = 'BidderProfileInputError';
  }
}

export class BidderProfileNotFoundError extends Error {
  readonly code = 'bidder_profile_not_found';
  readonly statusCode = 404;

  constructor() {
    super('bidder_profile_not_found');
    this.name = 'BidderProfileNotFoundError';
  }
}

const addressSchema = z
  .object({
    city: z.string().trim().max(100).optional(),
    country: z.string().trim().length(2).optional(),
    line1: z.string().trim().max(200).optional(),
    line2: z.string().trim().max(200).optional(),
    postalCode: z.string().trim().max(20).optional(),
    state: z.string().trim().max(100).optional(),
  })
  .strict();

const profileInputSchema = z.object({
  first_name: z.string().trim().min(1).max(200),
  last_name: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(1).max(100).nullable().optional(),
  country: z.string().trim().min(1).max(100).nullable().optional(),
  address: addressSchema.nullable().optional(),
});

export function parseCreateBidderProfileInput(value: unknown): CreateBidderProfileInput {
  const parsed = profileInputSchema.safeParse(value);

  if (!parsed.success) {
    throw new BidderProfileInputError();
  }

  return {
    address: parsed.data.address ? jsonObject(parsed.data.address) : null,
    country: parsed.data.country || null,
    firstName: parsed.data.first_name,
    lastName: parsed.data.last_name,
    phone: parsed.data.phone || null,
  };
}

export async function setBidderTenantContext(
  client: QueryClient,
  context: { requestId: string; tenantId: string; userId: string },
): Promise<void> {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'bidder', true),
      set_config('app.current_actor_user_id', $2, true),
      set_config('app.current_request_id', $3, true)
    `,
    [context.tenantId, context.userId, context.requestId],
  );
}

export async function createBidderProfile(
  client: QueryClient,
  tenant: PublicTenant,
  bidderUser: BidderUserContext,
  input: CreateBidderProfileInput,
): Promise<BidderProfile> {
  const insertResult = await client.query<BidderProfileRow>(
    `
    insert into bidder_profiles (
      tenant_id,
      user_id,
      first_name,
      last_name,
      email,
      phone,
      country,
      address
    )
    values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
    on conflict (tenant_id, user_id) do nothing
    returning
      id::text,
      tenant_id::text,
      first_name,
      last_name,
      email::text,
      phone,
      country,
      address,
      status,
      created_at,
      updated_at
    `,
    [
      tenant.tenantId,
      bidderUser.userId,
      input.firstName,
      input.lastName,
      bidderUser.email,
      input.phone,
      input.country,
      input.address ? JSON.stringify(input.address) : null,
    ],
  );

  if (insertResult.rowCount === 1) {
    return rowToBidderProfile(insertResult.rows[0]);
  }

  return getBidderProfile(client, tenant, bidderUser);
}

export async function getBidderProfile(
  client: QueryClient,
  tenant: PublicTenant,
  bidderUser: BidderUserContext,
): Promise<BidderProfile> {
  const result = await client.query<BidderProfileRow>(
    `
    select
      id::text,
      tenant_id::text,
      first_name,
      last_name,
      email::text,
      phone,
      country,
      address,
      status,
      created_at,
      updated_at
    from bidder_profiles
    where tenant_id = $1
      and user_id = $2
    `,
    [tenant.tenantId, bidderUser.userId],
  );

  if (result.rowCount !== 1) {
    throw new BidderProfileNotFoundError();
  }

  return rowToBidderProfile(result.rows[0]);
}

export function bidderProfileErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof BidderProfileInputError || error instanceof BidderProfileNotFoundError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('bidder_profile_error', requestId),
    statusCode: 500,
  };
}

export function bidderProfileJson(profile: BidderProfile): JsonObject {
  return {
    bidderProfileId: profile.bidderProfileId,
    tenantId: profile.tenantId,
    firstName: profile.firstName,
    lastName: profile.lastName,
    email: profile.email,
    phone: profile.phone,
    country: profile.country,
    address: profile.address,
    status: profile.status,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

function rowToBidderProfile(row: BidderProfileRow): BidderProfile {
  return {
    address: row.address,
    bidderProfileId: row.id,
    country: row.country,
    createdAt: row.created_at.toISOString(),
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    status: row.status,
    tenantId: row.tenant_id,
    updatedAt: row.updated_at.toISOString(),
  };
}

function jsonObject(value: Record<string, unknown>): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject;
}
