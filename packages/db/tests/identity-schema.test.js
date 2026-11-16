const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['identity-tenant-a', 'identity-tenant-b'];
const testEmails = [
  'identity-active@example.test',
  'identity-suspended@example.test',
  'identity-closed@example.test',
  'identity-staff-a@example.test',
  'identity-staff-b@example.test',
  'identity-duplicate@example.test',
];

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

async function withRollback(client, callback) {
  await client.query('begin');

  try {
    await callback();
  } finally {
    await client.query('rollback');
  }
}

async function assertRejectsWithSavepoint(client, queryPromiseFactory, expectedError) {
  await client.query('savepoint expected_error');

  try {
    await assert.rejects(queryPromiseFactory(), expectedError);
  } finally {
    await client.query('rollback to savepoint expected_error');
    await client.query('release savepoint expected_error');
  }
}

async function cleanupIdentityRows(client) {
  const tenantResult = await client.query(
    `
    select id, slug
    from tenants
    where slug = any($1::text[])
    `,
    [testTenantSlugs],
  );

  for (const tenant of tenantResult.rows) {
    await client.query('begin');

    try {
      await setLocalTenantContext(client, {
        tenantId: tenant.id,
        actorType: 'system',
        requestId: `identity-cleanup-${tenant.slug}`,
      });
      await client.query(
        `
        delete from staff_memberships
        where tenant_id = $1
        or user_id in (
          select id
          from users
          where email = any($2::citext[])
        )
        `,
        [tenant.id, testEmails],
      );
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    }
  }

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
  await client.query('delete from tenants where slug = any($1::text[])', [testTenantSlugs]);
}

async function createTenant(client, slug, companyName) {
  const result = await client.query(
    `
    insert into tenants (slug, company_name)
    values ($1, $2)
    returning id
    `,
    [slug, companyName],
  );

  return result.rows[0].id;
}

async function createUser(client, email, status = 'active') {
  const result = await client.query(
    `
    insert into users (email, status)
    values ($1, $2)
    returning id
    `,
    [email, status],
  );

  return result.rows[0].id;
}

async function visibleMemberships(client, tenantId, requestId) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId,
      actorType: 'staff_user',
      requestId,
    });

    const result = await client.query(
      `
      select t.slug, u.email::text as email, sm.role, sm.status
      from staff_memberships sm
      join tenants t on t.id = sm.tenant_id
      join users u on u.id = sm.user_id
      where t.slug = any($1::text[])
      order by t.slug, u.email::text
    `,
      [testTenantSlugs],
    );

    await client.query('commit');
    return result.rows;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

test('identity migration creates citext extension and canonical identity tables', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const extension = await client.query("select 1 from pg_extension where extname = 'citext'");
    assert.equal(extension.rowCount, 1);

    const usersColumns = await client.query(`
      select column_name, udt_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'users'
      order by ordinal_position
    `);

    assert.deepEqual(
      usersColumns.rows.map((row) => row.column_name),
      [
        'id',
        'email',
        'first_name',
        'last_name',
        'phone',
        'status',
        'last_login_at',
        'created_at',
        'updated_at',
      ],
    );
    assert.equal(usersColumns.rows.find((row) => row.column_name === 'email').udt_name, 'citext');

    const authColumns = await client.query(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'auth_identities'
      order by ordinal_position
    `);

    assert.deepEqual(
      authColumns.rows.map((row) => row.column_name),
      [
        'id',
        'user_id',
        'provider',
        'cognito_user_pool_id',
        'cognito_sub',
        'identity_kind',
        'email_at_provider',
        'created_at',
        'last_seen_at',
      ],
    );

    const staffColumns = await client.query(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'staff_memberships'
      order by ordinal_position
    `);

    assert.deepEqual(
      staffColumns.rows.map((row) => row.column_name),
      [
        'id',
        'tenant_id',
        'user_id',
        'role',
        'status',
        'invited_by_user_id',
        'invited_at',
        'accepted_at',
        'disabled_at',
        'created_at',
        'updated_at',
      ],
    );
  });
});

test('identity constraints enforce canonical statuses, roles, and identity boundaries', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await cleanupIdentityRows(client);

    await withRollback(client, async () => {
      const tenantId = await createTenant(client, 'identity-tenant-a', 'Identity Tenant A');
      await setLocalTenantContext(client, {
        tenantId,
        actorType: 'system',
        requestId: 'identity-constraints',
      });

      for (const status of ['active', 'suspended', 'closed']) {
        await createUser(client, `identity-${status}@example.test`, status);
      }

      await assertRejectsWithSavepoint(
        client,
        () => createUser(client, 'identity-archived@example.test', 'archived'),
        /users_status_chk/,
      );

      const userId = await createUser(client, 'identity-staff-a@example.test');

      for (const identityKind of ['bidder', 'staff', 'platform_admin']) {
        await client.query(
          `
          insert into auth_identities (
            user_id,
            provider,
            cognito_user_pool_id,
            cognito_sub,
            identity_kind
          )
          values ($1, 'cognito', 'pool-a', $2, $3)
          `,
          [userId, `sub-${identityKind}`, identityKind],
        );
      }

      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            `
            insert into auth_identities (
              user_id,
              provider,
              cognito_user_pool_id,
              cognito_sub,
              identity_kind
            )
            values ($1, 'password', 'pool-a', 'sub-password', 'staff')
            `,
            [userId],
          ),
        /auth_identities_provider_chk/,
      );

      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            `
            insert into auth_identities (
              user_id,
              provider,
              cognito_user_pool_id,
              cognito_sub,
              identity_kind
            )
            values ($1, 'cognito', 'pool-a', 'sub-admin', 'admin')
            `,
            [userId],
          ),
        /auth_identities_kind_chk/,
      );

      await client.query(
        `
        insert into auth_identities (
          user_id,
          provider,
          cognito_user_pool_id,
          cognito_sub,
          identity_kind
        )
        values ($1, 'cognito', 'pool-unique', 'same-sub', 'staff')
        `,
        [userId],
      );

      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            `
            insert into auth_identities (
              user_id,
              provider,
              cognito_user_pool_id,
              cognito_sub,
              identity_kind
            )
            values ($1, 'cognito', 'pool-unique', 'same-sub', 'staff')
            `,
            [userId],
          ),
        /auth_identities_provider_subject_idx/,
      );

      await client.query(
        `
        insert into auth_identities (
          user_id,
          provider,
          cognito_user_pool_id,
          cognito_sub,
          identity_kind
        )
        values ($1, 'cognito', 'different-pool', 'same-sub', 'staff')
        `,
        [userId],
      );

      for (const role of [
        'account_owner',
        'auction_manager',
        'finance_staff',
        'support_operator',
      ]) {
        const roleUserId = await createUser(client, `identity-${role}@example.test`);
        await client.query(
          `
          insert into staff_memberships (tenant_id, user_id, role, status)
          values ($1, $2, $3, 'active')
          `,
          [tenantId, roleUserId, role],
        );
      }

      const statusUserIds = [];
      for (const status of ['invited', 'active', 'disabled', 'removed']) {
        const statusUserId = await createUser(client, `identity-membership-${status}@example.test`);
        statusUserIds.push(statusUserId);
        await client.query(
          `
          insert into staff_memberships (tenant_id, user_id, role, status)
          values ($1, $2, 'auction_manager', $3)
          `,
          [tenantId, statusUserId, status],
        );
      }

      const invalidRoleUserId = await createUser(client, 'identity-invalid-role@example.test');
      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            `
            insert into staff_memberships (tenant_id, user_id, role, status)
            values ($1, $2, 'super_admin', 'active')
            `,
            [tenantId, invalidRoleUserId],
          ),
        /staff_memberships_role_chk/,
      );

      const invalidStatusUserId = await createUser(client, 'identity-invalid-status@example.test');
      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            `
            insert into staff_memberships (tenant_id, user_id, role, status)
            values ($1, $2, 'auction_manager', 'archived')
            `,
            [tenantId, invalidStatusUserId],
          ),
        /staff_memberships_status_chk/,
      );

      await client.query(
        `
        insert into staff_memberships (tenant_id, user_id, role, status)
        values ($1, $2, 'auction_manager', 'active')
        `,
        [tenantId, userId],
      );

      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            `
            insert into staff_memberships (tenant_id, user_id, role, status)
            values ($1, $2, 'auction_manager', 'active')
            `,
            [tenantId, userId],
          ),
        /staff_memberships_tenant_id_user_id_key/,
      );
    });
  });
});

test('identity tables have expected grants, ownership, indexes, and no staff_roles table', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const tables = await client.query(`
      select
        c.relname,
        pg_get_userbyid(c.relowner) as owner,
        c.relrowsecurity as rls_enabled,
        c.relforcerowsecurity as rls_forced
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('users', 'auth_identities', 'staff_memberships', 'staff_roles')
      order by c.relname
    `);

    assert.deepEqual(
      tables.rows.map((row) => row.relname),
      ['auth_identities', 'staff_memberships', 'users'],
    );

    for (const table of tables.rows) {
      assert.equal(table.owner, 'auctionpro_migrator');
    }

    assert.deepEqual(
      tables.rows.find((row) => row.relname === 'staff_memberships'),
      {
        relname: 'staff_memberships',
        owner: 'auctionpro_migrator',
        rls_enabled: true,
        rls_forced: true,
      },
    );
    assert.equal(tables.rows.find((row) => row.relname === 'users').rls_enabled, false);
    assert.equal(tables.rows.find((row) => row.relname === 'auth_identities').rls_enabled, false);

    const grants = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'users', 'select') as app_can_select_users,
        has_table_privilege('auctionpro_app', 'users', 'insert') as app_can_insert_users,
        has_table_privilege('auctionpro_app', 'auth_identities', 'select') as app_can_select_auth,
        has_table_privilege('auctionpro_app', 'auth_identities', 'insert') as app_can_insert_auth,
        has_table_privilege('auctionpro_app', 'staff_memberships', 'select') as app_can_select_staff,
        has_table_privilege('auctionpro_app', 'staff_memberships', 'insert') as app_can_insert_staff,
        has_table_privilege('auctionpro_worker', 'staff_memberships', 'select') as worker_can_select_staff
    `);

    assert.deepEqual(grants.rows[0], {
      app_can_select_users: true,
      app_can_insert_users: false,
      app_can_select_auth: true,
      app_can_insert_auth: false,
      app_can_select_staff: true,
      app_can_insert_staff: false,
      worker_can_select_staff: false,
    });

    const indexResult = await client.query(`
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and tablename in ('auth_identities', 'staff_memberships')
        and indexname in (
          'auth_identities_provider_subject_idx',
          'staff_memberships_user_idx',
          'staff_memberships_tenant_role_idx'
        )
      order by indexname
    `);

    assert.deepEqual(
      indexResult.rows.map((row) => row.indexname),
      [
        'auth_identities_provider_subject_idx',
        'staff_memberships_tenant_role_idx',
        'staff_memberships_user_idx',
      ],
    );
  });
});

test('staff_memberships RLS isolates rows by transaction-local tenant context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    await cleanupIdentityRows(migratorClient);

    try {
      const tenantAId = await createTenant(
        migratorClient,
        'identity-tenant-a',
        'Identity Tenant A',
      );
      const tenantBId = await createTenant(
        migratorClient,
        'identity-tenant-b',
        'Identity Tenant B',
      );
      const userAId = await createUser(migratorClient, 'identity-staff-a@example.test');
      const userBId = await createUser(migratorClient, 'identity-staff-b@example.test');

      await migratorClient.query('begin');

      try {
        await setLocalTenantContext(migratorClient, {
          tenantId: tenantAId,
          actorType: 'system',
          requestId: 'staff-memberships-seed-a',
        });
        await migratorClient.query(
          `
          insert into staff_memberships (tenant_id, user_id, role, status)
          values ($1, $2, 'auction_manager', 'active')
          `,
          [tenantAId, userAId],
        );

        await setLocalTenantContext(migratorClient, {
          tenantId: tenantBId,
          actorType: 'system',
          requestId: 'staff-memberships-seed-b',
        });
        await migratorClient.query(
          `
          insert into staff_memberships (tenant_id, user_id, role, status)
          values ($1, $2, 'finance_staff', 'active')
          `,
          [tenantBId, userBId],
        );

        await migratorClient.query('commit');
      } catch (error) {
        await migratorClient.query('rollback').catch(() => {});
        throw error;
      }

      await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
        assert.deepEqual(
          await visibleMemberships(appClient, tenantAId, 'staff-memberships-read-a'),
          [
            {
              slug: 'identity-tenant-a',
              email: 'identity-staff-a@example.test',
              role: 'auction_manager',
              status: 'active',
            },
          ],
        );

        assert.deepEqual(
          await visibleMemberships(appClient, tenantBId, 'staff-memberships-read-b'),
          [
            {
              slug: 'identity-tenant-b',
              email: 'identity-staff-b@example.test',
              role: 'finance_staff',
              status: 'active',
            },
          ],
        );

        const missingContext = await appClient.query(`
          select tenant_id, user_id
          from staff_memberships
        `);
        assert.deepEqual(missingContext.rows, []);
      });
    } finally {
      await cleanupIdentityRows(migratorClient);
    }
  });
});
