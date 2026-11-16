import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiDatabaseConnectionString,
  apiServerConfig,
  appEnvironment,
  bidderCognitoConfig,
  deployedLambdaDatabaseConfig,
  environmentLabel,
  errorResponse,
  isLocalOrTestEnvironment,
  parseTenantSlug,
  proofDocumentStorageConfig,
  requestIdFromHeader,
  requestLogFields,
  staffCognitoConfig,
  unhandledErrorCode,
} from '../packages/shared/src/index.ts';

test('request ID helper accepts safe header values and falls back for missing values', () => {
  assert.equal(requestIdFromHeader('request-123'), 'request-123');
  assert.equal(requestIdFromHeader(['first-request', 'second-request']), 'first-request');
  assert.match(requestIdFromHeader(undefined), /^[0-9a-f-]{36}$/);
  assert.match(requestIdFromHeader(''), /^[0-9a-f-]{36}$/);
});

test('shared API helpers validate safe request and error shapes', () => {
  assert.equal(environmentLabel({ APP_ENV: 'test', NODE_ENV: 'production' }), 'test');
  assert.equal(environmentLabel({ NODE_ENV: 'test' }), 'test');
  assert.equal(environmentLabel({}), 'local');

  assert.deepEqual(errorResponse('not_found', 'request-abc'), {
    error: 'not_found',
    request_id: 'request-abc',
  });

  assert.equal(parseTenantSlug('tenant-a'), 'tenant-a');
  assert.equal(parseTenantSlug('a'), null);
  assert.equal(parseTenantSlug('Tenant-A'), null);
  assert.equal(parseTenantSlug('tenant_id=00000000-0000-4000-8000-000000000001'), null);
});

test('shared config helpers provide safe local defaults and clear deployed requirements', () => {
  assert.equal(appEnvironment({ APP_ENV: 'local' }), 'local');
  assert.equal(appEnvironment({ NODE_ENV: 'test' }), 'test');
  assert.equal(isLocalOrTestEnvironment('local'), true);
  assert.equal(isLocalOrTestEnvironment('dev'), false);

  assert.deepEqual(apiServerConfig({ APP_ENV: 'test', PORT: '0' }), {
    appEnv: 'test',
    host: '127.0.0.1',
    port: 0,
  });

  assert.equal(
    apiDatabaseConnectionString({ APP_ENV: 'local' }),
    'postgres://auctionpro_app:local_password@localhost:5432/auctionpro',
  );
  assert.equal(
    apiDatabaseConnectionString({
      APP_ENV: 'dev',
      API_DATABASE_URL: 'postgres://auctionpro_app:secret@127.0.0.1:15432/auctionpro',
    }),
    'postgres://auctionpro_app:secret@127.0.0.1:15432/auctionpro',
  );

  assert.throws(
    () => apiServerConfig({ APP_ENV: 'production', HOST: '127.0.0.1' }),
    /PORT is required/,
  );
  assert.throws(
    () => apiDatabaseConnectionString({ APP_ENV: 'production' }),
    /API database connection is required/,
  );
  assert.throws(
    () => apiDatabaseConnectionString({ APP_ENV: 'test', API_DATABASE_URL: '' }),
    /API database connection is empty/,
  );

  assert.deepEqual(proofDocumentStorageConfig({ APP_ENV: 'test' }), {
    appEnv: 'test',
    bucketName: 'auctionpro-local-proof-documents',
    uploadPresignSeconds: 900,
    viewPresignSeconds: 300,
  });
  assert.deepEqual(
    proofDocumentStorageConfig({
      APP_ENV: 'dev',
      PROOF_DOCUMENT_BUCKET_NAME: 'auctionpro-dev-proof-documents-example',
      PROOF_UPLOAD_PRESIGN_SECONDS: '600',
      PROOF_VIEW_PRESIGN_SECONDS: '120',
    }),
    {
      appEnv: 'dev',
      bucketName: 'auctionpro-dev-proof-documents-example',
      uploadPresignSeconds: 600,
      viewPresignSeconds: 120,
    },
  );
  assert.throws(
    () => proofDocumentStorageConfig({ APP_ENV: 'production' }),
    /Proof document bucket name is required/,
  );
  assert.throws(
    () =>
      proofDocumentStorageConfig({
        APP_ENV: 'dev',
        PROOF_DOCUMENT_BUCKET_NAME: 'auctionpro-dev-proof-documents-example',
        PROOF_UPLOAD_PRESIGN_SECONDS: '10',
      }),
    /Too small: expected number to be >=60/,
  );
});

test('deployed lambda database config validates secret references without raw passwords', () => {
  assert.deepEqual(
    deployedLambdaDatabaseConfig({
      APP_ENV: 'dev',
      DB_NAME: 'auctionpro',
      DB_PORT: '5432',
      DB_PROXY_ENDPOINT: 'auctionpro-dev-postgres-proxy.proxy-example.us-east-1.rds.amazonaws.com',
      DB_SECRET_ARN:
        'arn:aws:secretsmanager:us-east-1:123456789012:secret:auctionpro/dev/database/app',
    }),
    {
      appEnv: 'dev',
      dbName: 'auctionpro',
      dbPort: 5432,
      dbProxyEndpoint: 'auctionpro-dev-postgres-proxy.proxy-example.us-east-1.rds.amazonaws.com',
      dbSecretArn:
        'arn:aws:secretsmanager:us-east-1:123456789012:secret:auctionpro/dev/database/app',
    },
  );

  assert.throws(
    () =>
      deployedLambdaDatabaseConfig({
        APP_ENV: 'local',
        DB_NAME: 'auctionpro',
        DB_PROXY_ENDPOINT: 'localhost',
        DB_SECRET_ARN: 'local-secret-placeholder',
      }),
    /requires APP_ENV=dev, staging, or production/,
  );

  assert.throws(
    () =>
      deployedLambdaDatabaseConfig({
        APP_ENV: 'dev',
        DB_NAME: 'auctionpro',
        DB_PROXY_ENDPOINT: 'proxy.example',
      }),
    /DB_SECRET_ARN/,
  );
});

test('staff Cognito config validates shared API and staff-web auth settings', () => {
  assert.deepEqual(
    staffCognitoConfig({
      APP_ENV: 'dev',
      STAFF_COGNITO_APP_CLIENT_ID: 'staff-client-id',
      STAFF_COGNITO_HOSTED_UI_BASE_URL:
        'https://auctionpro-dev-staff-auth.auth.us-east-1.amazoncognito.com',
      STAFF_COGNITO_ISSUER:
        'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_exampleStaffPool',
      STAFF_COGNITO_USER_POOL_ID: 'us-east-1_exampleStaffPool',
    }),
    {
      appClientId: 'staff-client-id',
      appEnv: 'dev',
      hostedUiBaseUrl: 'https://auctionpro-dev-staff-auth.auth.us-east-1.amazoncognito.com',
      issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_exampleStaffPool',
      userPoolId: 'us-east-1_exampleStaffPool',
    },
  );

  assert.throws(
    () =>
      staffCognitoConfig({
        APP_ENV: 'dev',
        STAFF_COGNITO_APP_CLIENT_ID: 'staff-client-id',
        STAFF_COGNITO_ISSUER: 'not-a-url',
        STAFF_COGNITO_USER_POOL_ID: 'us-east-1_exampleStaffPool',
      }),
    /Invalid URL/,
  );

  assert.throws(
    () =>
      staffCognitoConfig({
        APP_ENV: 'dev',
        STAFF_COGNITO_APP_CLIENT_ID: 'staff-client-id',
        STAFF_COGNITO_ISSUER:
          'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_exampleStaffPool',
      }),
    /STAFF_COGNITO_USER_POOL_ID/,
  );
});

test('bidder Cognito config validates shared API and bidder-web auth settings', () => {
  assert.deepEqual(
    bidderCognitoConfig({
      APP_ENV: 'dev',
      BIDDER_COGNITO_APP_CLIENT_ID: 'bidder-client-id',
      BIDDER_COGNITO_HOSTED_UI_BASE_URL:
        'https://auctionpro-dev-bidder-auth.auth.us-east-1.amazoncognito.com',
      BIDDER_COGNITO_ISSUER:
        'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_exampleBidderPool',
      BIDDER_COGNITO_USER_POOL_ID: 'us-east-1_exampleBidderPool',
    }),
    {
      appClientId: 'bidder-client-id',
      appEnv: 'dev',
      hostedUiBaseUrl: 'https://auctionpro-dev-bidder-auth.auth.us-east-1.amazoncognito.com',
      issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_exampleBidderPool',
      userPoolId: 'us-east-1_exampleBidderPool',
    },
  );

  assert.throws(
    () =>
      bidderCognitoConfig({
        APP_ENV: 'dev',
        BIDDER_COGNITO_APP_CLIENT_ID: 'bidder-client-id',
        BIDDER_COGNITO_ISSUER: 'not-a-url',
        BIDDER_COGNITO_USER_POOL_ID: 'us-east-1_exampleBidderPool',
      }),
    /Invalid URL/,
  );

  assert.throws(
    () =>
      bidderCognitoConfig({
        APP_ENV: 'dev',
        BIDDER_COGNITO_APP_CLIENT_ID: 'bidder-client-id',
        BIDDER_COGNITO_ISSUER:
          'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_exampleBidderPool',
      }),
    /BIDDER_COGNITO_USER_POOL_ID/,
  );
});

test('request log helper keeps a safe whitelisted structured shape', () => {
  const logFields = requestLogFields({
    request_id: 'request-safe-log',
    environment: 'test',
    action: 'GET /health',
    result: 'ok',
    status_code: 200,
    latency_ms: 12,
    error_code: null,
    host: '127.0.0.1',
    port: 3000,
  });

  assert.deepEqual(logFields, {
    request_id: 'request-safe-log',
    environment: 'test',
    action: 'GET /health',
    result: 'ok',
    status_code: 200,
    latency_ms: 12,
    error_code: null,
    host: '127.0.0.1',
    port: 3000,
  });

  assert.throws(
    () =>
      requestLogFields({
        request_id: 'request-safe-log',
        environment: 'test',
        action: 'GET /health',
        result: 'ok',
        status_code: 99,
      }),
    /Too small/,
  );
});

test('unhandled error code helper avoids logging raw error messages', () => {
  const error = new Error('postgres://auctionpro_app:local_password@localhost:5432/auctionpro');

  assert.equal(unhandledErrorCode(error), 'Error');
  assert.equal(unhandledErrorCode('plain string failure'), 'UNHANDLED_ERROR');
});
