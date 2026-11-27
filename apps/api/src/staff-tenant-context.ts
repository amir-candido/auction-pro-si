import { type QueryResult, type QueryResultRow } from 'pg';
import { errorResponse, type ErrorResponse } from '../../../packages/shared/src/index.ts';
import type { StaffUserContext } from './staff-identity.ts';

type StaffMembershipRole =
  'account_owner' | 'auction_manager' | 'finance_staff' | 'support_operator';

interface StaffTenantRow {
  company_name: string;
  membership_id: string | null;
  membership_status: string | null;
  role: StaffMembershipRole | null;
  slug: string;
  tenant_id: string;
  tenant_status: string;
  user_status: string | null;
}

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface StaffTenantContext {
  companyName: string;
  membershipId: string;
  requestId: string;
  role: StaffMembershipRole;
  slug: string;
  tenantId: string;
  userId: string;
}

export interface AuthorizeStaffTenantOptions {
  client: QueryClient;
  requestId: string;
  selectedTenantId?: string | null;
}

export class StaffTenantContextError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode = 403) {
    super(code);
    this.name = 'StaffTenantContextError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const staffTenantPathPattern = /^\/staff\/tenants\/([^/]+)(?:\/|$)/;

export function staffTenantIdFromPath(path: string): string | null {
  const match = staffTenantPathPattern.exec(path);

  if (!match) {
    return null;
  }

  return uuidPattern.test(match[1]) ? match[1] : null;
}

export function staffTenantContextErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffTenantContextError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_tenant_context_error', requestId),
    statusCode: 500,
  };
}

export async function authorizeStaffTenantContext(
  staffUser: StaffUserContext,
  options: AuthorizeStaffTenantOptions,
): Promise<StaffTenantContext> {
  const tenantId = selectedTenantId(options.selectedTenantId);

  if (staffUser.status !== 'active') {
    throw new StaffTenantContextError('staff_user_inactive');
  }

  await setStaffTenantRlsContext(options.client, {
    requestId: options.requestId,
    tenantId,
    userId: staffUser.userId,
  });

  const result = await options.client.query<StaffTenantRow>(
    `
    select
      t.id::text as tenant_id,
      t.slug,
      t.company_name,
      t.status as tenant_status,
      u.status as user_status,
      sm.id::text as membership_id,
      sm.role,
      sm.status as membership_status
    from tenants t
    left join users u on u.id = $2
    left join staff_memberships sm
      on sm.tenant_id = t.id
      and sm.user_id = $2
    where t.id = $1
    `,
    [tenantId, staffUser.userId],
  );

  if (result.rowCount === 0) {
    throw new StaffTenantContextError('staff_tenant_not_found', 404);
  }

  const row = result.rows[0];

  if (row.user_status !== 'active') {
    throw new StaffTenantContextError('staff_user_inactive');
  }

  if (row.tenant_status !== 'active') {
    throw new StaffTenantContextError('staff_tenant_inactive');
  }

  if (!row.membership_id || !row.membership_status || !row.role) {
    throw new StaffTenantContextError('staff_tenant_membership_not_found');
  }

  if (row.membership_status !== 'active') {
    throw new StaffTenantContextError('staff_tenant_membership_inactive');
  }

  return {
    companyName: row.company_name,
    membershipId: row.membership_id,
    requestId: options.requestId,
    role: row.role,
    slug: row.slug,
    tenantId: row.tenant_id,
    userId: staffUser.userId,
  };
}

export async function setStaffTenantRlsContext(
  client: QueryClient,
  context: { requestId: string; tenantId: string; userId: string },
): Promise<void> {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'staff_user', true),
      set_config('app.current_actor_user_id', $2, true),
      set_config('app.current_request_id', $3, true)
    `,
    [context.tenantId, context.userId, context.requestId],
  );
}

function selectedTenantId(value: string | null | undefined): string {
  if (!value) {
    throw new StaffTenantContextError('staff_tenant_context_missing', 400);
  }

  if (!uuidPattern.test(value)) {
    throw new StaffTenantContextError('staff_tenant_context_invalid', 400);
  }

  return value;
}
