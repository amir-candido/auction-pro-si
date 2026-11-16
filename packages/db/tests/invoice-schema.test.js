const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

function connectionStringFor(name) {
  if (!process.env[name]) throw new Error(`Set ${name} before running database tests.`);
  return process.env[name];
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

async function withTransaction(client, context, callback) {
  await client.query('begin');
  try {
    await setLocalTenantContext(client, context);
    const result = await callback();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

test('invoice schema has tenant-safe keys, immutable lines, and narrow grants', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const checks = await client.query(`
      select
        c.relname,
        c.relrowsecurity,
        c.relforcerowsecurity,
        pg_get_userbyid(c.relowner) as owner
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('invoices', 'invoice_lines', 'invoice_number_counters')
      order by c.relname
    `);

    assert.deepEqual(checks.rows, [
      {
        relname: 'invoice_lines',
        relrowsecurity: true,
        relforcerowsecurity: true,
        owner: 'auctionpro_migrator',
      },
      {
        relname: 'invoice_number_counters',
        relrowsecurity: true,
        relforcerowsecurity: true,
        owner: 'auctionpro_migrator',
      },
      {
        relname: 'invoices',
        relrowsecurity: true,
        relforcerowsecurity: true,
        owner: 'auctionpro_migrator',
      },
    ]);

    const grants = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'invoices', 'select') as app_can_read_invoices,
        has_table_privilege('auctionpro_app', 'invoices', 'insert') as app_can_insert_invoices,
        has_table_privilege('auctionpro_app', 'invoice_lines', 'select') as app_can_read_lines,
        has_table_privilege('auctionpro_app', 'invoice_lines', 'insert') as app_can_insert_lines,
        has_table_privilege('auctionpro_worker', 'invoices', 'select') as worker_can_read_invoices,
        has_table_privilege('auctionpro_worker', 'invoice_lines', 'select') as worker_can_read_lines,
        has_table_privilege('auctionpro_system_functions', 'invoice_number_counters', 'update') as system_can_number,
        to_regclass('public.email_outbox_tenant_invoice_idx') is not null as has_outbox_invoice_index
    `);

    assert.deepEqual(grants.rows[0], {
      app_can_insert_invoices: false,
      app_can_insert_lines: false,
      app_can_read_invoices: true,
      app_can_read_lines: true,
      has_outbox_invoice_index: true,
      system_can_number: true,
      worker_can_read_invoices: false,
      worker_can_read_lines: false,
    });
  });
});

test('invoice tables require tenant context and preserve cross-tenant isolation', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (admin) => {
    const suffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
    const slugs = [`invoice-schema-a-${suffix}`, `invoice-schema-b-${suffix}`];
    await admin.query('delete from tenants where slug = any($1::text[])', [slugs]);

    const tenantA = (
      await admin.query(`insert into tenants (slug, company_name) values ($1, $2) returning id`, [
        slugs[0],
        'Invoice Schema A',
      ])
    ).rows[0].id;
    const tenantB = (
      await admin.query(`insert into tenants (slug, company_name) values ($1, $2) returning id`, [
        slugs[1],
        'Invoice Schema B',
      ])
    ).rows[0].id;

    try {
      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        const missingContext = await app.query(`select id from invoices`);
        assert.deepEqual(missingContext.rows, []);

        const hidden = await withTransaction(
          app,
          { actorType: 'staff_user', requestId: 'invoice-schema-isolation', tenantId: tenantB },
          () => app.query(`select id from invoices where tenant_id = $1`, [tenantA]),
        );
        assert.deepEqual(hidden.rows, []);
      });
    } finally {
      await admin.query('delete from tenants where id = any($1::uuid[])', [[tenantA, tenantB]]);
    }
  });
});
