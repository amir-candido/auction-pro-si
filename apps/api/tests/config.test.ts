import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.ts';

const valid = {
  DATABASE_URL: 'postgresql://bidder_read@127.0.0.1:55432/auctionpro_test',
  COGNITO_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_synthetic',
  COGNITO_CLIENT_ID: 'synthetic-client',
  TRUSTED_HOSTS: 'api.example.test,localhost',
};

test('startup requires explicit database, Cognito and trusted-host configuration', () => {
  const config = readConfig(valid);
  assert.equal(config.issuer, valid.COGNITO_ISSUER);
  assert.deepEqual(config.trustedHosts, ['api.example.test', 'localhost']);
  for (const key of Object.keys(valid)) {
    assert.throws(() => readConfig({ ...valid, [key]: '' }));
  }
  assert.throws(() => readConfig({ ...valid, COGNITO_ISSUER: 'https://attacker.example/pool' }));
  assert.throws(() => readConfig({ ...valid, TRUSTED_HOSTS: 'api.example.test/path' }));
});
