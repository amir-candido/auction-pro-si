import type { QueryResult, QueryResultRow } from 'pg';
import {
  staffCognitoConfig,
  type ErrorResponse,
  errorResponse,
} from '../../../packages/shared/src/index.ts';
import type { StaffPrincipal } from './staff-auth.ts';
import { apiDatabaseClient } from './db.ts';

type StaffIdentityKind = 'staff' | 'platform_admin';
type StaffUserStatus = 'active' | 'suspended' | 'closed';

interface StaffIdentityRow {
  auth_identity_id: string;
  email: string;
  first_name: string | null;
  identity_kind: string;
  last_name: string | null;
  status: StaffUserStatus;
  user_id: string;
}

interface QueryClient {
  end?(): Promise<unknown>;
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface StaffUserContext {
  authIdentityId: string;
  cognitoSub: string;
  email: string;
  firstName: string | null;
  identityKind: StaffIdentityKind;
  lastName: string | null;
  status: StaffUserStatus;
  userId: string;
  userPoolId: string;
}

export interface ResolveStaffUserContextOptions {
  client?: QueryClient;
  env?: NodeJS.ProcessEnv;
}

export class StaffIdentityError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode = 403) {
    super(code);
    this.name = 'StaffIdentityError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function resolveStaffUserContext(
  principal: StaffPrincipal,
  options: ResolveStaffUserContextOptions = {},
): Promise<StaffUserContext> {
  const env = options.env || process.env;
  const staffConfig = staffCognitoConfig(env);
  const ownsClient = !options.client;
  const client = options.client || (await apiDatabaseClient(env));

  try {
    const result = await client.query<StaffIdentityRow>(
      `
      select
        ai.id::text as auth_identity_id,
        ai.identity_kind,
        u.id::text as user_id,
        u.email::text as email,
        u.first_name,
        u.last_name,
        u.status
      from auth_identities ai
      join users u on u.id = ai.user_id
      where ai.provider = 'cognito'
        and ai.cognito_user_pool_id = $1
        and ai.cognito_sub = $2
      `,
      [staffConfig.userPoolId, principal.cognitoSub],
    );

    if (result.rowCount === 0) {
      throw new StaffIdentityError('staff_identity_not_found');
    }

    const row = result.rows[0];

    if (row.identity_kind !== 'staff' && row.identity_kind !== 'platform_admin') {
      throw new StaffIdentityError('staff_identity_wrong_kind');
    }

    if (row.status === 'suspended') {
      throw new StaffIdentityError('staff_user_suspended');
    }

    if (row.status === 'closed') {
      throw new StaffIdentityError('staff_user_closed');
    }

    if (row.status !== 'active') {
      throw new StaffIdentityError('staff_user_inactive');
    }

    return {
      authIdentityId: row.auth_identity_id,
      cognitoSub: principal.cognitoSub,
      email: row.email,
      firstName: row.first_name,
      identityKind: row.identity_kind,
      lastName: row.last_name,
      status: row.status,
      userId: row.user_id,
      userPoolId: staffConfig.userPoolId,
    };
  } finally {
    if (ownsClient && client.end) {
      await client.end();
    }
  }
}

export function staffIdentityErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (error instanceof StaffIdentityError) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_identity_error', requestId),
    statusCode: 500,
  };
}
