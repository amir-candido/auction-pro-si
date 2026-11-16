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

export type StaffLifecycleAction = 'publishAuction' | 'publishLot' | 'openAuction';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const lifecyclePath = new RegExp(
  `^/staff/tenants/(${uuid})/auctions/(${uuid})(?:/lots/(${uuid}))?/(publish|open)$`,
  'i',
);
const publishInput = z
  .object({ expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) })
  .strict();

export class StaffLifecycleError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode: number) {
    super(code);
    this.name = 'StaffLifecycleError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function staffLifecycleIdsFromPath(
  path: string,
  action: StaffLifecycleAction,
): { auctionId: string; lotId: string | null } | null {
  const match = lifecyclePath.exec(path);
  if (!match) return null;
  if (action === 'publishAuction' && (match[3] || match[4] !== 'publish')) return null;
  if (action === 'publishLot' && (!match[3] || match[4] !== 'publish')) return null;
  if (action === 'openAuction' && (match[3] || match[4] !== 'open')) return null;
  return { auctionId: match[2], lotId: match[3] || null };
}

export function parseStaffAuctionPublishInput(value: unknown): number {
  const parsed = publishInput.safeParse(value);
  if (!parsed.success) throw new StaffLifecycleError('auction_publication_invalid', 400);
  return parsed.data.expectedRevision;
}

export async function runStaffLifecycle(
  client: QueryClient,
  tenant: StaffTenantContext,
  action: StaffLifecycleAction,
  ids: { auctionId: string; lotId: string | null },
  expectedRevision?: number,
): Promise<JsonObject> {
  if (tenant.role !== 'account_owner' && tenant.role !== 'auction_manager') {
    throw new StaffLifecycleError('staff_lifecycle_forbidden', 403);
  }

  if (action === 'publishAuction') {
    const result = await client.query<{ result: JsonObject }>(
      'select publish_auction_with_settlement_configuration($1::uuid, $2::bigint) as result',
      [ids.auctionId, expectedRevision],
    );
    await client.query(
      `insert into audit_events
         (tenant_id, auction_id, actor_type, actor_user_id, action, before_state, after_state, request_id)
       values ($1, $2::uuid, 'staff_user', $3, 'auction.published',
               jsonb_build_object('status', 'draft'),
               jsonb_build_object('status', 'published'), $4)`,
      [tenant.tenantId, ids.auctionId, tenant.userId, tenant.requestId],
    );
    return result.rows[0].result;
  }

  const sql =
    action === 'publishLot'
      ? 'select publish_staff_lot($1::uuid, $2::uuid) as result'
      : 'select open_staff_auction($1::uuid) as result';
  const values = action === 'publishLot' ? [ids.auctionId, ids.lotId] : [ids.auctionId];
  const result = await client.query<{ result: JsonObject }>(sql, values);
  return result.rows[0].result;
}

export function staffLifecycleErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffLifecycleError) {
    return { body: errorResponse(error.code, requestId), statusCode: error.statusCode };
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (code === '42501')
      return { body: errorResponse('staff_lifecycle_forbidden', requestId), statusCode: 403 };
    if (code === 'P0002')
      return { body: errorResponse('staff_lifecycle_not_found', requestId), statusCode: 404 };
    if (code === 'P0001')
      return { body: errorResponse('staff_lifecycle_conflict', requestId), statusCode: 409 };
  }
  return { body: errorResponse('staff_lifecycle_error', requestId), statusCode: 500 };
}
