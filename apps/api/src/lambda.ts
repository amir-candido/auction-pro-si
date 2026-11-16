/*
 These Node HTTP types describe the interface expected by the shared request
 handler. IncomingHttpHeaders types the normalized request headers;
 IncomingMessage describes the request passed to the handler; ServerResponse
 describes its response argument. `import type` is erased at runtime: Lambda
 does not start a Node HTTP server or construct either Node class here.
 */
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
/*
 The AWS SDK client sends requests to Secrets Manager. GetSecretValueCommand
 describes a request for a particular secret; the client executes it with
 send(). The Lambda execution role and SDK configuration determine whether
 and where those requests can run. Secret values are used in memory below.
 */
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
/*
 Shared configuration helpers interpret the application's environment:
 appEnvironment identifies it, isLocalOrTestEnvironment selects the local/test
 shortcut, and deployedLambdaDatabaseConfig supplies deployed DB coordinates
 and the secret ARN used to assemble a connection URL.
 */
import {
  appEnvironment,
  deployedLambdaDatabaseConfig,
  isLocalOrTestEnvironment,
} from '../../../packages/shared/src/index.ts';
/*
 The application HTTP handler owns routing and request processing. This file
 adapts API Gateway events and responses to its Node-style interface so the
 same handler can be used without an HTTP server inside Lambda.
 */
import { handleRequest } from './index.ts';

/*
 The adapter only models the API Gateway HTTP API fields it consumes. Fields are
 optional because an incoming event may omit them; the conversion below supplies
 defaults where possible. This is a structural type, not runtime validation.
 */
interface ApiGatewayHttpApiEvent {
  body?: string | null;
  headers?: Record<string, string | undefined>;
  isBase64Encoded?: boolean;
  rawPath?: string;
  rawQueryString?: string;
  requestContext?: {
    http?: {
      method?: string;
      path?: string;
    };
    requestId?: string;
  };
}

interface LambdaContext {
  awsRequestId: string;
}

interface LambdaProxyResponse {
  body: string;
  headers: Record<string, string>;
  statusCode: number;
}

/*
 The shared HTTP handler uses a small part of Node's ServerResponse interface.
 This in-memory implementation captures that output for the Lambda proxy result;
 it is not a general-purpose ServerResponse or a streaming implementation.
 */
interface CapturedResponse {
  body: string;
  headers: Record<string, string>;
  statusCode: number;
  end(chunk?: unknown): void;
  writeHead(statusCode: number, headers?: Record<string, number | string | string[]>): void;
}

/*
 Module-level state can survive warm Lambda invocations. Reusing the SDK client
 and cached values avoids a Secrets Manager request on every invocation. It is
 per execution environment, not shared across Lambda instances.
 */
const secretsManager = new SecretsManagerClient({});
const connectionStringCacheTtlMs = 5 * 60 * 1000;
let databaseConfigured = false;
let secretBackedDatabaseUrl:
  | {
      connectionString: string;
      fetchedAt: number;
    }
  | undefined;
let secretBackedWebSocketTicketSecret:
  | {
      fetchedAt: number;
      value: string;
    }
  | undefined;

/*
 API Gateway HTTP API Lambda entry point. Prepare the runtime configuration,
 adapt the event to the Node HTTP shape used by the application, and translate
 the captured response back into API Gateway's proxy response shape.

 Configuration or request-handler errors propagate to the Lambda runtime;
 this adapter does not turn them into its own HTTP error response.
 */
export async function handler(
  event: ApiGatewayHttpApiEvent,
  context: LambdaContext,
): Promise<LambdaProxyResponse> {
  await configureDatabaseConnection();
  await configureWebSocketTicketSecret();

  const request = lambdaRequestFromEvent(event, context);
  const response = capturedResponse();

  await handleRequest(request, response as unknown as ServerResponse);

  return {
    body: response.body,
    headers: response.headers,
    statusCode: response.statusCode,
  };
}

/*
 Make a database URL available to the shared API code. Explicitly supplied
 URLs take precedence; local/test runs can configure their own database without
 consulting Secrets Manager. In a deployed environment, build the URL from
 the configured proxy coordinates and a username/password secret.
 */
export async function configureDatabaseConnection(): Promise<void> {
  if (process.env.DATABASE_URL) {
    databaseConfigured = true;
    return;
  }

  /*
   An API-specific URL that differs from our cached secret-derived URL was
   supplied externally, so leave it alone. A matching URL is still subject to
   the cache age check below, allowing the database secret to be refreshed.
   */
  if (
    process.env.API_DATABASE_URL &&
    process.env.API_DATABASE_URL !== secretBackedDatabaseUrl?.connectionString
  ) {
    databaseConfigured = true;
    return;
  }

  if (isLocalOrTestEnvironment(appEnvironment())) {
    databaseConfigured = true;
    return;
  }

  if (
    databaseConfigured &&
    secretBackedDatabaseUrl &&
    Date.now() - secretBackedDatabaseUrl.fetchedAt < connectionStringCacheTtlMs
  ) {
    process.env.API_DATABASE_URL = secretBackedDatabaseUrl.connectionString;
    return;
  }

  /*
   Fetch again after the TTL, including on a warm invocation where the
   environment still contains the URL from an earlier fetch. Failure propagates
   rather than silently continuing with an expired cached value.
   */
  const config = deployedLambdaDatabaseConfig();

  const result = await secretsManager.send(
    new GetSecretValueCommand({
      SecretId: config.dbSecretArn,
    }),
  );
  const secret = JSON.parse(result.SecretString || '{}') as {
    password?: string;
    username?: string;
  };

  if (!secret.username || !secret.password) {
    throw new Error('Database secret shape is invalid.');
  }

  /*
   Escape URL components so credentials and the database name remain valid
   even when they contain reserved characters. Connections use the configured
   proxy and require TLS; neither the secret nor the URL is logged here.
   */
  const connectionString = [
    'postgres://',
    encodeURIComponent(secret.username),
    ':',
    encodeURIComponent(secret.password),
    '@',
    config.dbProxyEndpoint,
    ':',
    String(config.dbPort),
    '/',
    encodeURIComponent(config.dbName),
    '?sslmode=require',
  ].join('');
  secretBackedDatabaseUrl = {
    connectionString,
    fetchedAt: Date.now(),
  };
  process.env.API_DATABASE_URL = connectionString;
  databaseConfigured = true;
}

/*
 Supply the secret used for WebSocket tickets when running outside local/test.
 An existing environment value wins. Otherwise, fetch the JSON `value` field
 from the configured secret and retain it in memory and the environment.
 */
export async function configureWebSocketTicketSecret(): Promise<void> {
  if (process.env.WEBSOCKET_TICKET_SECRET || isLocalOrTestEnvironment(appEnvironment())) {
    return;
  }

  /*
   This cache can restore the value if the environment variable was removed
   during a warm process. While the variable remains set, the early return
   above takes precedence, so this function does not refresh it on TTL expiry.
   */
  if (
    secretBackedWebSocketTicketSecret &&
    Date.now() - secretBackedWebSocketTicketSecret.fetchedAt < connectionStringCacheTtlMs
  ) {
    process.env.WEBSOCKET_TICKET_SECRET = secretBackedWebSocketTicketSecret.value;
    return;
  }

  const secretArn = process.env.WEBSOCKET_TICKET_SECRET_ARN;
  if (!secretArn) {
    throw new Error('WEBSOCKET_TICKET_SECRET_ARN is required outside local and test environments.');
  }

  const result = await secretsManager.send(new GetSecretValueCommand({ SecretId: secretArn }));
  const secret = JSON.parse(result.SecretString || '{}') as { value?: string };
  if (!secret.value) {
    throw new Error('WebSocket ticket secret shape is invalid.');
  }

  secretBackedWebSocketTicketSecret = { fetchedAt: Date.now(), value: secret.value };
  process.env.WEBSOCKET_TICKET_SECRET = secret.value;
}

/*
 Reset only this module's bookkeeping; callers must manage environment
 variables separately when a test needs to exercise a different configuration.
 */
export function resetDatabaseConnectionConfigurationForTests(): void {
  databaseConfigured = false;
  secretBackedDatabaseUrl = undefined;
  secretBackedWebSocketTicketSecret = undefined;
}

/*
 Present the event as the subset of IncomingMessage consumed by handleRequest.
 The cast bridges two different interfaces: no real Node socket is created.
 The body iterator yields one Buffer, or no chunks for an empty body.
 */
export function lambdaRequestFromEvent(
  event: ApiGatewayHttpApiEvent,
  context: LambdaContext,
): IncomingMessage {
  const headers = normalizeHeaders(event.headers || {});
  const body = eventBody(event);

  /*
   Preserve a nonempty incoming request ID; otherwise prefer API Gateway's ID
   and fall back to the Lambda invocation ID for request correlation.
   */
  if (!headers['x-request-id']) {
    headers['x-request-id'] = event.requestContext?.requestId || context.awsRequestId;
  }

  return {
    [Symbol.asyncIterator]: async function* () {
      if (body.length > 0) {
        yield body;
      }
    },
    headers,
    method: event.requestContext?.http?.method || 'GET',
    url: requestUrl(event),
  } as IncomingMessage;
}

/*
 API Gateway flags binary bodies as base64; ordinary bodies are UTF-8 text.
 */
function eventBody(event: ApiGatewayHttpApiEvent): Buffer {
  if (!event.body) {
    return Buffer.alloc(0);
  }

  return event.isBase64Encoded
    ? Buffer.from(event.body, 'base64')
    : Buffer.from(event.body, 'utf8');
}

/*
 Capture the status and headers passed to writeHead and append any final
 chunk passed to end. Defaults match an empty successful response. This relies
 on handleRequest using this limited response interface, rather than write().
 */
function capturedResponse(): CapturedResponse {
  return {
    body: '',
    headers: {},
    statusCode: 200,
    end(chunk?: unknown) {
      if (chunk !== undefined) {
        this.body += String(chunk);
      }
    },
    writeHead(statusCode, headers = {}) {
      this.statusCode = statusCode;
      this.headers = normalizeResponseHeaders(headers);
    },
  };
}

/*
 Keep the raw query string intact so the shared handler parses the same query
 API Gateway received. Fall back to the context path, then the root path.
 */
function requestUrl(event: ApiGatewayHttpApiEvent): string {
  const path = event.rawPath || event.requestContext?.http?.path || '/';
  const query = event.rawQueryString ? `?${event.rawQueryString}` : '';

  return `${path}${query}`;
}

/*
 Node-style incoming header lookup is case-insensitive in practice: normalize
 names to lowercase and discard values that are not strings. If differently
 cased input names collide, the last entry becomes the resulting value.
 */
function normalizeHeaders(headers: Record<string, string | undefined>): IncomingHttpHeaders {
  return Object.fromEntries(
    Object.entries(headers)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      .map(([key, value]) => [key.toLowerCase(), value]),
  );
}

/*
 API Gateway's response map here contains strings only. Convert numbers and
 join array values with commas; header names are normalized to lowercase.
 */
function normalizeResponseHeaders(
  headers: Record<string, number | string | string[]>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key.toLowerCase(),
      Array.isArray(value) ? value.join(', ') : String(value),
    ]),
  );
}
