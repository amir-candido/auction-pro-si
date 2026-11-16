const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testActions = ['slice17.audit.tenant_a', 'slice17.audit.tenant_b'];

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

  assert.equal(result.rowCount, 2, 'Run npm run db:seed before audit_events RLS tests.');

  return Object.fromEntries(result.rows.map((row) => [row.slug, row.id]));
}

async function withTenantTransaction(client, tenantId, requestId, callback) {
  await client.query('begin');

  try {
    await setLocalTenantContext(client, {
      actorType: 'staff_user',
      requestId,
      tenantId,
    });
    const result = await callback();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function cleanupAuditRows(client, tenants) {
  for (const [slug, tenantId] of Object.entries(tenants)) {
    await withTenantTransaction(client, tenantId, `slice17-audit-cleanup-${slug}`, () =>
      client.query('delete from audit_events where action = any($1::text[])', [testActions]),
    );
  }
}

async function insertAuditEvent(client, tenantId, action, requestId) {
  await withTenantTransaction(client, tenantId, requestId, () =>
    client.query(
      `
      insert into audit_events (
        tenant_id,
        actor_type,
        action,
        metadata,
        request_id
      )
      values ($1, 'staff_user', $2, $3::jsonb, $4)
      `,
      [tenantId, action, JSON.stringify({ safeStatus: action }), requestId],
    ),
  );
}

async function visibleActions(client, tenantId, requestId) {
  return withTenantTransaction(client, tenantId, requestId, async () => {
    const result = await client.query(
      `
      select action
      from audit_events
      where action = any($1::text[])
      order by action
      `,
      [testActions],
    );

    return result.rows.map((row) => row.action);
  });
}

test('audit_events keeps forced RLS and narrow app-role privileges for Slice 17 reads', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const result = await client.query(`
      select
        pg_get_userbyid(c.relowner) as owner,
        c.relrowsecurity as rls_enabled,
        c.relforcerowsecurity as rls_forced,
        has_table_privilege('auctionpro_app', 'audit_events', 'select') as app_can_select,
        has_table_privilege('auctionpro_app', 'audit_events', 'insert') as app_can_insert,
        has_table_privilege('auctionpro_app', 'audit_events', 'update') as app_can_update,
        has_table_privilege('auctionpro_app', 'audit_events', 'delete') as app_can_delete,
        to_regclass('public.exports') is null as exports_table_absent
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'audit_events'
    `);

    assert.equal(result.rowCount, 1);
    assert.deepEqual(result.rows[0], {
      app_can_delete: false,
      app_can_insert: true,
      app_can_select: true,
      app_can_update: false,
      exports_table_absent: true,
      owner: 'auctionpro_migrator',
      rls_enabled: true,
      rls_forced: true,
    });
  });
});

test('audit_events app-role reads are scoped by app.current_tenant_id', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    const tenants = await tenantIds(migratorClient);

    await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
      await cleanupAuditRows(migratorClient, tenants);

      try {
        await insertAuditEvent(
          appClient,
          tenants['tenant-a'],
          'slice17.audit.tenant_a',
          'slice17-audit-insert-a',
        );
        await insertAuditEvent(
          appClient,
          tenants['tenant-b'],
          'slice17.audit.tenant_b',
          'slice17-audit-insert-b',
        );

        assert.deepEqual(
          await visibleActions(appClient, tenants['tenant-a'], 'slice17-audit-read-a'),
          ['slice17.audit.tenant_a'],
        );
        assert.deepEqual(
          await visibleActions(appClient, tenants['tenant-b'], 'slice17-audit-read-b'),
          ['slice17.audit.tenant_b'],
        );
      } finally {
        await cleanupAuditRows(migratorClient, tenants);
      }
    });
  });
});
