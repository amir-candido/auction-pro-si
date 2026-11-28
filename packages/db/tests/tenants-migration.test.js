const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { loadDotEnv } = require('../../../scripts/db-env');
const { verifyProtectedTables, verifyRoleAttributes, verifyWorkerFunctions, verifyBidFunctions, workerOnlyFunctions } = require('../../../scripts/db-verify-roles');

loadDotEnv();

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

test('worker entry points deny app execution and worker direct outbox reads', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    for (const signature of workerOnlyFunctions) {
      const result = await client.query(
        `select has_function_privilege('auctionpro_app', $1, 'execute') as app_execute,
                has_function_privilege('auctionpro_worker', $1, 'execute') as worker_execute`,
        [signature],
      );
      assert.deepEqual(result.rows[0], { app_execute: false, worker_execute: true }, signature);
    }
  });
  await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (client) => {
    for (const table of ['email_outbox', 'broadcast_outbox', 'settlement_jobs']) {
      await assert.rejects(client.query(`select * from ${table} limit 1`), { code: '42501' });
    }
  });
});

test('role verifier detects unsafe or missing worker function privileges', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    await withRollback(client, async () => {
      const signature = 'public.claim_broadcast_outbox_event(text)';
      await verifyWorkerFunctions(client);
      await client.query(`grant execute on function ${signature} to auctionpro_app`);
      await assert.rejects(verifyWorkerFunctions(client), /app must not execute worker function claim_broadcast/);
      await client.query(`revoke execute on function ${signature} from auctionpro_app`);
      await client.query(`grant execute on function ${signature} to public`);
      await assert.rejects(verifyWorkerFunctions(client), /app must not execute worker function claim_broadcast/);
      await client.query(`revoke execute on function ${signature} from public`);
      await client.query(`revoke execute on function ${signature} from auctionpro_worker`);
      await assert.rejects(verifyWorkerFunctions(client), /worker must execute worker function claim_broadcast/);
      await client.query(`grant execute on function ${signature} to auctionpro_worker`);
      await client.query(`alter function ${signature} owner to auctionpro_migrator`);
      await assert.rejects(verifyWorkerFunctions(client), /unexpected owner for worker function claim_broadcast/);
      await client.query(`alter function ${signature} owner to auctionpro_system_functions`);
      await client.query(`alter function ${signature} security invoker`);
      await assert.rejects(verifyWorkerFunctions(client), /must use SECURITY DEFINER/);
      await client.query(`alter function ${signature} security definer`);
      await client.query(`alter function ${signature} reset search_path`);
      await assert.rejects(verifyWorkerFunctions(client), /must set the expected search_path/);
      await client.query(`alter function ${signature} set search_path = public, pg_temp`);
      await client.query(`alter function ${signature} rename to claim_broadcast_outbox_event_test_hidden`);
      await assert.rejects(verifyWorkerFunctions(client), /missing worker function claim_broadcast/);
    });
  });
});

test('role verifier detects unsafe inner close function privileges and execution mode', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    await withRollback(client, async () => {
      const signature = 'public.close_lot_without_broadcast(uuid,uuid,text)';
      await verifyWorkerFunctions(client);
      await client.query(`grant execute on function ${signature} to auctionpro_worker`);
      await assert.rejects(verifyWorkerFunctions(client), /worker must not execute inner close/);
      await client.query(`revoke execute on function ${signature} from auctionpro_worker`);
      await client.query(`grant execute on function ${signature} to public`);
      await assert.rejects(verifyWorkerFunctions(client), /app must not execute inner close/);
      await client.query(`revoke execute on function ${signature} from public`);
      await client.query(`revoke execute on function ${signature} from auctionpro_system_functions`);
      await assert.rejects(verifyWorkerFunctions(client), /system role must execute inner close/);
      await client.query(`grant execute on function ${signature} to auctionpro_system_functions`);
      await client.query(`alter function ${signature} security definer`);
      await assert.rejects(verifyWorkerFunctions(client), /inner close function must use SECURITY INVOKER/);
    });
  });
});

test('role verifier detects bid wrapper bypass and missing application access', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    await withRollback(client, async () => {
      const args = '(uuid,uuid,uuid,numeric,text,text,jsonb)';
      await verifyBidFunctions(client);
      for (const name of ['place_bid_without_broadcast', 'place_bid_decide']) {
        await client.query(`grant execute on function public.${name}${args} to auctionpro_app`);
        await assert.rejects(verifyBidFunctions(client), /unexpected app execute privilege/);
        await client.query(`revoke execute on function public.${name}${args} from auctionpro_app`);
      }
      await client.query(`grant execute on function public.place_bid${args} to auctionpro_worker`);
      await assert.rejects(verifyBidFunctions(client), /worker must not execute bid function/);
      await client.query(`revoke execute on function public.place_bid${args} from auctionpro_worker`);
      await client.query(`revoke execute on function public.place_bid${args} from auctionpro_app`);
      await assert.rejects(verifyBidFunctions(client), /unexpected app execute privilege/);
    });
  });
});

test('role verifier rejects superusers even without the BYPASSRLS attribute', async () => {
  const names = ['auctionpro_app', 'auctionpro_migrator', 'auctionpro_system_functions', 'auctionpro_worker'];
  const rows = names.map((rolname) => ({
    rolname, rolcanlogin: rolname !== 'auctionpro_system_functions', rolcreatedb: false,
    rolcreaterole: false, rolbypassrls: false, rolsuper: false, member_of_rls_bypass_role: false,
  }));
  const client = { query: async (sql) => {
    assert.match(sql, /\brolsuper\b/);
    assert.match(sql, /pg_has_role\(r\.oid, privileged\.oid, 'MEMBER'\)/);
    return { rows };
  } };
  await verifyRoleAttributes(client);
  for (const role of rows) {
    role.rolsuper = true;
    await assert.rejects(verifyRoleAttributes(client), new RegExp(`${role.rolname} should not be a superuser`));
    role.rolsuper = false;
    role.member_of_rls_bypass_role = true;
    await assert.rejects(verifyRoleAttributes(client), new RegExp(`${role.rolname} should not be a member`));
    role.member_of_rls_bypass_role = false;
  }
});

test('role verifier rejects membership in a protected table owner', async () => {
  const table = {
    relname: 'protected_fixture', relrowsecurity: true, relforcerowsecurity: true,
    owner: 'owner_role', app_member_of_owner: false, worker_member_of_owner: false,
    system_member_of_owner: false, worker_can_select: false, worker_can_insert: false,
    worker_can_update: false, worker_can_delete: false,
  };
  const client = { query: async () => ({ rows: [table] }) };
  const expected = [{ name: 'protected_fixture', forceRls: true }];
  await verifyProtectedTables(client, expected);
  for (const key of ['app_member_of_owner', 'worker_member_of_owner', 'system_member_of_owner']) {
    table[key] = true;
    await assert.rejects(verifyProtectedTables(client, expected), /must not be a member of the owner/);
    table[key] = false;
  }
});

test('role verifier detects missing protections, unsafe ownership and worker column access without tenant_id', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    await withRollback(client, async () => {
      const name = `role_verify_fixture_${process.pid}`;
      const table = `"${name}"`;
      const expected = [{ name, forceRls: true }];
      await assert.rejects(verifyProtectedTables(client, expected), /missing protected table/);
      await client.query(`create table ${table} (id integer primary key, value text)`);
      await assert.rejects(verifyProtectedTables(client, expected), /RLS must be enabled/);
      await client.query(`alter table ${table} enable row level security`);
      await assert.rejects(verifyProtectedTables(client, expected), /RLS must be forced/);
      await client.query(`alter table ${table} force row level security`);
      await verifyProtectedTables(client, expected);

      for (const operation of ['select', 'insert', 'update']) {
        await client.query(`grant ${operation} (value) on ${table} to auctionpro_worker`);
        await assert.rejects(
          verifyProtectedTables(client, expected),
          new RegExp(`worker.*${operation}`),
        );
        await client.query(`revoke ${operation} (value) on ${table} from auctionpro_worker`);
      }
      await client.query(`grant delete on ${table} to auctionpro_worker`);
      await assert.rejects(verifyProtectedTables(client, expected), /worker.*delete/);
      await client.query(`revoke delete on ${table} from auctionpro_worker`);
      await client.query(`grant select (value) on ${table} to public`);
      await assert.rejects(verifyProtectedTables(client, expected), /worker.*select/);
      await client.query(`revoke select (value) on ${table} from public`);

      for (const role of ['auctionpro_app', 'auctionpro_worker', 'auctionpro_system_functions']) {
        await client.query('savepoint unsafe_owner');
        await client.query(`alter table ${table} owner to ${role}`);
        await assert.rejects(
          verifyProtectedTables(client, expected),
          new RegExp(`${role} must not own`),
        );
        await client.query('rollback to savepoint unsafe_owner');
        await client.query('release savepoint unsafe_owner');
      }
      await verifyProtectedTables(client, expected);
    });
  });
});

test('migration 001 creates pgcrypto and canonical tenants table', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const extension = await client.query("select 1 from pg_extension where extname = 'pgcrypto'");
    assert.equal(extension.rowCount, 1);

    const columns = await client.query(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'tenants'
      order by ordinal_position
    `);

    assert.deepEqual(
      columns.rows.map((row) => row.column_name),
      [
        'id',
        'slug',
        'company_name',
        'status',
        'created_at',
        'updated_at',
        'public_display_name',
        'public_brand_color',
        'public_accent_color',
      ],
    );
  });
});

test('tenants status constraint allows only canonical statuses', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await withRollback(client, async () => {
      for (const status of ['active', 'suspended', 'closed']) {
        await client.query('insert into tenants (slug, company_name, status) values ($1, $2, $3)', [
          `status-${status}`,
          `Status ${status}`,
          status,
        ]);
      }

      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            "insert into tenants (slug, company_name, status) values ('status-archived', 'Archived', 'archived')",
          ),
        /tenants_status_check/,
      );
    });
  });
});

test('tenants slug constraints enforce uniqueness and subdomain-safe format', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    await withRollback(client, async () => {
      await client.query(
        "insert into tenants (slug, company_name) values ('tenant-alpha', 'Tenant Alpha')",
      );

      await assertRejectsWithSavepoint(
        client,
        () =>
          client.query(
            "insert into tenants (slug, company_name) values ('tenant-alpha', 'Duplicate Alpha')",
          ),
        /tenants_slug_key/,
      );

      for (const slug of ['ab', '-tenant', 'tenant-', 'Tenant-Upper', 'tenant_underscore']) {
        await assertRejectsWithSavepoint(
          client,
          () =>
            client.query('insert into tenants (slug, company_name) values ($1, $2)', [
              slug,
              `Invalid ${slug}`,
            ]),
          /tenants_slug_format_check/,
        );
      }
    });
  });
});

test('auctionpro_app can read tenants but cannot write tenants', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const slug = 'runtime-readable';

    await client.query('delete from tenants where slug = $1', [slug]);

    try {
      await client.query('insert into tenants (slug, company_name) values ($1, $2)', [
        slug,
        'Runtime Readable',
      ]);

      await withClient(connectionStringFor('DATABASE_URL'), async (appClient) => {
        const visibleTenant = await appClient.query(
          "select slug, company_name, status from tenants where slug = 'runtime-readable'",
        );

        assert.deepEqual(visibleTenant.rows, [
          {
            slug: 'runtime-readable',
            company_name: 'Runtime Readable',
            status: 'active',
          },
        ]);

        await assert.rejects(
          appClient.query(
            "insert into tenants (slug, company_name) values ('runtime-write', 'Runtime Write')",
          ),
          /permission denied/,
        );
      });
    } finally {
      await client.query('delete from tenants where slug = $1', [slug]);
    }
  });
});

test('auctionpro_migrator owns tenants and auctionpro_app does not bypass RLS', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const result = await client.query(`
      select
        pg_get_userbyid(c.relowner) as owner,
        (select rolbypassrls from pg_roles where rolname = 'auctionpro_app') as app_bypassrls
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'tenants'
    `);

    assert.equal(result.rowCount, 1);
    assert.equal(result.rows[0].owner, 'auctionpro_migrator');
    assert.equal(result.rows[0].app_bypassrls, false);
  });
});
