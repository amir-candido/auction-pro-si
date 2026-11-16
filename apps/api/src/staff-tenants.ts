import type { QueryResult, QueryResultRow } from 'pg';
import { apiDatabaseClient } from './db.ts';
import type { StaffUserContext } from './staff-identity.ts';

interface ActiveTenantRow {
  company_name: string;
  id: string;
  slug: string;
}

interface ActiveMembershipRow {
  membership_id: string;
  role: string;
}

interface QueryClient {
  end?(): Promise<unknown>;
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface StaffTenantChoice {
  companyName: string;
  membershipId: string;
  role: string;
  slug: string;
  tenantId: string;
}

export interface ListStaffTenantsOptions {
  client?: QueryClient;
  env?: NodeJS.ProcessEnv;
  requestId: string;
}

export async function listStaffTenants(
  staffUser: StaffUserContext,
  options: ListStaffTenantsOptions,
): Promise<StaffTenantChoice[]> {
  const env = options.env || process.env;
  const ownsClient = !options.client;
  const client = options.client || (await apiDatabaseClient(env));

  try {
    const tenants = await client.query<ActiveTenantRow>(
      `
      select id::text, slug, company_name
      from tenants
      where status = 'active'
      order by slug
      `,
    );
    const choices: StaffTenantChoice[] = [];

    await client.query('begin');

    try {
      for (const tenant of tenants.rows) {
        await setStaffTenantContext(client, tenant.id, staffUser.userId, options.requestId);

        const membership = await client.query<ActiveMembershipRow>(
          `
          select id::text as membership_id, role
          from staff_memberships
          where tenant_id = $1
            and user_id = $2
            and status = 'active'
          `,
          [tenant.id, staffUser.userId],
        );

        if (membership.rowCount !== 1) {
          continue;
        }

        choices.push({
          companyName: tenant.company_name,
          membershipId: membership.rows[0].membership_id,
          role: membership.rows[0].role,
          slug: tenant.slug,
          tenantId: tenant.id,
        });
      }

      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }

    return choices;
  } finally {
    if (ownsClient && client.end) {
      await client.end();
    }
  }
}

async function setStaffTenantContext(
  client: QueryClient,
  tenantId: string,
  userId: string,
  requestId: string,
): Promise<void> {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'staff_user', true),
      set_config('app.current_actor_user_id', $2, true),
      set_config('app.current_request_id', $3, true)
    `,
    [tenantId, userId, requestId],
  );
}
