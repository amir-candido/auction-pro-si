#!/usr/bin/env node

const assert = require('node:assert/strict');
const util = require('node:util');
const { Client } = require('pg');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');

const expectedTenantColumns = [
  'id',
  'slug',
  'company_name',
  'status',
  'created_at',
  'updated_at',
  'public_display_name',
  'public_brand_color',
  'public_accent_color',
];

async function verifyDevTenants() {
  loadDotEnv();

  const connectionString = process.env.MIGRATOR_DATABASE_URL;

  assertDevDatabaseTarget({
    connectionString,
    requiredUser: 'auctionpro_migrator',
    variableName: 'MIGRATOR_DATABASE_URL',
  });

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const columns = await client.query(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'tenants'
      order by ordinal_position
    `);

    assert.deepEqual(
      columns.rows.map((row) => row.column_name),
      expectedTenantColumns,
      'dev tenants table must match the current canonical shape',
    );

    const migration = await client.query(
      "select 1 from schema_migrations where version = '001_extensions_and_tenants.sql'",
    );

    assert.equal(migration.rowCount, 1, 'tenants migration must be recorded as applied');

    console.log('Dev tenants table verified.');
  } finally {
    await client.end();
  }
}

verifyDevTenants().catch((error) => {
  const details = error.stack || error.message || util.inspect(error);
  console.error(`Dev tenants verification failed: ${details}`);
  process.exitCode = 1;
});
