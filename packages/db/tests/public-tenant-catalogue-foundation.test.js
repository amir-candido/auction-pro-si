const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testTenantSlugs = ['public-foundation-a', 'public-foundation-b', 'public-foundation-closed'];
const testHosts = [
  'public-foundation-a.auction-pro.test',
  'public-foundation-b.auction-pro.test',
  'public-foundation-disabled.auction-pro.test',
  'public-foundation-closed.auction-pro.test',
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

async function cleanupRows(client) {
  await client.query('delete from tenant_domains where hostname = any($1::citext[])', [testHosts]);
  await client.query('delete from tenants where slug = any($1::text[])', [testTenantSlugs]);
}

async function createTenant(client, options) {
  const result = await client.query(
    `
    insert into tenants (
      slug,
      company_name,
      status,
      public_display_name,
      public_brand_color,
      public_accent_color
    )
    values ($1, $2, $3, $4, $5, $6)
    returning id
    `,
    [
      options.slug,
      options.companyName,
      options.status || 'active',
      options.publicDisplayName || null,
      options.publicBrandColor || null,
      options.publicAccentColor || null,
    ],
  );

  return result.rows[0].id;
}

async function createDomain(client, tenantId, hostname, status = 'active') {
  await client.query(
    `
    insert into tenant_domains (tenant_id, hostname, status)
    values ($1, $2, $3)
    `,
    [tenantId, hostname, status],
  );
}

test('migration 006 adds tenant branding and public tenant domain foundation', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const tenantColumns = await client.query(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'tenants'
        and column_name in ('public_display_name', 'public_brand_color', 'public_accent_color')
      order by column_name
    `);

    assert.deepEqual(
      tenantColumns.rows.map((row) => row.column_name),
      ['public_accent_color', 'public_brand_color', 'public_display_name'],
    );

    const domainColumns = await client.query(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'tenant_domains'
      order by ordinal_position
    `);

    assert.deepEqual(
      domainColumns.rows.map((row) => row.column_name),
      [
        'id',
        'tenant_id',
        'hostname',
        'domain_type',
        'status',
        'is_primary',
        'created_at',
        'updated_at',
      ],
    );
  });
});

test('tenant_domains has RLS, migrator ownership, and no direct app table privileges', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const tableResult = await client.query(`
      select
        pg_get_userbyid(c.relowner) as owner,
        c.relrowsecurity as rls_enabled,
        has_table_privilege('auctionpro_app', c.oid, 'select') as app_can_select,
        has_table_privilege('auctionpro_app', c.oid, 'insert') as app_can_insert,
        has_table_privilege('auctionpro_app', c.oid, 'update') as app_can_update,
        has_table_privilege('auctionpro_app', c.oid, 'delete') as app_can_delete
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'tenant_domains'
    `);

    assert.equal(tableResult.rowCount, 1);
    assert.deepEqual(tableResult.rows[0], {
      owner: 'auctionpro_migrator',
      rls_enabled: true,
      app_can_select: false,
      app_can_insert: false,
      app_can_update: false,
      app_can_delete: false,
    });

    const functionResult = await client.query(`
      select has_function_privilege(
        'auctionpro_app',
        'resolve_public_tenant_by_host(text)',
        'execute'
      ) as app_can_execute
    `);

    assert.equal(functionResult.rows[0].app_can_execute, true);
  });
});

test('tenant domain constraints reject duplicate, malformed, and reserved hostnames', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await withRollback(client, async () => {
      const tenantId = await createTenant(client, {
        slug: 'public-foundation-a',
        companyName: 'Public Foundation A',
      });

      await createDomain(client, tenantId, 'public-foundation-a.auction-pro.test');

      await assertRejectsWithSavepoint(
        client,
        () => createDomain(client, tenantId, 'public-foundation-a.auction-pro.test'),
        /tenant_domains_hostname_key/,
      );

      for (const hostname of [
        'App.auction-pro.test',
        'app.auction-pro.test',
        'admin.auction-pro.test',
        'bad..host.auction-pro.test',
        'bad_host.auction-pro.test',
      ]) {
        await assertRejectsWithSavepoint(
          client,
          () => createDomain(client, tenantId, hostname),
          /tenant_domains_.*hostname.*chk|tenant_domains_reserved_hostname_chk/,
        );
      }
    });
  });
});

test('public tenant resolver returns only active tenants with active hostnames and safe fields', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migratorClient) => {
    await cleanupRows(migratorClient);

    try {
      const tenantA = await createTenant(migratorClient, {
        slug: 'public-foundation-a',
        companyName: 'Public Foundation A LLC',
        publicDisplayName: 'Foundation A Auctions',
        publicBrandColor: '#123ABC',
        publicAccentColor: '#00AA55',
      });
      const tenantB = await createTenant(migratorClient, {
        slug: 'public-foundation-b',
        companyName: 'Public Foundation B LLC',
        publicDisplayName: 'Foundation B Auctions',
        publicBrandColor: '#654321',
        publicAccentColor: '#FEDCBA',
      });
      const closedTenant = await createTenant(migratorClient, {
        slug: 'public-foundation-closed',
        companyName: 'Closed Foundation LLC',
        status: 'closed',
      });

      await createDomain(migratorClient, tenantA, 'public-foundation-a.auction-pro.test');
      await createDomain(
        migratorClient,
        tenantA,
        'public-foundation-disabled.auction-pro.test',
        'disabled',
      );
      await createDomain(migratorClient, tenantB, 'public-foundation-b.auction-pro.test');
      await createDomain(migratorClient, closedTenant, 'public-foundation-closed.auction-pro.test');

      await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
        const result = await appClient.query(
          `
          select *
          from resolve_public_tenant_by_host($1)
          `,
          [' PUBLIC-FOUNDATION-A.AUCTION-PRO.TEST '],
        );

        assert.equal(result.rowCount, 1);
        assert.deepEqual(Object.keys(result.rows[0]), [
          'tenant_id',
          'tenant_slug',
          'company_name',
          'public_display_name',
          'public_brand_color',
          'public_accent_color',
          'hostname',
        ]);
        assert.equal(result.rows[0].tenant_id, tenantA);
        assert.equal(result.rows[0].tenant_slug, 'public-foundation-a');
        assert.equal(result.rows[0].company_name, 'Public Foundation A LLC');
        assert.equal(result.rows[0].public_display_name, 'Foundation A Auctions');
        assert.equal(result.rows[0].public_brand_color, '#123ABC');
        assert.equal(result.rows[0].public_accent_color, '#00AA55');
        assert.equal(result.rows[0].hostname, 'public-foundation-a.auction-pro.test');

        const disabled = await appClient.query('select * from resolve_public_tenant_by_host($1)', [
          'public-foundation-disabled.auction-pro.test',
        ]);
        assert.deepEqual(disabled.rows, []);

        const closed = await appClient.query('select * from resolve_public_tenant_by_host($1)', [
          'public-foundation-closed.auction-pro.test',
        ]);
        assert.deepEqual(closed.rows, []);

        const unknown = await appClient.query('select * from resolve_public_tenant_by_host($1)', [
          'unknown.auction-pro.test',
        ]);
        assert.deepEqual(unknown.rows, []);

        await assert.rejects(
          appClient.query('select hostname from tenant_domains'),
          /permission denied/,
        );
      });
    } finally {
      await cleanupRows(migratorClient);
    }
  });
});
