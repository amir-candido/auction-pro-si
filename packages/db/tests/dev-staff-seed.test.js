const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');
const { defaultStaffUserPoolId, staffSeedRows } = require('../../../scripts/db-seed-dev-staff');

loadDotEnv();

function connectionStringFor(name) {
  const connectionString = process.env[name];

  if (!connectionString) {
    throw new Error(`Set ${name} before running database tests.`);
  }

  return connectionString;
}

async function withClient(connectionString, callback) {
  const client = new Client({ connectionString });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function visibleDevStaffMemberships(client, tenantSlug) {
  const tenantResult = await client.query('select id from tenants where slug = $1', [tenantSlug]);
  assert.equal(tenantResult.rowCount, 1, `expected ${tenantSlug} to exist`);

  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId: tenantResult.rows[0].id,
      actorType: 'staff_user',
      requestId: `dev-staff-seed-test-${tenantSlug}`,
    });

    const result = await client.query(
      `
      select u.email::text as email, sm.role, sm.status
      from staff_memberships sm
      join users u on u.id = sm.user_id
      where u.email = any($1::citext[])
      order by u.email::text
      `,
      [staffSeedRows().map((staffUser) => staffUser.email)],
    );

    await client.query('commit');
    return result.rows;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

test('dev staff seed creates staff users with Cognito auth identity mappings', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const expectedPoolId = process.env.STAFF_COGNITO_USER_POOL_ID || defaultStaffUserPoolId;
    const expectedStaffUsers = staffSeedRows();

    const result = await client.query(
      `
      select
        u.email::text as email,
        u.status,
        ai.provider,
        ai.cognito_user_pool_id,
        ai.cognito_sub,
        ai.identity_kind,
        ai.email_at_provider::text as email_at_provider
      from users u
      join auth_identities ai on ai.user_id = u.id
      where u.email = any($1::citext[])
      order by u.email::text
      `,
      [expectedStaffUsers.map((staffUser) => staffUser.email)],
    );

    assert.deepEqual(
      result.rows,
      expectedStaffUsers
        .map((staffUser) => ({
          email: staffUser.email,
          status: 'active',
          provider: 'cognito',
          cognito_user_pool_id: expectedPoolId,
          cognito_sub: staffUser.cognitoSub,
          identity_kind: 'staff',
          email_at_provider: staffUser.email,
        }))
        .sort((left, right) => left.email.localeCompare(right.email)),
    );
  });
});

test('dev staff seed creates separate tenant-scoped staff membership scenarios', async () => {
  await withClient(connectionStringFor('DATABASE_URL'), async (client) => {
    assert.deepEqual(await visibleDevStaffMemberships(client, 'tenant-a'), [
      {
        email: 'staff-disabled-a@example.test',
        role: 'support_operator',
        status: 'disabled',
      },
      {
        email: 'staff-user-a@example.test',
        role: 'auction_manager',
        status: 'active',
      },
    ]);

    assert.deepEqual(await visibleDevStaffMemberships(client, 'tenant-b'), [
      {
        email: 'staff-user-b@example.test',
        role: 'finance_staff',
        status: 'active',
      },
    ]);

    const missingContext = await client.query(
      `
      select u.email::text as email
      from staff_memberships sm
      join users u on u.id = sm.user_id
      where u.email = any($1::citext[])
      `,
      [staffSeedRows().map((staffUser) => staffUser.email)],
    );
    assert.deepEqual(missingContext.rows, []);
  });
});
