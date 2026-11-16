import assert from 'node:assert/strict';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import test from 'node:test';
import {
  configureDatabaseConnection,
  resetDatabaseConnectionConfigurationForTests,
} from '../src/lambda.ts';

const originalEnv = { ...process.env };
const originalDateNow = Date.now;
const originalSecretsSend = SecretsManagerClient.prototype.send;

test.afterEach(() => {
  process.env = { ...originalEnv };
  Date.now = originalDateNow;
  SecretsManagerClient.prototype.send = originalSecretsSend;
  resetDatabaseConnectionConfigurationForTests();
});

test('API Lambda database URL reuses secret-derived connection string within TTL', async () => {
  useDeployedDatabaseEnv();
  let currentTimeMs = 1_000;
  let fetchCount = 0;
  Date.now = () => currentTimeMs;
  SecretsManagerClient.prototype.send = async () => {
    fetchCount += 1;
    return {
      SecretString: JSON.stringify({
        password: `app-password-${fetchCount}`,
        username: 'auctionpro_app',
      }),
    } as never;
  };

  await configureDatabaseConnection();
  const first = process.env.API_DATABASE_URL;
  currentTimeMs += 60_000;
  await configureDatabaseConnection();

  assert.equal(fetchCount, 1);
  assert.equal(process.env.API_DATABASE_URL, first);
  assert.match(process.env.API_DATABASE_URL || '', /app-password-1/);
});

test('API Lambda database URL refreshes secret-derived connection string after TTL', async () => {
  useDeployedDatabaseEnv();
  let currentTimeMs = 1_000;
  let fetchCount = 0;
  Date.now = () => currentTimeMs;
  SecretsManagerClient.prototype.send = async () => {
    fetchCount += 1;
    return {
      SecretString: JSON.stringify({
        password: `app-password-${fetchCount}`,
        username: 'auctionpro_app',
      }),
    } as never;
  };

  await configureDatabaseConnection();
  const first = process.env.API_DATABASE_URL;
  currentTimeMs += 5 * 60 * 1000 + 1;
  await configureDatabaseConnection();

  assert.equal(fetchCount, 2);
  assert.notEqual(process.env.API_DATABASE_URL, first);
  assert.match(process.env.API_DATABASE_URL || '', /app-password-2/);
});

test('API Lambda database URL prefers explicit env URL without reading Secrets Manager', async () => {
  process.env = {
    ...originalEnv,
    API_DATABASE_URL: 'postgres://explicit-api@example.test/auctionpro',
    APP_ENV: 'dev',
  };
  SecretsManagerClient.prototype.send = async () => {
    throw new Error('Secrets Manager should not be called for explicit API URL.');
  };

  await configureDatabaseConnection();

  assert.equal(process.env.API_DATABASE_URL, 'postgres://explicit-api@example.test/auctionpro');
});

function useDeployedDatabaseEnv(): void {
  process.env = {
    ...originalEnv,
    APP_ENV: 'dev',
    DB_NAME: 'auctionpro',
    DB_PORT: '5432',
    DB_PROXY_ENDPOINT: 'proxy.example.test',
    DB_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:app',
  };
  delete process.env.API_DATABASE_URL;
  delete process.env.DATABASE_URL;
}
