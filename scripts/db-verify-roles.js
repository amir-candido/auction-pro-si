#!/usr/bin/env node

const assert = require('node:assert/strict');
const util = require('node:util');
const { Client } = require('pg');
const { loadDotEnv } = require('./db-env');

async function verifyRoles() {
  loadDotEnv();

  const connectionString = process.env.DB_ADMIN_URL;

  if (!connectionString) {
    throw new Error('Set DB_ADMIN_URL before verifying local database roles.');
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const rolesResult = await client.query(`
      select rolname, rolcanlogin, rolcreatedb, rolcreaterole, rolbypassrls
      from pg_roles
      where rolname in (
        'auctionpro_app',
        'auctionpro_migrator',
        'auctionpro_system_functions',
        'auctionpro_worker'
      )
      order by rolname
    `);

    assert.deepEqual(
      rolesResult.rows.map((row) => row.rolname),
      ['auctionpro_app', 'auctionpro_migrator', 'auctionpro_system_functions', 'auctionpro_worker'],
    );

    for (const role of rolesResult.rows) {
      assert.equal(
        role.rolcanlogin,
        role.rolname !== 'auctionpro_system_functions',
        `${role.rolname} login capability mismatch`,
      );
      assert.equal(role.rolcreatedb, false, `${role.rolname} should not create databases`);
      assert.equal(role.rolcreaterole, false, `${role.rolname} should not create roles`);
      assert.equal(role.rolbypassrls, false, `${role.rolname} should not bypass RLS`);
    }

    const schemaPrivilegesResult = await client.query(`
      select
        has_schema_privilege('auctionpro_migrator', 'public', 'create') as migrator_can_create,
        has_schema_privilege('auctionpro_app', 'public', 'create') as app_can_create,
        has_schema_privilege('auctionpro_system_functions', 'public', 'create') as system_can_create,
        has_schema_privilege('auctionpro_worker', 'public', 'create') as worker_can_create
    `);
    const schemaPrivileges = schemaPrivilegesResult.rows[0];

    assert.equal(
      schemaPrivileges.migrator_can_create,
      true,
      'migrator should create schema objects',
    );
    assert.equal(schemaPrivileges.app_can_create, false, 'app should not create schema objects');
    assert.equal(
      schemaPrivileges.system_can_create,
      true,
      'system function owner should create only approved function objects',
    );
    assert.equal(
      schemaPrivileges.worker_can_create,
      false,
      'worker should not create schema objects',
    );

    const databasePrivilegesResult = await client.query(`
      select
        has_database_privilege('auctionpro_migrator', current_database(), 'create') as migrator_can_create,
        has_database_privilege('auctionpro_app', current_database(), 'create') as app_can_create,
        has_database_privilege('auctionpro_system_functions', current_database(), 'create') as system_can_create,
        has_database_privilege('auctionpro_worker', current_database(), 'create') as worker_can_create
    `);
    const databasePrivileges = databasePrivilegesResult.rows[0];

    assert.equal(
      databasePrivileges.migrator_can_create,
      true,
      'migrator should create database extensions',
    );
    assert.equal(
      databasePrivileges.app_can_create,
      false,
      'app should not create database objects',
    );
    assert.equal(
      databasePrivileges.system_can_create,
      false,
      'system function owner should not create database objects',
    );
    assert.equal(
      databasePrivileges.worker_can_create,
      false,
      'worker should not create database objects',
    );

    const ownerResult = await client.query(`
      select pg_get_userbyid(c.relowner) as owner
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'schema_migrations'
    `);

    if (ownerResult.rowCount > 0) {
      assert.notEqual(
        ownerResult.rows[0].owner,
        'auctionpro_app',
        'app must not own schema_migrations',
      );
    }

    const tenantTablesResult = await client.query(`
      select
        c.relname,
        pg_get_userbyid(c.relowner) as owner,
        has_table_privilege('auctionpro_worker', c.oid, 'select') as worker_can_select,
        has_table_privilege('auctionpro_worker', c.oid, 'insert') as worker_can_insert,
        has_table_privilege('auctionpro_worker', c.oid, 'update') as worker_can_update,
        has_table_privilege('auctionpro_worker', c.oid, 'delete') as worker_can_delete
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid
      where n.nspname = 'public'
        and c.relkind in ('r', 'p')
        and a.attname = 'tenant_id'
        and not a.attisdropped
      order by c.relname
    `);

    for (const table of tenantTablesResult.rows) {
      assert.notEqual(
        table.owner,
        'auctionpro_app',
        `auctionpro_app must not own tenant table ${table.relname}`,
      );
      assert.notEqual(
        table.owner,
        'auctionpro_worker',
        `auctionpro_worker must not own tenant table ${table.relname}`,
      );
      assert.notEqual(
        table.owner,
        'auctionpro_system_functions',
        `auctionpro_system_functions must not own tenant table ${table.relname}`,
      );
      assert.equal(
        table.worker_can_select,
        false,
        `auctionpro_worker must not have broad select on tenant table ${table.relname}`,
      );
      assert.equal(
        table.worker_can_insert,
        false,
        `auctionpro_worker must not have broad insert on tenant table ${table.relname}`,
      );
      assert.equal(
        table.worker_can_update,
        false,
        `auctionpro_worker must not have broad update on tenant table ${table.relname}`,
      );
      assert.equal(
        table.worker_can_delete,
        false,
        `auctionpro_worker must not have broad delete on tenant table ${table.relname}`,
      );
    }

    console.log('Local database roles verified.');
  } finally {
    await client.end();
  }
}

verifyRoles().catch((error) => {
  const details = error.stack || error.message || util.inspect(error);
  console.error(`Role verification failed: ${details}`);
  process.exitCode = 1;
});
