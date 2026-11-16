const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testRecordLabels = [
  'tenant-a-visible',
  'tenant-b-visible',
  'tenant-a-hidden',
  'tenant-a-leak-check',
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

async function tenantIds(client) {
  const result = await client.query(`
    select slug, id
    from tenants
    where slug in ('tenant-a', 'tenant-b')
    order by slug
  `);

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before RLS tests.');

  return Object.fromEntries(result.rows.map((row) => [row.slug, row.id]));
}

async function cleanupTestRecords(client, tenants) {
  for (const [slug, tenantId] of Object.entries(tenants)) {
    await client.query('begin');

    try {
      await setLocalTenantContext(client, {
        tenantId,
        actorType: 'staff_user',
        requestId: `rls-cleanup-${slug}`,
      });

      await client.query(
        `
        delete from tenant_test_records
        where label = any($1::text[])
      `,
        [testRecordLabels],
      );

      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  }
}

async function insertRecord(client, tenantId, label, requestId) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId,
      actorType: 'staff_user',
      requestId,
    });

    const result = await client.query(
      `
      insert into tenant_test_records (tenant_id, label)
      values ($1, $2)
      returning id
      `,
      [tenantId, label],
    );

    await client.query('commit');
    return result.rows[0].id;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function visibleLabels(client, tenantId, requestId) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      tenantId,
      actorType: 'staff_user',
      requestId,
    });

    const result = await client.query(
      `
      select label
      from tenant_test_records
      where label = any($1::text[])
      order by label
    `,
      [testRecordLabels],
    );

    await client.query('commit');
    return result.rows.map((row) => row.label);
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

test('tenant_test_records has forced RLS and app-role table grants', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const tableResult = await client.query(`
      select
        pg_get_userbyid(c.relowner) as owner,
        c.relrowsecurity as rls_enabled,
        c.relforcerowsecurity as rls_forced
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'tenant_test_records'
    `);

    assert.equal(tableResult.rowCount, 1);
    assert.equal(tableResult.rows[0].owner, 'auctionpro_migrator');
    assert.equal(tableResult.rows[0].rls_enabled, true);
    assert.equal(tableResult.rows[0].rls_forced, true);

    const grantsResult = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'tenant_test_records', 'select') as can_select,
        has_table_privilege('auctionpro_app', 'tenant_test_records', 'insert') as can_insert,
        has_table_privilege('auctionpro_app', 'tenant_test_records', 'update') as can_update,
        has_table_privilege('auctionpro_app', 'tenant_test_records', 'delete') as can_delete
    `);

    assert.deepEqual(grantsResult.rows[0], {
      can_select: true,
      can_insert: true,
      can_update: true,
      can_delete: true,
    });
  });
});

test('auctionpro_app does not have BYPASSRLS', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const result = await client.query(`
      select rolbypassrls
      from pg_roles
      where rolname = 'auctionpro_app'
    `);

    assert.equal(result.rowCount, 1);
    assert.equal(result.rows[0].rolbypassrls, false);
  });
});

test('auctionpro_app is not the owner of tenant_test_records', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const result = await client.query(`
      select pg_get_userbyid(c.relowner) as owner
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'tenant_test_records'
    `);

    assert.equal(result.rowCount, 1);
    assert.notEqual(result.rows[0].owner, 'auctionpro_app');
  });
});

test('auctionpro_app can read Tenant A row and cannot read Tenant B row with Tenant A context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const tenants = await tenantIds(migratorClient);
    await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
      await cleanupTestRecords(appClient, tenants);

      try {
        await insertRecord(appClient, tenants['tenant-a'], 'tenant-a-visible', 'rls-insert-a');
        await insertRecord(appClient, tenants['tenant-b'], 'tenant-b-visible', 'rls-insert-b');

        assert.deepEqual(await visibleLabels(appClient, tenants['tenant-a'], 'rls-read-a'), [
          'tenant-a-visible',
        ]);
      } finally {
        await cleanupTestRecords(appClient, tenants);
      }
    });
  });
});

test('auctionpro_app can read Tenant B row and cannot read Tenant A row with Tenant B context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const tenants = await tenantIds(migratorClient);
    await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
      await cleanupTestRecords(appClient, tenants);

      try {
        await insertRecord(appClient, tenants['tenant-a'], 'tenant-a-visible', 'rls-insert-a');
        await insertRecord(appClient, tenants['tenant-b'], 'tenant-b-visible', 'rls-insert-b');

        assert.deepEqual(await visibleLabels(appClient, tenants['tenant-b'], 'rls-read-b'), [
          'tenant-b-visible',
        ]);
      } finally {
        await cleanupTestRecords(appClient, tenants);
      }
    });
  });
});

test('auctionpro_app missing tenant context returns no rows and cannot write tenant rows', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const tenants = await tenantIds(migratorClient);
    await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
      await cleanupTestRecords(appClient, tenants);

      try {
        await insertRecord(appClient, tenants['tenant-a'], 'tenant-a-hidden', 'rls-insert-hidden');

        const selectResult = await appClient.query('select label from tenant_test_records');
        assert.deepEqual(selectResult.rows, []);

        await assert.rejects(
          appClient.query(
            `
            insert into tenant_test_records (tenant_id, label)
            values ($1, 'missing-context-write')
            `,
            [tenants['tenant-a']],
          ),
          /row-level security policy/,
        );
      } finally {
        await cleanupTestRecords(appClient, tenants);
      }
    });
  });
});

test('SET LOCAL tenant context does not leak for tenant_test_records after commit', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const tenants = await tenantIds(migratorClient);
    await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
      await cleanupTestRecords(appClient, tenants);

      try {
        await insertRecord(
          appClient,
          tenants['tenant-a'],
          'tenant-a-leak-check',
          'rls-insert-leak',
        );

        await appClient.query('begin');
        await setLocalTenantContext(appClient, {
          tenantId: tenants['tenant-a'],
          actorType: 'staff_user',
          requestId: 'rls-leak-read-inside',
        });

        const insideTransaction = await appClient.query(
          `
          select label
          from tenant_test_records
          where label = any($1::text[])
          order by label
        `,
          [testRecordLabels],
        );
        assert.deepEqual(insideTransaction.rows, [{ label: 'tenant-a-leak-check' }]);

        await appClient.query('commit');

        const afterCommit = await appClient.query(`
          select label
          from tenant_test_records
          order by label
        `);
        assert.deepEqual(afterCommit.rows, []);
      } catch (error) {
        await appClient.query('rollback').catch(() => {});
        throw error;
      } finally {
        await cleanupTestRecords(appClient, tenants);
      }
    });
  });
});

test('auctionpro_app cannot write a row for a different tenant context', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const tenants = await tenantIds(migratorClient);
    await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
      await appClient.query('begin');

      try {
        await setLocalTenantContext(appClient, {
          tenantId: tenants['tenant-a'],
          actorType: 'staff_user',
          requestId: 'rls-cross-tenant-write',
        });

        await assert.rejects(
          appClient.query(
            `
            insert into tenant_test_records (tenant_id, label)
            values ($1, 'tenant-b-cross-write')
            `,
            [tenants['tenant-b']],
          ),
          /row-level security policy/,
        );
      } finally {
        await appClient.query('rollback');
      }
    });
  });
});
