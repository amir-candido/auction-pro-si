#!/usr/bin/env node

const util = require('node:util');
const { Client } = require('pg');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');

const records = [
  {
    label: 'runtime-tenant-a-record',
    slug: 'tenant-a',
  },
  {
    label: 'runtime-tenant-b-record',
    slug: 'tenant-b',
  },
];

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

async function seedRecord(client, tenantId, label, requestId) {
  await client.query('begin');

  try {
    await setTenantContext(client, tenantId, requestId);
    await client.query('delete from tenant_test_records where label = $1', [label]);
    await client.query('insert into tenant_test_records (tenant_id, label) values ($1, $2)', [
      tenantId,
      label,
    ]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function seedDevTenantTestRecords() {
  loadDotEnv();

  const connectionString = process.env.DATABASE_URL;

  assertDevDatabaseTarget({
    connectionString,
    requiredUser: 'auctionpro_app',
    variableName: 'DATABASE_URL',
  });

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const tenantResult = await client.query(
      `
      select slug, id
      from tenants
      where slug = any($1::text[])
      order by slug
      `,
      [records.map((record) => record.slug)],
    );

    const tenants = new Map(tenantResult.rows.map((row) => [row.slug, row.id]));

    for (const record of records) {
      const tenantId = tenants.get(record.slug);

      if (!tenantId) {
        throw new Error(`Missing dev tenant ${record.slug}; run npm run db:seed:dev-tenants.`);
      }

      await seedRecord(
        client,
        tenantId,
        record.label,
        `dev-tenant-test-record-seed-${record.slug}`,
      );
      console.log(`Seeded tenant test record: ${record.slug}`);
    }
  } finally {
    await client.end();
  }
}

seedDevTenantTestRecords().catch((error) => {
  const details = error.stack || error.message || util.inspect(error);
  console.error(`Dev tenant test record seed failed: ${details}`);
  process.exitCode = 1;
});
