#!/usr/bin/env node

const assert = require('node:assert/strict');
const util = require('node:util');
const { Client } = require('pg');
const { loadDotEnv } = require('./db-env');

// Source-baseline inventory. Update deliberately with reviewed schema transitions; do not infer
// protection solely from a tenant_id column. tenant_domains is RLS-enabled but not FORCE RLS.
const protectedTables = [
  { name: 'auction_increment_tiers', forceRls: true },
  { name: 'auction_registrations', forceRls: true },
  { name: 'auction_settlement_configurations', forceRls: true },
  { name: 'auctions', forceRls: true },
  { name: 'audit_events', forceRls: true },
  { name: 'bid_attempts', forceRls: true },
  { name: 'bid_idempotency_keys', forceRls: true },
  { name: 'bidder_profiles', forceRls: true },
  { name: 'bids', forceRls: true },
  { name: 'broadcast_outbox', forceRls: true },
  { name: 'deposit_reviews', forceRls: true },
  { name: 'email_outbox', forceRls: true },
  { name: 'invoice_lines', forceRls: true },
  { name: 'invoice_number_counters', forceRls: true },
  { name: 'invoices', forceRls: true },
  { name: 'lots', forceRls: true },
  { name: 'proof_upload_intents', forceRls: true },
  { name: 'proof_uploads', forceRls: true },
  { name: 'proxy_bid_maximums', forceRls: true },
  { name: 'settlement_jobs', forceRls: true },
  { name: 'staff_memberships', forceRls: true },
  { name: 'tenant_domains', forceRls: false },
  { name: 'tenant_settlement_defaults', forceRls: true },
  { name: 'tenant_test_records', forceRls: true },
];

// Source-baseline worker entry points; update only after reviewing replacement callers and grants.
const workerOnlyFunctions = [
    'broadcast_outbox_operational_counts()',
    'email_outbox_operational_counts()',
    'close_due_lots(integer,text)',
    'close_lot(uuid,uuid,text)',
    'claim_email_outbox_batch(integer,text)',
    'claim_broadcast_outbox_event(text)',
    'claim_settlement_jobs(integer,integer)',
    'complete_settlement_job(uuid,uuid)',
    'fail_settlement_job(uuid,uuid,text,text)',
    'load_claimed_invoice_email_snapshot(uuid)',
    'load_invoice_email_snapshot(uuid,uuid)',
    'mark_broadcast_outbox_delivered(uuid,uuid,text)',
    'mark_broadcast_outbox_failed(uuid,uuid,text,text)',
    'mark_broadcast_outbox_retrying(uuid,uuid,text,text)',
    'mark_email_outbox_bounced(uuid,uuid,text)',
    'mark_email_outbox_complained(uuid,uuid,text)',
    'mark_email_outbox_failed(uuid,uuid,text)',
    'mark_email_outbox_retrying(uuid,uuid,text,integer,integer)',
    'mark_email_outbox_sent(uuid,uuid,timestamp with time zone)',
    'process_claimed_settlement_job(uuid,uuid,text)',
    'purge_settlement_jobs(interval,integer)',
    'purge_terminal_broadcast_outbox(integer)',
    'recover_stale_broadcast_outbox_processing(integer)',
    'recover_stale_email_outbox_processing(integer,integer)',
    'recover_stale_settlement_jobs(integer)',
    'retry_settlement_job(uuid,uuid,text,text)',
    'settlement_job_operational_counts()',
  ];

async function verifyWorkerFunctions(client) {
  for (const signature of workerOnlyFunctions) {
    const result = await client.query(`
      select to_regprocedure($1) is not null as present,
        has_function_privilege('auctionpro_app', to_regprocedure($1), 'execute') as app_execute,
        has_function_privilege('auctionpro_worker', to_regprocedure($1), 'execute') as worker_execute,
        (select pg_get_userbyid(proowner) from pg_proc where oid = to_regprocedure($1)) as owner,
        (select prosecdef from pg_proc where oid = to_regprocedure($1)) as security_definer,
        (select proconfig from pg_proc where oid = to_regprocedure($1)) as settings
    `, [`public.${signature}`]);
    const row = result.rows[0];
    assert.equal(row.present, true, `missing worker function ${signature}`);
    assert.equal(row.app_execute, false, `app must not execute worker function ${signature}`);
    assert.equal(row.worker_execute, true, `worker must execute worker function ${signature}`);
    assert.equal(row.owner, 'auctionpro_system_functions', `unexpected owner for worker function ${signature}`);
    assert.equal(row.security_definer, true, `worker function ${signature} must use SECURITY DEFINER`);
    assert.ok(row.settings?.includes('search_path=public, pg_temp'),
      `worker function ${signature} must set the expected search_path`);
  }

  // This invoker function is an implementation detail of the no-login-owned wrapper.
  const inner = 'close_lot_without_broadcast(uuid,uuid,text)';
  const result = await client.query(`
    select to_regprocedure($1) is not null as present,
      has_function_privilege('auctionpro_app', to_regprocedure($1), 'execute') as app_execute,
      has_function_privilege('auctionpro_worker', to_regprocedure($1), 'execute') as worker_execute,
      has_function_privilege('auctionpro_system_functions', to_regprocedure($1), 'execute') as system_execute,
      (select pg_get_userbyid(proowner) from pg_proc where oid = to_regprocedure($1)) as owner,
      (select prosecdef from pg_proc where oid = to_regprocedure($1)) as security_definer,
      (select proconfig from pg_proc where oid = to_regprocedure($1)) as settings
  `, [`public.${inner}`]);
  const row = result.rows[0];
  assert.equal(row.present, true, `missing inner close function ${inner}`);
  assert.equal(row.app_execute, false, 'app must not execute inner close function');
  assert.equal(row.worker_execute, false, 'worker must not execute inner close function');
  assert.equal(row.system_execute, true, 'system role must execute inner close function');
  assert.equal(row.owner, 'auctionpro_migrator', 'unexpected inner close function owner');
  assert.equal(row.security_definer, false, 'inner close function must use SECURITY INVOKER');
  assert.ok(row.settings?.includes('search_path=public, pg_temp'),
    'inner close function must set the expected search_path');
}

async function verifyBidFunctions(client) {
  const argumentsList = 'uuid,uuid,uuid,numeric,text,text,jsonb';
  for (const [name, appAllowed] of [
    ['place_bid', true],
    ['place_bid_without_broadcast', false],
    ['place_bid_decide', false],
  ]) {
    const signature = `${name}(${argumentsList})`;
    const result = await client.query(`
      select to_regprocedure($1) is not null as present,
        has_function_privilege('auctionpro_app', to_regprocedure($1), 'execute') as app_execute,
        has_function_privilege('auctionpro_worker', to_regprocedure($1), 'execute') as worker_execute,
        (select pg_get_userbyid(proowner) from pg_proc where oid = to_regprocedure($1)) as owner,
        (select prosecdef from pg_proc where oid = to_regprocedure($1)) as security_definer,
        (select proconfig from pg_proc where oid = to_regprocedure($1)) as settings
    `, [`public.${signature}`]);
    const row = result.rows[0];
    assert.equal(row.present, true, `missing bid function ${signature}`);
    assert.equal(row.app_execute, appAllowed, `unexpected app execute privilege on ${signature}`);
    assert.equal(row.worker_execute, false, `worker must not execute bid function ${signature}`);
    // This is the legacy owner, not the target no-login design.
    assert.equal(row.owner, 'auctionpro_migrator', `unexpected owner for bid function ${signature}`);
    assert.equal(row.security_definer, true, `bid function ${signature} must use SECURITY DEFINER`);
    assert.ok(row.settings?.includes('search_path=public, pg_temp'),
      `bid function ${signature} must set the expected search_path`);
  }
}

async function verifyProtectedTables(client, expected = protectedTables) {
  const rules = new Map(expected.map((entry) => [entry.name, entry]));
  const result = await client.query(
    `
    select c.relname, c.relrowsecurity, c.relforcerowsecurity,
      pg_get_userbyid(c.relowner) as owner,
      pg_has_role('auctionpro_app', c.relowner, 'MEMBER') as app_member_of_owner,
      pg_has_role('auctionpro_worker', c.relowner, 'MEMBER') as worker_member_of_owner,
      pg_has_role('auctionpro_system_functions', c.relowner, 'MEMBER') as system_member_of_owner,
      has_any_column_privilege('auctionpro_worker', c.oid, 'select') as worker_can_select,
      has_any_column_privilege('auctionpro_worker', c.oid, 'insert') as worker_can_insert,
      has_any_column_privilege('auctionpro_worker', c.oid, 'update') as worker_can_update,
      has_table_privilege('auctionpro_worker', c.oid, 'delete') as worker_can_delete
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and (c.relname = any($1::text[]) or exists (
        select 1 from pg_attribute a where a.attrelid = c.oid
          and a.attname = 'tenant_id' and not a.attisdropped
      ))
    order by c.relname
  `,
    [[...rules.keys()]],
  );
  const found = new Set(result.rows.map((table) => table.relname));
  for (const name of rules.keys()) {
    assert.ok(found.has(name), `missing protected table ${name}`);
  }
  for (const table of result.rows) {
    const rule = rules.get(table.relname);
    if (rule) {
      assert.equal(table.relrowsecurity, true, `RLS must be enabled on ${table.relname}`);
      if (rule.forceRls)
        assert.equal(table.relforcerowsecurity, true, `RLS must be forced on ${table.relname}`);
    }
    for (const role of ['auctionpro_app', 'auctionpro_worker', 'auctionpro_system_functions']) {
      assert.notEqual(table.owner, role, `${role} must not own protected table ${table.relname}`);
    }
    for (const [role, key] of [
      ['auctionpro_app', 'app_member_of_owner'],
      ['auctionpro_worker', 'worker_member_of_owner'],
      ['auctionpro_system_functions', 'system_member_of_owner'],
    ]) {
      assert.equal(table[key], false, `${role} must not be a member of the owner of ${table.relname}`);
    }
    for (const operation of ['select', 'insert', 'update', 'delete']) {
      assert.equal(
        table[`worker_can_${operation}`],
        false,
        `auctionpro_worker must not have ${operation} on protected table ${table.relname}`,
      );
    }
  }
}

async function verifyRoleAttributes(client) {
  const rolesResult = await client.query(`
    select r.rolname, r.rolcanlogin, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls, r.rolsuper,
      exists (
        select 1 from pg_roles privileged
        where privileged.oid <> r.oid
          and (privileged.rolsuper or privileged.rolbypassrls)
          and pg_has_role(r.oid, privileged.oid, 'MEMBER')
      ) as member_of_rls_bypass_role
    from pg_roles r
    where r.rolname in (
      'auctionpro_app', 'auctionpro_migrator',
      'auctionpro_system_functions', 'auctionpro_worker'
    )
    order by rolname
  `);
  assert.deepEqual(
    rolesResult.rows.map((row) => row.rolname),
    ['auctionpro_app', 'auctionpro_migrator', 'auctionpro_system_functions', 'auctionpro_worker'],
  );
  for (const role of rolesResult.rows) {
    assert.equal(role.rolcanlogin, role.rolname !== 'auctionpro_system_functions',
      `${role.rolname} login capability mismatch`);
    assert.equal(role.rolcreatedb, false, `${role.rolname} should not create databases`);
    assert.equal(role.rolcreaterole, false, `${role.rolname} should not create roles`);
    assert.equal(role.rolsuper, false, `${role.rolname} should not be a superuser`);
    assert.equal(role.rolbypassrls, false, `${role.rolname} should not bypass RLS`);
    assert.equal(role.member_of_rls_bypass_role, false,
      `${role.rolname} should not be a member of an RLS-bypassing role`);
  }
}

async function verifyRoles() {
  loadDotEnv();

  const connectionString = process.env.DB_ADMIN_URL;

  if (!connectionString) {
    throw new Error('Set DB_ADMIN_URL before verifying local database roles.');
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await verifyRoleAttributes(client);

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

    await verifyProtectedTables(client);
    await verifyWorkerFunctions(client);
    await verifyBidFunctions(client);

    console.log('Local database roles verified.');
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  verifyRoles().catch((error) => {
    const details = error.stack || error.message || util.inspect(error);
    console.error(`Role verification failed: ${details}`);
    process.exitCode = 1;
  });
}

module.exports = { verifyProtectedTables, verifyRoleAttributes, verifyWorkerFunctions, verifyBidFunctions, workerOnlyFunctions };
