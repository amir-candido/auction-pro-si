import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from 'pg';
import {
  resolveStaffUserContext,
  StaffIdentityError,
  staffIdentityErrorResponse,
} from '../src/staff-identity.ts';
import type { StaffPrincipal } from '../src/staff-auth.ts';

const appDatabaseUrl =
  process.env.API_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://auctionpro_app:local_password@localhost:5432/auctionpro';
const migratorDatabaseUrl =
  process.env.MIGRATOR_DATABASE_URL ||
  'postgres://auctionpro_migrator:local_migrator_password@localhost:5432/auctionpro';
const staffUserPoolId = 'test-staff-pool';
const otherStaffUserPoolId = 'other-test-staff-pool';
const staffAppClientId = 'test-staff-client';
const testEmails = [
  'api-staff-map-active@example.test',
  'api-staff-map-platform-admin@example.test',
  'api-staff-map-bidder@example.test',
  'api-staff-map-suspended@example.test',
  'api-staff-map-closed@example.test',
  'api-staff-map-same-sub-staff@example.test',
  'api-staff-map-same-sub-other-pool@example.test',
];

const staffEnv = {
  APP_ENV: 'test',
  STAFF_COGNITO_APP_CLIENT_ID: staffAppClientId,
  STAFF_COGNITO_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/test-staff-pool',
  STAFF_COGNITO_USER_POOL_ID: staffUserPoolId,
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

test('staff identity mapping resolves a staff principal to a safe user context through app role', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    const context = await resolveStaffUserContext(staffPrincipal('active-sub'), {
      client,
      env: staffEnv,
    });
    const currentUser = await client.query('select current_user as current_user');

    assert.equal(currentUser.rows[0].current_user, 'auctionpro_app');
    assert.equal(context.cognitoSub, 'active-sub');
    assert.equal(context.email, 'api-staff-map-active@example.test');
    assert.equal(context.firstName, 'Active');
    assert.equal(context.identityKind, 'staff');
    assert.equal(context.lastName, 'Staff');
    assert.equal(context.status, 'active');
    assert.equal(context.userPoolId, staffUserPoolId);
    assert.match(context.userId, /^[0-9a-f-]{36}$/);
    assert.match(context.authIdentityId, /^[0-9a-f-]{36}$/);
  });
});

test('staff identity mapping allows platform_admin identities without tenant authorization', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    const context = await resolveStaffUserContext(staffPrincipal('platform-admin-sub'), {
      client,
      env: staffEnv,
    });

    assert.equal(context.email, 'api-staff-map-platform-admin@example.test');
    assert.equal(context.identityKind, 'platform_admin');
  });
});

test('staff identity mapping rejects missing identities and wrong identity kinds', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    await assert.rejects(
      resolveStaffUserContext(staffPrincipal('missing-sub'), {
        client,
        env: staffEnv,
      }),
      staffIdentityError('staff_identity_not_found'),
    );

    await assert.rejects(
      resolveStaffUserContext(staffPrincipal('bidder-sub'), {
        client,
        env: staffEnv,
      }),
      staffIdentityError('staff_identity_wrong_kind'),
    );
  });
});

test('staff identity mapping rejects suspended and closed users', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    await assert.rejects(
      resolveStaffUserContext(staffPrincipal('suspended-sub'), {
        client,
        env: staffEnv,
      }),
      staffIdentityError('staff_user_suspended'),
    );

    await assert.rejects(
      resolveStaffUserContext(staffPrincipal('closed-sub'), {
        client,
        env: staffEnv,
      }),
      staffIdentityError('staff_user_closed'),
    );
  });
});

test('staff identity mapping uses staff user pool id with non-global Cognito subjects', async () => {
  await withClient(appDatabaseUrl, async (client) => {
    const context = await resolveStaffUserContext(staffPrincipal('same-sub'), {
      client,
      env: staffEnv,
    });

    assert.equal(context.email, 'api-staff-map-same-sub-staff@example.test');
    assert.equal(context.userPoolId, staffUserPoolId);
  });
});

test('staff identity mapping returns stable safe error responses', () => {
  assert.deepEqual(
    staffIdentityErrorResponse(new StaffIdentityError('staff_identity_not_found'), 'request-map'),
    {
      body: {
        error: 'staff_identity_not_found',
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
    email: 'api-staff-map-active@example.test',
    firstName: 'Active',
    identityKind: 'staff',
    lastName: 'Staff',
    status: 'active',
    userPoolId: staffUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'platform-admin-sub',
    email: 'api-staff-map-platform-admin@example.test',
    firstName: 'Platform',
    identityKind: 'platform_admin',
    lastName: 'Admin',
    status: 'active',
    userPoolId: staffUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'bidder-sub',
    email: 'api-staff-map-bidder@example.test',
    firstName: 'Wrong',
    identityKind: 'bidder',
    lastName: 'Kind',
    status: 'active',
    userPoolId: staffUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'suspended-sub',
    email: 'api-staff-map-suspended@example.test',
    firstName: 'Suspended',
    identityKind: 'staff',
    lastName: 'Staff',
    status: 'suspended',
    userPoolId: staffUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'closed-sub',
    email: 'api-staff-map-closed@example.test',
    firstName: 'Closed',
    identityKind: 'staff',
    lastName: 'Staff',
    status: 'closed',
    userPoolId: staffUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'same-sub',
    email: 'api-staff-map-same-sub-staff@example.test',
    firstName: 'Same',
    identityKind: 'staff',
    lastName: 'StaffPool',
    status: 'active',
    userPoolId: staffUserPoolId,
  });
  await insertUserAndIdentity(client, {
    cognitoSub: 'same-sub',
    email: 'api-staff-map-same-sub-other-pool@example.test',
    firstName: 'Same',
    identityKind: 'staff',
    lastName: 'OtherPool',
    status: 'active',
    userPoolId: otherStaffUserPoolId,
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

function staffPrincipal(cognitoSub: string): StaffPrincipal {
  return {
    clientId: staffAppClientId,
    cognitoSub,
    provider: 'cognito',
    tokenUse: 'access',
    userPoolId: staffUserPoolId,
  };
}

function staffIdentityError(code: string): (error: unknown) => boolean {
  return (error: unknown) => error instanceof StaffIdentityError && error.code === code;
}
