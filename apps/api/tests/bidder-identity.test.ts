import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from 'pg';
import type { BidderPrincipal } from '../src/bidder-auth.ts';
import {
  bidderIdentityErrorResponse,
  BidderIdentityError,
  resolveBidderUserContext,
} from '../src/bidder-identity.ts';

const appDatabaseUrl =
  process.env.API_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://auctionpro_app:local_password@localhost:5432/auctionpro';
const migratorDatabaseUrl =
  process.env.MIGRATOR_DATABASE_URL ||
  'postgres://auctionpro_migrator:local_migrator_password@localhost:5432/auctionpro';
const bidderUserPoolId = 'test-bidder-pool';
const otherBidderUserPoolId = 'other-test-bidder-pool';
const bidderAppClientId = 'test-bidder-client';
const testEmails = [
  'api-bidder-map-active@example.test',
  'api-bidder-map-staff@example.test',
  'api-bidder-map-platform-admin@example.test',
  'api-bidder-map-suspended@example.test',
  'api-bidder-map-closed@example.test',
  'api-bidder-map-same-sub-bidder@example.test',
  'api-bidder-map-same-sub-other-pool@example.test',
];

const bidderEnv = {
  APP_ENV: 'test',
  BIDDER_COGNITO_APP_CLIENT_ID: bidderAppClientId,
  BIDDER_COGNITO_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/test-bidder-pool',
  BIDDER_COGNITO_USER_POOL_ID: bidderUserPoolId,
};

test.beforeEach(async () => {
  await withClient(migratorDatabaseUrl, async (client) => {
    await cleanupRows(client);
    await seedIdentityRows(client);
  });
});

test.afterEach(async () => {
  await withClient(migratorDatabaseUrl, cleanupRows);
});

test('bidder identity mapping resolves a bidder principal to a safe user context through app role', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    const context = await resolveBidderUserContext(bidderPrincipal('active-sub'), {
      client,
      env: bidderEnv,
    });
    const currentUser = await client.query('select current_user as current_user');

    assert.equal(currentUser.rows[0].current_user, 'auctionpro_app');
    assert.equal(context.cognitoSub, 'active-sub');
    assert.equal(context.email, 'api-bidder-map-active@example.test');
    assert.equal(context.firstName, 'Active');
    assert.equal(context.identityKind, 'bidder');
    assert.equal(context.lastName, 'Bidder');
    assert.equal(context.status, 'active');
    assert.equal(context.userPoolId, bidderUserPoolId);
    assert.match(context.userId, /^[0-9a-f-]{36}$/);
    assert.match(context.authIdentityId, /^[0-9a-f-]{36}$/);
  });
});

test('bidder identity mapping rejects missing identities and wrong identity kinds', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    await assert.rejects(
      resolveBidderUserContext(bidderPrincipal('missing-sub'), {
        client,
        env: bidderEnv,
      }),
      bidderIdentityError('bidder_identity_not_found'),
    );

    await assert.rejects(
      resolveBidderUserContext(bidderPrincipal('staff-sub'), {
        client,
        env: bidderEnv,
      }),
      bidderIdentityError('bidder_identity_wrong_kind'),
    );

    await assert.rejects(
      resolveBidderUserContext(bidderPrincipal('platform-admin-sub'), {
        client,
        env: bidderEnv,
      }),
      bidderIdentityError('bidder_identity_wrong_kind'),
    );
  });
});

test('bidder identity mapping rejects suspended and closed users', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    await assert.rejects(
      resolveBidderUserContext(bidderPrincipal('suspended-sub'), {
        client,
        env: bidderEnv,
      }),
      bidderIdentityError('bidder_user_suspended'),
    );

    await assert.rejects(
      resolveBidderUserContext(bidderPrincipal('closed-sub'), {
        client,
        env: bidderEnv,
      }),
      bidderIdentityError('bidder_user_closed'),
    );
  });
});

test('bidder identity mapping uses bidder user pool id with non-global Cognito subjects', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    const context = await resolveBidderUserContext(bidderPrincipal('same-sub'), {
      client,
      env: bidderEnv,
    });

    assert.equal(context.email, 'api-bidder-map-same-sub-bidder@example.test');
    assert.equal(context.userPoolId, bidderUserPoolId);
  });
});

test('bidder identity mapping returns stable safe error responses', () => {
  assert.deepEqual(
    bidderIdentityErrorResponse(
      new BidderIdentityError('bidder_identity_not_found'),
      'request-map',
    ),
    {
      body: {
        error: 'bidder_identity_not_found',
        request_id: 'request-map',
      },
      statusCode: 403,
    },
  );
});

async function withClient<T>(
  connectionString: string,
  callback: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function cleanupRows(client: Client): Promise<void> {
  await client.query(
    `
    delete from auth_identities
    where user_id in (
      select id
      from users
      where email = any($1::citext[])
    )
    `,
    [testEmails],
  );
  await client.query('delete from users where email = any($1::citext[])', [testEmails]);
}

async function seedIdentityRows(client: Client): Promise<void> {
  await insertUserAndIdentity(client, {
    cognitoSub: 'active-sub',
    email: 'api-bidder-map-active@example.test',
    firstName: 'Active',
    identityKind: 'bidder',
    lastName: 'Bidder',
    status: 'active',
    userPoolId: bidderUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'staff-sub',
    email: 'api-bidder-map-staff@example.test',
    firstName: 'Wrong',
    identityKind: 'staff',
    lastName: 'Kind',
    status: 'active',
    userPoolId: bidderUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'platform-admin-sub',
    email: 'api-bidder-map-platform-admin@example.test',
    firstName: 'Platform',
    identityKind: 'platform_admin',
    lastName: 'Admin',
    status: 'active',
    userPoolId: bidderUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'suspended-sub',
    email: 'api-bidder-map-suspended@example.test',
    firstName: 'Suspended',
    identityKind: 'bidder',
    lastName: 'Bidder',
    status: 'suspended',
    userPoolId: bidderUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'closed-sub',
    email: 'api-bidder-map-closed@example.test',
    firstName: 'Closed',
    identityKind: 'bidder',
    lastName: 'Bidder',
    status: 'closed',
    userPoolId: bidderUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'same-sub',
    email: 'api-bidder-map-same-sub-bidder@example.test',
    firstName: 'Same',
    identityKind: 'bidder',
    lastName: 'BidderPool',
    status: 'active',
    userPoolId: bidderUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'same-sub',
    email: 'api-bidder-map-same-sub-other-pool@example.test',
    firstName: 'Same',
    identityKind: 'bidder',
    lastName: 'OtherPool',
    status: 'active',
    userPoolId: otherBidderUserPoolId,
  });
}

async function insertUserAndIdentity(
  client: Client,
  fixture: {
    cognitoSub: string;
    email: string;
    firstName: string;
    identityKind: 'bidder' | 'platform_admin' | 'staff';
    lastName: string;
    status: 'active' | 'closed' | 'suspended';
    userPoolId: string;
  },
): Promise<void> {
  const userResult = await client.query(
    `
    insert into users (email, first_name, last_name, status)
    values ($1, $2, $3, $4)
    returning id
    `,
    [fixture.email, fixture.firstName, fixture.lastName, fixture.status],
  );

  await client.query(
    `
    insert into auth_identities (
      user_id,
      provider,
      cognito_user_pool_id,
      cognito_sub,
      identity_kind,
      email_at_provider
    )
    values ($1, 'cognito', $2, $3, $4, $5)
    `,
    [
      userResult.rows[0].id,
      fixture.userPoolId,
      fixture.cognitoSub,
      fixture.identityKind,
      fixture.email,
    ],
  );
}

function bidderPrincipal(cognitoSub: string): BidderPrincipal {
  return {
    clientId: bidderAppClientId,
    cognitoSub,
    provider: 'cognito',
    tokenUse: 'access',
    userPoolId: bidderUserPoolId,
  };
}

function bidderIdentityError(code: string): (error: unknown) => boolean {
  return (error: unknown) => error instanceof BidderIdentityError && error.code === code;
}
