import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authenticateBidder } from '../src/bidder-auth.ts';
import { authenticateStaff } from '../src/staff-auth.ts';

test('explicit bypass configuration cannot bypass deployed bidder or staff verification', async () => {
  for (const APP_ENV of ['dev', 'staging', 'production']) {
    const env = {
      APP_ENV, ENABLE_TEST_AUTH_BYPASS: '1',
      BIDDER_AUTH_TEST_BEARER_TOKEN: 'synthetic', BIDDER_COGNITO_APP_CLIENT_ID: 'bidder',
      BIDDER_COGNITO_ISSUER: 'https://example.test/bidder', BIDDER_COGNITO_USER_POOL_ID: 'bidder-pool',
      STAFF_AUTH_TEST_BEARER_TOKEN: 'synthetic', STAFF_COGNITO_APP_CLIENT_ID: 'staff',
      STAFF_COGNITO_ISSUER: 'https://example.test/staff', STAFF_COGNITO_USER_POOL_ID: 'staff-pool',
    };
    const verifier = { async verify(): Promise<never> { throw new Error('verifier called'); } };
    await assert.rejects(() => authenticateBidder({ authorization: 'Bearer synthetic' }, { env, verifier }), /verifier called/);
    await assert.rejects(() => authenticateStaff({ authorization: 'Bearer synthetic' }, { env, verifier }), /verifier called/);
  }
});
