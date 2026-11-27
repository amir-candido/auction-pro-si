import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from 'pg';
import {
  authorizeStaffTenantContext,
  StaffTenantContextError,
  staffTenantIdFromPath,
} from '../src/staff-tenant-context.ts';
import type { StaffUserContext } from '../src/staff-identity.ts';

const appDatabaseUrl =
  process.env.API_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://auctionpro_app:local_password@localhost:5432/auctionpro';
const migratorDatabaseUrl =
  process.env.MIGRATOR_DATABASE_URL ||
  'postgres://auctionpro_migrator:local_migrator_password@localhost:5432/auctionpro';
const tenantSlugs = [
  'api-staff-authz-active-a',
  'api-staff-authz-active-b',
  'api-staff-authz-suspended',
];
const userEmails = [
  'api-staff-authz-active@example.test',
  'api-staff-authz-disabled@example.test',
  'api-staff-authz-invited@example.test',
  'api-staff-authz-removed@example.test',
  'api-staff-authz-none@example.test',
  'api-staff-authz-suspended-tenant@example.test',
];

interface TestFixtures {
  tenants: Record<string, string>;
  users: Record<string, string>;
}

test.beforeEach(async () => {
  await withClient(migratorDatabaseUrl, async (client) => {
    await cleanupRows(client);
    await seedRows(client);
  });
});

test.afterEach(async () => {
  await withClient(migratorDatabaseUrl, cleanupRows);
});

test('staff tenant path convention extracts tenant id from /staff/tenants/{tenantId}/...', () => {
  const tenantId = '00000000-0000-4000-8000-000000000001';

  assert.equal(staffTenantIdFromPath(`/staff/tenants/${tenantId}/auctions`), tenantId);
  assert.equal(staffTenantIdFromPath(`/staff/tenants/${tenantId}`), tenantId);
  assert.equal(staffTenantIdFromPath('/staff/tenants/not-a-uuid/auctions'), null);
  assert.equal(staffTenantIdFromPath('/staff/tenant/00000000-0000-4000-8000-000000000001'), null);
});

test('staff tenant authorization returns context and preserves SET LOCAL values in transaction', async () => {
  const fixtures = await currentFixtures();

  await withClient(appDatabaseUrl, async (client) => {
    await client.query('begin');

    try {
      const context = await authorizeStaffTenantContext(staffUser(fixtures.users.active), {
        client,
        requestId: 'staff-authz-active-a',
        selectedTenantId: fixtures.tenants['api-staff-authz-active-a'],
      });
      const settings = await client.query(
        `
        select
          current_setting('app.current_tenant_id', true) as tenant_id,
          current_setting('app.current_actor_type', true) as actor_type,
          current_setting('app.current_actor_user_id', true) as actor_user_id,
          current_setting('app.current_request_id', true) as request_id
        `,
      );
      const visibleMemberships = await client.query(
        `
        select id::text
        from staff_memberships
        where user_id = $1
        order by id
        `,
        [fixtures.users.active],
      );

      assert.equal(context.tenantId, fixtures.tenants['api-staff-authz-active-a']);
      assert.equal(context.slug, 'api-staff-authz-active-a');
      assert.equal(context.companyName, 'API Staff Authz Active A');
      assert.equal(context.role, 'auction_manager');
      assert.equal(context.userId, fixtures.users.active);
      assert.match(context.membershipId, /^[0-9a-f-]{36}$/);
      assert.equal(context.requestId, 'staff-authz-active-a');
      assert.deepEqual(settings.rows[0], {
        tenant_id: fixtures.tenants['api-staff-authz-active-a'],
        actor_type: 'staff_user',
        actor_user_id: fixtures.users.active,
        request_id: 'staff-authz-active-a',
      });
      assert.deepEqual(
        visibleMemberships.rows.map((row) => row.id),
        [context.membershipId],
      );

      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }

    const reset = await client.query(
      "select current_setting('app.current_tenant_id', true) as tenant_id",
    );

    assert.equal(reset.rows[0].tenant_id, '');
  });
});

test('staff tenant authorization rejects missing, invalid, and unknown tenant context', async () => {
  const fixtures = await currentFixtures();

  await withClient(appDatabaseUrl, async (client) => {
    await assertStaffTenantError(
      client,
      fixtures.users.active,
      null,
      'staff_tenant_context_missing',
    );
    await assertStaffTenantError(
      client,
      fixtures.users.active,
      'not-a-uuid',
      'staff_tenant_context_invalid',
    );
    await assertStaffTenantError(
      client,
      fixtures.users.active,
      '00000000-0000-4000-8000-000000000999',
      'staff_tenant_not_found',
    );
  });
});

test('staff transaction context is cleared after rollback on a reused connection', async () => {
  const fixtures = await currentFixtures();

  await withClient(appDatabaseUrl, async (client) => {
    await client.query('begin');
    await authorizeStaffTenantContext(staffUser(fixtures.users.active), {
      client,
      requestId: 'staff-authz-rollback-reset',
      selectedTenantId: fixtures.tenants['api-staff-authz-active-a'],
    });
    await client.query('rollback');

    const settings = await client.query(`
      select current_setting('app.current_tenant_id', true) as tenant_id,
             current_setting('app.current_actor_type', true) as actor_type,
             current_setting('app.current_actor_user_id', true) as actor_user_id,
             current_setting('app.current_request_id', true) as request_id
    `);
    for (const value of Object.values(settings.rows[0])) {
      assert.ok(value === '' || value === null);
    }
  });
});

test('staff tenant authorization rejects no membership and cross-tenant access', async () => {
  const fixtures = await currentFixtures();

  await withClient(appDatabaseUrl, async (client) => {
    await assertStaffTenantError(
      client,
      fixtures.users.none,
      fixtures.tenants['api-staff-authz-active-a'],
      'staff_tenant_membership_not_found',
    );
    await assertStaffTenantError(
      client,
      fixtures.users.active,
      fixtures.tenants['api-staff-authz-active-b'],
      'staff_tenant_membership_not_found',
    );
  });
});

test('staff tenant authorization rejects inactive memberships and inactive tenants', async () => {
  const fixtures = await currentFixtures();

  await withClient(appDatabaseUrl, async (client) => {
    for (const userKey of ['disabled', 'invited', 'removed']) {
      await assertStaffTenantError(
        client,
        fixtures.users[userKey],
        fixtures.tenants['api-staff-authz-active-a'],
        'staff_tenant_membership_inactive',
      );
    }

    await assertStaffTenantError(
      client,
      fixtures.users.suspendedTenant,
      fixtures.tenants['api-staff-authz-suspended'],
      'staff_tenant_inactive',
    );
  });
});

test('staff tenant authorization rechecks a user suspended after identity resolution', async () => {
  const fixtures = await currentFixtures();
  const resolvedBeforeSuspension = staffUser(fixtures.users.active);
  await withClient(migratorDatabaseUrl, async (migrator) => {
    await migrator.query("update users set status = 'suspended' where id = $1", [
      fixtures.users.active,
    ]);
  });
  await withClient(appDatabaseUrl, async (client) => {
    await client.query('begin');
    try {
      await assert.rejects(
        authorizeStaffTenantContext(resolvedBeforeSuspension, {
          client,
          requestId: 'staff-authz-stale-user',
          selectedTenantId: fixtures.tenants['api-staff-authz-active-a'],
        }),
        (error: unknown) =>
          error instanceof StaffTenantContextError && error.code === 'staff_user_inactive',
      );
    } finally {
      await client.query('rollback');
    }
  });
});

test('staff tenant authorization rejects membership removed after identity resolution', async () => {
  const fixtures = await currentFixtures();
  const resolvedBeforeRemoval = staffUser(fixtures.users.active);
  await withClient(migratorDatabaseUrl, async (client) => {
    await client.query('begin');
    try {
      await setTenantContext(client, fixtures.tenants['api-staff-authz-active-a'], 'remove-membership');
      await client.query(
        "update staff_memberships set status = 'removed' where user_id = $1",
        [fixtures.users.active],
      );
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  });
  await withClient(appDatabaseUrl, async (client) => {
    await client.query('begin');
    try {
      await assert.rejects(
        authorizeStaffTenantContext(resolvedBeforeRemoval, {
          client,
          requestId: 'staff-authz-removed-membership',
          selectedTenantId: fixtures.tenants['api-staff-authz-active-a'],
        }),
        (error: unknown) =>
          error instanceof StaffTenantContextError && error.code === 'staff_tenant_membership_inactive',
      );
    } finally {
      await client.query('rollback');
    }
  });
});

test('staff revocation waits after the modeled mutation authorization point',
  { todo: 'T016: legacy staff authorization does not serialize with revocation' }, async (t) => {
    const fixtures = await currentFixtures();
    await withClient(appDatabaseUrl, async (app) => {
      await withClient(migratorDatabaseUrl, async (revoker) => {
        await app.query('begin');
        await revoker.query('begin');
        let pending: Promise<void> | undefined;
        try {
          await app.query("set local statement_timeout = '8s'");
          await revoker.query("set local statement_timeout = '8s'");
          await authorizeStaffTenantContext(staffUser(fixtures.users.active), {
            client: app, requestId: 'staff-revocation-barrier',
            selectedTenantId: fixtures.tenants['api-staff-authz-active-a'],
          });
          const pid = (await revoker.query('select pg_backend_pid() as pid')).rows[0].pid;
          pending = (async () => {
            await revoker.query("update users set status = 'suspended' where id = $1", [fixtures.users.active]);
            await revoker.query('commit');
          })();
          pending.catch(() => {});
          let blocked = false;
          for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
            blocked = (await app.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])).rows[0].blocked;
            if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          if (!blocked) {
            await pending;
            t.diagnostic('suspension committed while the authorization transaction remained open');
          }
          assert.equal(blocked, true, 'revocation must not complete before the protected transaction');
          await app.query('commit');
          await pending;
        } finally {
          await app.query('rollback').catch(() => {});
          if (pending) await pending.catch(() => {});
          await revoker.query('rollback').catch(() => {});
        }
      });
    });
  });

test('staff tenant authorization reads the current role after identity resolution', async () => {
  const fixtures = await currentFixtures();
  const resolvedBeforeRoleChange = staffUser(fixtures.users.active);
  await withClient(migratorDatabaseUrl, async (client) => {
    await client.query('begin');
    try {
      await setTenantContext(client, fixtures.tenants['api-staff-authz-active-a'], 'change-role');
      await client.query("update staff_memberships set role = 'support_operator' where user_id = $1", [
        fixtures.users.active,
      ]);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  });
  await withClient(appDatabaseUrl, async (client) => {
    await client.query('begin');
    try {
      const context = await authorizeStaffTenantContext(resolvedBeforeRoleChange, {
        client,
        requestId: 'staff-authz-changed-role',
        selectedTenantId: fixtures.tenants['api-staff-authz-active-a'],
      });
      assert.equal(context.role, 'support_operator');
    } finally {
      await client.query('rollback');
    }
  });
});

async function assertStaffTenantError(
  client: Client,
  userId: string,
  tenantId: string | null,
  code: string,
): Promise<void> {
  await client.query('begin');

  try {
    await assert.rejects(
      authorizeStaffTenantContext(staffUser(userId), {
        client,
        requestId: `request-${code}`,
        selectedTenantId: tenantId,
      }),
      (error: unknown) => error instanceof StaffTenantContextError && error.code === code,
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function currentFixtures(): Promise<TestFixtures> {
  return withClient(migratorDatabaseUrl, async (client) => {
    const tenantResult = await client.query(
      `
      select slug, id::text
      from tenants
      where slug = any($1::text[])
      `,
      [tenantSlugs],
    );
    const userResult = await client.query(
      `
      select email, id::text
      from users
      where email = any($1::citext[])
      `,
      [userEmails],
    );

    return {
      tenants: Object.fromEntries(tenantResult.rows.map((row) => [row.slug, row.id])),
      users: {
        active: userId(userResult.rows, 'api-staff-authz-active@example.test'),
        disabled: userId(userResult.rows, 'api-staff-authz-disabled@example.test'),
        invited: userId(userResult.rows, 'api-staff-authz-invited@example.test'),
        removed: userId(userResult.rows, 'api-staff-authz-removed@example.test'),
        none: userId(userResult.rows, 'api-staff-authz-none@example.test'),
        suspendedTenant: userId(userResult.rows, 'api-staff-authz-suspended-tenant@example.test'),
      },
    };
  });
}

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
  const userResult = await client.query(
    `
    select id
    from users
    where email = any($1::citext[])
    `,
    [userEmails],
  );
  const userIds = userResult.rows.map((row) => row.id);
  const tenantResult = await client.query(
    `
    select id, slug
    from tenants
    where slug = any($1::text[])
    `,
    [tenantSlugs],
  );

  if (userIds.length > 0) {
    for (const tenant of tenantResult.rows) {
      await client.query('begin');

      try {
        await setTenantContext(client, tenant.id, `staff-authz-cleanup-${tenant.slug}`);
        await client.query('delete from staff_memberships where user_id = any($1::uuid[])', [
          userIds,
        ]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    }
  }

  await client.query('delete from users where email = any($1::citext[])', [userEmails]);
  await client.query('delete from tenants where slug = any($1::text[])', [tenantSlugs]);
}

async function seedRows(client: Client): Promise<void> {
  const tenants = {
    activeA: await insertTenant(client, 'api-staff-authz-active-a', 'API Staff Authz Active A'),
    activeB: await insertTenant(client, 'api-staff-authz-active-b', 'API Staff Authz Active B'),
    suspended: await insertTenant(
      client,
      'api-staff-authz-suspended',
      'API Staff Authz Suspended',
      'suspended',
    ),
  };
  const users = {
    active: await insertUser(client, 'api-staff-authz-active@example.test'),
    disabled: await insertUser(client, 'api-staff-authz-disabled@example.test'),
    invited: await insertUser(client, 'api-staff-authz-invited@example.test'),
    removed: await insertUser(client, 'api-staff-authz-removed@example.test'),
    none: await insertUser(client, 'api-staff-authz-none@example.test'),
    suspendedTenant: await insertUser(client, 'api-staff-authz-suspended-tenant@example.test'),
  };

  await insertMembership(client, tenants.activeA, users.active, 'auction_manager', 'active');
  await insertMembership(client, tenants.activeA, users.disabled, 'support_operator', 'disabled');
  await insertMembership(client, tenants.activeA, users.invited, 'finance_staff', 'invited');
  await insertMembership(client, tenants.activeA, users.removed, 'account_owner', 'removed');
  await insertMembership(
    client,
    tenants.suspended,
    users.suspendedTenant,
    'auction_manager',
    'active',
  );
}

async function insertTenant(
  client: Client,
  slug: string,
  companyName: string,
  status = 'active',
): Promise<string> {
  const result = await client.query(
    `
    insert into tenants (slug, company_name, status)
    values ($1, $2, $3)
    returning id::text
    `,
    [slug, companyName, status],
  );

  return result.rows[0].id;
}

async function insertUser(client: Client, email: string): Promise<string> {
  const result = await client.query(
    `
    insert into users (email, first_name, last_name, status)
    values ($1, 'Staff', 'Authz', 'active')
    returning id::text
    `,
    [email],
  );

  return result.rows[0].id;
}

async function insertMembership(
  client: Client,
  tenantId: string,
  userId: string,
  role: string,
  status: string,
): Promise<void> {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, `staff-authz-insert-${userId}`);
    await client.query(
      `
      insert into staff_memberships (tenant_id, user_id, role, status, invited_at, accepted_at)
      values ($1, $2, $3, $4, now(), case when $4 = 'active' then now() else null end)
      `,
      [tenantId, userId, role, status],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function setTenantContext(
  client: Client,
  tenantId: string,
  requestId: string,
): Promise<void> {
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

function staffUser(userId: string): StaffUserContext {
  return {
    authIdentityId: '00000000-0000-4000-8000-000000000100',
    cognitoSub: 'staff-authz-sub',
    email: 'staff-authz@example.test',
    firstName: 'Staff',
    identityKind: 'staff',
    lastName: 'Authz',
    status: 'active',
    userId,
    userPoolId: 'staff-authz-pool',
  };
}

function userId(rows: Array<{ email: string; id: string }>, email: string): string {
  const row = rows.find((candidate) => candidate.email === email);

  assert.ok(row, `Missing seeded user ${email}`);
  return row.id;
}
