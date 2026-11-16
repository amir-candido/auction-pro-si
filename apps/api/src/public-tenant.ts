import type { QueryResult, QueryResultRow } from 'pg';
import { appEnvironment, isLocalOrTestEnvironment } from '../../../packages/shared/src/index.ts';
import { apiDatabaseClient } from './db.ts';

const reservedPlatformSlugs = new Set([
  'admin',
  'api',
  'app',
  'assets',
  'billing',
  'static',
  'status',
  'support',
  'www',
]);

interface QueryClient {
  end?(): Promise<unknown>;
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface PublicTenantRow {
  company_name: string;
  hostname: string;
  public_accent_color: string | null;
  public_brand_color: string | null;
  public_display_name: string;
  tenant_id: string;
  tenant_slug: string;
}

export interface PublicTenant {
  companyName: string;
  hostname: string;
  publicAccentColor: string | null;
  publicBrandColor: string | null;
  publicDisplayName: string;
  tenantId: string;
  tenantSlug: string;
}

export type PublicTenantResolutionErrorCode =
  'invalid_public_host' | 'reserved_public_host' | 'public_tenant_not_found';

export class PublicTenantResolutionError extends Error {
  readonly code: PublicTenantResolutionErrorCode;

  constructor(code: PublicTenantResolutionErrorCode) {
    super(code);
    this.code = code;
    this.name = 'PublicTenantResolutionError';
  }
}

export interface ResolvePublicTenantOptions {
  client?: QueryClient;
  env?: NodeJS.ProcessEnv;
  headers: Record<string, string | string[] | undefined>;
}

export async function resolvePublicTenant(
  options: ResolvePublicTenantOptions,
): Promise<PublicTenant> {
  const env = options.env || process.env;
  const hostname = publicHostnameFromHeaders(options.headers, env);

  if (!hostname) {
    throw new PublicTenantResolutionError('invalid_public_host');
  }

  const firstLabel = hostname.split('.')[0];

  if (reservedPlatformSlugs.has(firstLabel)) {
    throw new PublicTenantResolutionError('reserved_public_host');
  }

  const ownsClient = !options.client;
  const client = options.client || (await apiDatabaseClient(env));

  try {
    const result = await client.query<PublicTenantRow>(
      `
      select
        tenant_id::text,
        tenant_slug,
        company_name,
        public_display_name,
        public_brand_color,
        public_accent_color,
        hostname
      from resolve_public_tenant_by_host($1)
      `,
      [hostname],
    );

    if (result.rowCount !== 1) {
      throw new PublicTenantResolutionError('public_tenant_not_found');
    }

    return publicTenantFromRow(result.rows[0]);
  } finally {
    if (ownsClient && client.end) {
      await client.end();
    }
  }
}

export function publicHostnameFromHeaders(
  headers: Record<string, string | string[] | undefined>,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const publicHostOverride = headerValue(headers['x-auctionpro-public-host']);
  const environment = appEnvironment(env);
  const host = shouldAllowPublicHostOverride(environment, env)
    ? publicHostOverride || headerValue(headers.host)
    : headerValue(headers.host);

  if (!host) {
    return null;
  }

  const normalized = host.trim().toLowerCase().replace(/[.]$/, '');
  const withoutPort = normalized.includes(':') ? normalized.split(':')[0] : normalized;

  if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(withoutPort) || withoutPort.includes('..')) {
    return null;
  }

  return withoutPort;
}

function shouldAllowPublicHostOverride(
  environment: ReturnType<typeof appEnvironment>,
  env: NodeJS.ProcessEnv,
): boolean {
  return (
    isLocalOrTestEnvironment(environment) ||
    (environment === 'dev' && env.AUCTIONPRO_ENABLE_DEV_PUBLIC_HOST_OVERRIDE === 'true')
  );
}

function headerValue(value: string | string[] | undefined): string | null {
  const candidate = Array.isArray(value) ? value[0] : value;
  return typeof candidate === 'string' && candidate.trim() ? candidate : null;
}

function publicTenantFromRow(row: PublicTenantRow): PublicTenant {
  return {
    companyName: row.company_name,
    hostname: row.hostname,
    publicAccentColor: row.public_accent_color,
    publicBrandColor: row.public_brand_color,
    publicDisplayName: row.public_display_name,
    tenantId: row.tenant_id,
    tenantSlug: row.tenant_slug,
  };
}
