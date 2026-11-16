import assert from 'node:assert/strict';
import { Pool } from 'pg';
import test from 'node:test';
import {
  apiDatabaseClient,
  apiDatabasePoolCountForTests,
  resetApiDatabasePoolsForTests,
} from '../src/db.ts';

const originalEnv = { ...process.env };
const originalPoolConnect = Pool.prototype.connect;
const originalPoolEnd = Pool.prototype.end;

test.afterEach(async () => {
  process.env = { ...originalEnv };
  Pool.prototype.connect = originalPoolConnect;
  Pool.prototype.end = originalPoolEnd;
  await resetApiDatabasePoolsForTests();
});

test('API database client releases pooled clients and reuses pool by connection string', async () => {
  let releaseCount = 0;
  Pool.prototype.connect = async () =>
    ({
      async query() {
        return { rows: [] };
      },
      release() {
        releaseCount += 1;
      },
    }) as never;
  Pool.prototype.end = async () => undefined;
  process.env = {
    ...originalEnv,
    API_DATABASE_URL: 'postgres://auctionpro_app:password@localhost:5432/auctionpro',
    APP_ENV: 'test',
  };

  const first = await apiDatabaseClient();
  await first.end();
  await first.end();

  const second = await apiDatabaseClient();
  await second.end();

  assert.equal(releaseCount, 2);
  assert.equal(apiDatabasePoolCountForTests(), 1);
});

test('API database pools are keyed by connection string and reset cleanly', async () => {
  let poolEndCount = 0;
  Pool.prototype.connect = async () =>
    ({
      async query() {
        return { rows: [] };
      },
      release() {},
    }) as never;
  Pool.prototype.end = async () => {
    poolEndCount += 1;
  };

  const first = await apiDatabaseClient({
    ...originalEnv,
    API_DATABASE_URL: 'postgres://auctionpro_app:password-a@localhost:5432/auctionpro',
    APP_ENV: 'test',
  });
  await first.end();
  const second = await apiDatabaseClient({
    ...originalEnv,
    API_DATABASE_URL: 'postgres://auctionpro_app:password-b@localhost:5432/auctionpro',
    APP_ENV: 'test',
  });
  await second.end();

  assert.equal(apiDatabasePoolCountForTests(), 2);

  await resetApiDatabasePoolsForTests();

  assert.equal(apiDatabasePoolCountForTests(), 0);
  assert.equal(poolEndCount, 2);
});
