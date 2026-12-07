import pg from 'pg';
import type { FetchImplementation } from 'jose';
import { createApp } from './app.ts';
import { createSigningKeyResolver } from './auth/cognito.ts';
import type { readConfig } from './config.ts';

export async function createRuntime(
  config: ReturnType<typeof readConfig>,
  fetchKeys?: FetchImplementation,
) {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    application_name: 'auctionpro-api',
  });
  pool.on('error', () => {
    console.error(JSON.stringify({ event: 'database_pool_error' }));
  });
  try {
    const result = await pool.query(`SELECT current_user = 'bidder_read' AND NOT role.rolsuper
      AND NOT role.rolbypassrls
      AND NOT role.rolcreatedb AND NOT role.rolcreaterole AND NOT role.rolreplication
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members AS membership WHERE membership.member = role.oid)
      AND COUNT(rel.oid) = 3
      AND COALESCE(bool_and(rel.relrowsecurity AND rel.relforcerowsecurity
        AND rel.relowner = (SELECT oid FROM pg_catalog.pg_roles
          WHERE rolname = 'auction_owner' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
        AND NOT pg_catalog.pg_has_role(current_user, rel.relowner, 'MEMBER')), false) AS safe
      FROM pg_catalog.pg_roles AS role
      LEFT JOIN pg_catalog.pg_class AS rel ON rel.relnamespace = (
        SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'auction_app'
      ) AND rel.relname IN ('account', 'account_identity', 'registration') AND rel.relkind = 'r'
      WHERE role.rolname = current_user GROUP BY role.oid, role.rolsuper, role.rolbypassrls,
        role.rolcreatedb, role.rolcreaterole, role.rolreplication`);
    if (result.rows[0]?.safe !== true)
      throw new Error('unsafe database role or protected table configuration');
    const app = createApp({
      pool,
      issuer: config.issuer,
      clientId: config.clientId,
      trustedHosts: config.trustedHosts,
      getKey: createSigningKeyResolver(config.issuer, fetchKeys),
    });
    return { app, close: () => pool.end() };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
