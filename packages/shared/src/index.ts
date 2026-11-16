import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export {
  createPollingController,
  type PollingController,
  type PollingControllerOptions,
  type VisibilitySource,
} from './polling.ts';
export {
  renderInvoiceEmail,
  renderSettlementStaffDigest,
  type InvoiceEmailSnapshot,
  type SettlementStaffDigestSnapshot,
} from './invoice-email.ts';

export type JsonValue = boolean | number | string | null | JsonObject | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue;
}

const requestIdSchema = z.string().trim().min(1).max(200);
const appEnvironmentSchema = z.enum(['local', 'test', 'dev', 'staging', 'production']);
const databaseConnectionStringSchema = z
  .string()
  .min(1)
  .regex(/^postgres(ql)?:\/\//, 'Database connection string must use postgres://.');

export const tenantSlugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);

export const errorResponseSchema = z.object({
  error: z.string().min(1),
  request_id: requestIdSchema,
});

export const requestLogFieldsSchema = z.object({
  request_id: requestIdSchema.optional(),
  environment: z.string().min(1),
  action: z.string().min(1),
  result: z.enum(['ok', 'error']),
  status_code: z.number().int().min(100).max(599).optional(),
  latency_ms: z.number().int().min(0).optional(),
  error_code: z.string().min(1).nullable().optional(),
  tenant_id: z.string().uuid().optional(),
  host: z.string().min(1).optional(),
  port: z.number().int().min(0).max(65535).optional(),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
export type RequestLogFields = z.infer<typeof requestLogFieldsSchema>;
export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

export interface ApiServerConfig {
  appEnv: AppEnvironment;
  host: string;
  port: number;
}

export interface DeployedLambdaDatabaseConfig {
  appEnv: AppEnvironment;
  dbName: string;
  dbPort: number;
  dbProxyEndpoint: string;
  dbSecretArn: string;
}

export interface StaffCognitoConfig {
  appClientId: string;
  appEnv: AppEnvironment;
  hostedUiBaseUrl?: string;
  issuer: string;
  userPoolId: string;
}

export interface BidderCognitoConfig {
  appClientId: string;
  appEnv: AppEnvironment;
  hostedUiBaseUrl?: string;
  issuer: string;
  userPoolId: string;
}

export interface ProofDocumentStorageConfig {
  appEnv: AppEnvironment;
  bucketName: string;
  uploadPresignSeconds: number;
  viewPresignSeconds: number;
}

const localApiDatabaseUrl = 'postgres://auctionpro_app:local_password@localhost:5432/auctionpro';
const localProofDocumentBucketName = 'auctionpro-local-proof-documents';
const defaultProofUploadPresignSeconds = 900;
const defaultProofViewPresignSeconds = 300;

export function requestIdFromHeader(header: string | string[] | undefined): string {
  const candidate = Array.isArray(header) ? header[0] : header;
  const parsed = requestIdSchema.safeParse(candidate);

  return parsed.success ? parsed.data : randomUUID();
}

export function environmentLabel(env: NodeJS.ProcessEnv = process.env): string {
  return env.APP_ENV || env.NODE_ENV || 'local';
}

export function appEnvironment(env: NodeJS.ProcessEnv = process.env): AppEnvironment {
  const candidate = env.APP_ENV || (env.NODE_ENV === 'test' ? 'test' : 'local');
  const parsed = appEnvironmentSchema.safeParse(candidate);

  if (!parsed.success) {
    throw new Error(
      `Unsupported APP_ENV=${candidate}. Use local, test, dev, staging, or production.`,
    );
  }

  return parsed.data;
}

export function isLocalOrTestEnvironment(environment: AppEnvironment): boolean {
  return environment === 'local' || environment === 'test';
}

export function apiServerConfig(env: NodeJS.ProcessEnv = process.env): ApiServerConfig {
  const appEnv = appEnvironment(env);
  const localOrTest = isLocalOrTestEnvironment(appEnv);
  const host = env.HOST || (localOrTest ? '127.0.0.1' : undefined);
  const rawPort = env.PORT || (localOrTest ? '3000' : undefined);

  if (!host) {
    throw new Error(`HOST is required for APP_ENV=${appEnv}.`);
  }

  if (!rawPort) {
    throw new Error(`PORT is required for APP_ENV=${appEnv}.`);
  }

  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer from 0 to 65535.');
  }

  return {
    appEnv,
    host,
    port,
  };
}

export function apiDatabaseConnectionString(env: NodeJS.ProcessEnv = process.env): string {
  const appEnv = appEnvironment(env);
  const hasApiDatabaseUrl = Object.prototype.hasOwnProperty.call(env, 'API_DATABASE_URL');
  const hasDatabaseUrl = Object.prototype.hasOwnProperty.call(env, 'DATABASE_URL');
  const configured = env.API_DATABASE_URL || env.DATABASE_URL;

  if (configured) {
    return databaseConnectionStringSchema.parse(configured);
  }

  if (hasApiDatabaseUrl || hasDatabaseUrl) {
    throw new Error('API database connection is empty. Set API_DATABASE_URL or DATABASE_URL.');
  }

  if (isLocalOrTestEnvironment(appEnv)) {
    return localApiDatabaseUrl;
  }

  throw new Error(`API database connection is required for APP_ENV=${appEnv}.`);
}

export function deployedLambdaDatabaseConfig(
  env: NodeJS.ProcessEnv = process.env,
): DeployedLambdaDatabaseConfig {
  const appEnv = appEnvironment(env);

  if (isLocalOrTestEnvironment(appEnv)) {
    throw new Error(
      'Deployed Lambda database config requires APP_ENV=dev, staging, or production.',
    );
  }

  const schema = z.object({
    DB_NAME: z.string().min(1),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
    DB_PROXY_ENDPOINT: z.string().min(1),
    DB_SECRET_ARN: z.string().min(1),
  });
  const parsed = schema.parse(env);

  return {
    appEnv,
    dbName: parsed.DB_NAME,
    dbPort: parsed.DB_PORT,
    dbProxyEndpoint: parsed.DB_PROXY_ENDPOINT,
    dbSecretArn: parsed.DB_SECRET_ARN,
  };
}

export function staffCognitoConfig(env: NodeJS.ProcessEnv = process.env): StaffCognitoConfig {
  const appEnv = appEnvironment(env);
  const schema = z.object({
    STAFF_COGNITO_APP_CLIENT_ID: z.string().min(1),
    STAFF_COGNITO_HOSTED_UI_BASE_URL: z.string().url().optional(),
    STAFF_COGNITO_ISSUER: z.string().url(),
    STAFF_COGNITO_USER_POOL_ID: z.string().min(1),
  });
  const parsed = schema.parse(env);

  return {
    appClientId: parsed.STAFF_COGNITO_APP_CLIENT_ID,
    appEnv,
    hostedUiBaseUrl: parsed.STAFF_COGNITO_HOSTED_UI_BASE_URL,
    issuer: parsed.STAFF_COGNITO_ISSUER,
    userPoolId: parsed.STAFF_COGNITO_USER_POOL_ID,
  };
}

export function bidderCognitoConfig(env: NodeJS.ProcessEnv = process.env): BidderCognitoConfig {
  const appEnv = appEnvironment(env);
  const schema = z.object({
    BIDDER_COGNITO_APP_CLIENT_ID: z.string().min(1),
    BIDDER_COGNITO_HOSTED_UI_BASE_URL: z.string().url().optional(),
    BIDDER_COGNITO_ISSUER: z.string().url(),
    BIDDER_COGNITO_USER_POOL_ID: z.string().min(1),
  });
  const parsed = schema.parse(env);

  return {
    appClientId: parsed.BIDDER_COGNITO_APP_CLIENT_ID,
    appEnv,
    hostedUiBaseUrl: parsed.BIDDER_COGNITO_HOSTED_UI_BASE_URL,
    issuer: parsed.BIDDER_COGNITO_ISSUER,
    userPoolId: parsed.BIDDER_COGNITO_USER_POOL_ID,
  };
}

export function proofDocumentStorageConfig(
  env: NodeJS.ProcessEnv = process.env,
): ProofDocumentStorageConfig {
  const appEnv = appEnvironment(env);
  const schema = z.object({
    PROOF_DOCUMENT_BUCKET_NAME: z.string().min(3).optional(),
    PROOF_UPLOAD_PRESIGN_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(defaultProofUploadPresignSeconds),
    PROOF_VIEW_PRESIGN_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(defaultProofViewPresignSeconds),
  });
  const parsed = schema.parse(env);

  if (!parsed.PROOF_DOCUMENT_BUCKET_NAME && !isLocalOrTestEnvironment(appEnv)) {
    throw new Error(
      `Proof document bucket name is required for APP_ENV=${appEnv}. Set PROOF_DOCUMENT_BUCKET_NAME.`,
    );
  }

  return {
    appEnv,
    bucketName: parsed.PROOF_DOCUMENT_BUCKET_NAME || localProofDocumentBucketName,
    uploadPresignSeconds: parsed.PROOF_UPLOAD_PRESIGN_SECONDS,
    viewPresignSeconds: parsed.PROOF_VIEW_PRESIGN_SECONDS,
  };
}

export function errorResponse(error: string, requestId: string): ErrorResponse {
  return errorResponseSchema.parse({
    error,
    request_id: requestId,
  });
}

export function parseTenantSlug(value: string | null | undefined): string | null {
  const parsed = tenantSlugSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

export function requestLogFields(fields: RequestLogFields): RequestLogFields {
  return requestLogFieldsSchema.parse(fields);
}

export function unhandledErrorCode(error: unknown): string {
  if (error instanceof Error && error.name) {
    return error.name;
  }

  return 'UNHANDLED_ERROR';
}
