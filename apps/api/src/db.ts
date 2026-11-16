import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import { apiDatabaseConnectionString } from '../../../packages/shared/src/index.ts';

const apiPools = new Map<string, Pool>();
const maxApiPools = 2;

export interface ApiDatabaseClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface DatabaseHealth {
  currentDatabase: string;
  currentUser: string;
}

interface TenantTestRecord {
  id: string;
  label: string;
}

interface TenantTestResult {
  tenantSlug: string;
  records: TenantTestRecord[];
}

export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const client = await apiDatabaseClient();
  await client.connect();

  try {
    const result = await client.query(`
      select
        current_database() as current_database,
        current_user as current_user
    `);

    return {
      currentDatabase: result.rows[0].current_database,
      currentUser: result.rows[0].current_user,
    };
  } finally {
    await client.end();
  }
}

export async function tenantTestRecordsForSlug(
  tenantSlug: string,
  requestId: string,
): Promise<TenantTestResult | null> {
  const client = await apiDatabaseClient();
  await client.connect();

  try {
    await client.query('begin');

    const tenantResult = await client.query(
      `
      select id
      from tenants
      where slug = $1
      `,
      [tenantSlug],
    );

    if (tenantResult.rowCount === 0) {
      await client.query('rollback');
      return null;
    }

    const tenantId = tenantResult.rows[0].id;

    await client.query(
      `
      select
        set_config('app.current_tenant_id', $1, true),
        set_config('app.current_actor_type', 'system', true),
        set_config('app.current_actor_user_id', '', true),
        set_config('app.current_request_id', $2, true)
      `,
      [tenantId, requestId],
    );

    const recordsResult = await client.query<TenantTestRecord>(`
      select id::text, label
      from tenant_test_records
      order by label
    `);

    await client.query('commit');

    return {
      tenantSlug,
      records: recordsResult.rows,
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

export async function apiDatabaseClient(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ApiDatabaseClient> {
  const poolClient = await apiDatabasePool(apiDatabaseConnectionString(env)).connect();
  let released = false;

  return {
    async connect() {},
    async end() {
      if (!released) {
        released = true;
        poolClient.release();
      }
    },
    query<T extends QueryResultRow = QueryResultRow>(queryText: string, values?: unknown[]) {
      return poolClient.query<T>(queryText, values);
    },
  };
}

export async function resetApiDatabasePoolsForTests(): Promise<void> {
  const pools = Array.from(apiPools.values());
  apiPools.clear();
  await Promise.all(pools.map((pool) => pool.end()));
}

export function apiDatabasePoolCountForTests(): number {
  return apiPools.size;
}

function apiDatabasePool(connectionString: string): Pool {
  const existing = apiPools.get(connectionString);

  if (existing) {
    return existing;
  }

  const pool = new Pool({
    connectionString,
    idleTimeoutMillis: 30_000,
    max: 5,
  });
  apiPools.set(connectionString, pool);
  void pruneApiPools(connectionString);

  return pool;
}

async function pruneApiPools(activeConnectionString: string): Promise<void> {
  if (apiPools.size <= maxApiPools) {
    return;
  }

  for (const [connectionString, pool] of apiPools) {
    if (connectionString === activeConnectionString) {
      continue;
    }

    apiPools.delete(connectionString);
    await pool.end();

    if (apiPools.size <= maxApiPools) {
      return;
    }
  }
}
