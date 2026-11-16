#!/usr/bin/env node

const util = require('node:util');
const { Client } = require('pg');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');

const defaultStaffUserPoolId = 'local-staff-user-pool-id';

function staffSeedRows() {
  return [
    {
      key: 'staff-user-a',
      email: 'staff-user-a@example.test',
      firstName: 'Staff',
      lastName: 'User A',
      cognitoSub: process.env.DEV_STAFF_USER_A_COGNITO_SUB || 'local-staff-user-a-sub',
      memberships: [{ tenantSlug: 'tenant-a', role: 'auction_manager', status: 'active' }],
    },
    {
      key: 'staff-user-b',
      email: 'staff-user-b@example.test',
      firstName: 'Staff',
      lastName: 'User B',
      cognitoSub: process.env.DEV_STAFF_USER_B_COGNITO_SUB || 'local-staff-user-b-sub',
      memberships: [{ tenantSlug: 'tenant-b', role: 'finance_staff', status: 'active' }],
    },
    {
      key: 'staff-disabled-a',
      email: 'staff-disabled-a@example.test',
      firstName: 'Disabled',
      lastName: 'Staff A',
      cognitoSub: process.env.DEV_STAFF_DISABLED_A_COGNITO_SUB || 'local-staff-disabled-a-sub',
      memberships: [{ tenantSlug: 'tenant-a', role: 'support_operator', status: 'disabled' }],
    },
  ];
}

async function setTenantContext(client, tenantId, requestId) {
  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', 'system', true),
      set_config('app.current_actor_user_id', '', true),
      set_config('app.current_request_id', $2, true)
    `,
    [tenantId, requestId],
  );
}

async function upsertUser(client, staffUser) {
  const result = await client.query(
    `
    insert into users (email, first_name, last_name, status, updated_at)
    values ($1, $2, $3, 'active', now())
    on conflict (email) do update
    set
      first_name = excluded.first_name,
      last_name = excluded.last_name,
      status = excluded.status,
      updated_at = now()
    returning id
    `,
    [staffUser.email, staffUser.firstName, staffUser.lastName],
  );

  return result.rows[0].id;
}

async function seedDevStaff(options = {}) {
  if (options.loadEnvironment !== false) {
    loadDotEnv();
  }

  const connectionString =
    options.connectionString || process.env.MIGRATOR_DATABASE_URL || process.env.DATABASE_URL;

  if (!connectionString && !options.client) {
    throw new Error('Set MIGRATOR_DATABASE_URL or DATABASE_URL before running dev staff seeds.');
  }

  const ownsClient = !options.client;
  const client = options.client || new Client({ connectionString });
  const userPoolId = process.env.STAFF_COGNITO_USER_POOL_ID || defaultStaffUserPoolId;
  const staffUsers = staffSeedRows();

  if (ownsClient) {
    await client.connect();
  }

  try {
    const tenantResult = await client.query(
      `
      select slug, id
      from tenants
      where slug = any($1::text[])
      order by slug
      `,
      [['tenant-a', 'tenant-b']],
    );
    const tenants = new Map(tenantResult.rows.map((row) => [row.slug, row.id]));

    for (const slug of ['tenant-a', 'tenant-b']) {
      if (!tenants.has(slug)) {
        throw new Error(`Missing dev tenant ${slug}; run npm run db:seed:dev-tenants first.`);
      }
    }

    await client.query('begin');

    try {
      const seededUsers = [];

      for (const staffUser of staffUsers) {
        const userId = await upsertUser(client, staffUser);
        seededUsers.push({ ...staffUser, userId });
      }

      const userIds = seededUsers.map((staffUser) => staffUser.userId);

      await client.query(
        `
        delete from auth_identities
        where provider = 'cognito'
          and identity_kind = 'staff'
          and user_id = any($1::uuid[])
        `,
        [userIds],
      );

      for (const staffUser of seededUsers) {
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
          values ($1, 'cognito', $2, $3, 'staff', $4)
          `,
          [staffUser.userId, userPoolId, staffUser.cognitoSub, staffUser.email],
        );
      }

      for (const tenantSlug of ['tenant-a', 'tenant-b']) {
        const tenantId = tenants.get(tenantSlug);

        await setTenantContext(client, tenantId, `dev-staff-seed-${tenantSlug}`);
        await client.query(
          `
          delete from staff_memberships
          where tenant_id = $1
            and user_id = any($2::uuid[])
          `,
          [tenantId, userIds],
        );

        for (const staffUser of seededUsers) {
          const membership = staffUser.memberships.find((item) => item.tenantSlug === tenantSlug);

          if (!membership) {
            continue;
          }

          await client.query(
            `
            insert into staff_memberships (
              tenant_id,
              user_id,
              role,
              status,
              invited_at,
              accepted_at,
              disabled_at,
              updated_at
            )
            values (
              $1,
              $2,
              $3,
              $4,
              now(),
              case when $4 = 'active' then now() else null end,
              case when $4 = 'disabled' then now() else null end,
              now()
            )
            `,
            [tenantId, staffUser.userId, membership.role, membership.status],
          );
        }
      }

      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }

    console.log(
      `Seeded dev staff users and memberships for tenant-a and tenant-b using staff pool ${userPoolId}.`,
    );
  } finally {
    if (ownsClient) {
      await client.end();
    }
  }
}

async function seedGuardedDevStaff() {
  loadDotEnv();

  const connectionString = process.env.MIGRATOR_DATABASE_URL;

  assertDevDatabaseTarget({
    connectionString,
    requiredUser: 'auctionpro_migrator',
    variableName: 'MIGRATOR_DATABASE_URL',
  });

  await seedDevStaff({
    connectionString,
    loadEnvironment: false,
  });
}

if (require.main === module) {
  seedGuardedDevStaff().catch((error) => {
    const details = error.stack || error.message || util.inspect(error);
    console.error(`Dev staff seed failed: ${details}`);
    process.exitCode = 1;
  });
}

module.exports = {
  defaultStaffUserPoolId,
  seedDevStaff,
  staffSeedRows,
};
