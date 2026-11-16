#!/usr/bin/env node

const util = require('node:util');
const { Client } = require('pg');
const { loadDotEnv } = require('./db-env');

const roles = [
  {
    envPasswordName: 'AUCTIONPRO_MIGRATOR_PASSWORD',
    name: 'auctionpro_migrator',
    password: 'local_migrator_password',
    schemaPrivileges: 'usage, create',
  },
  {
    envPasswordName: 'AUCTIONPRO_APP_PASSWORD',
    name: 'auctionpro_app',
    password: 'local_password',
    schemaPrivileges: 'usage',
  },
  {
    envPasswordName: 'AUCTIONPRO_WORKER_PASSWORD',
    name: 'auctionpro_worker',
    password: 'local_worker_password',
    schemaPrivileges: 'usage',
  },
];

const noLoginRoles = [
  {
    name: 'auctionpro_system_functions',
  },
];

async function upsertRole(client, role) {
  const password = process.env[role.envPasswordName] || role.password;

  await client.query(
    `
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = $role$${role.name}$role$) then
        execute format(
          'create role %I login password %L nosuperuser nocreatedb nocreaterole noinherit nobypassrls',
          $role$${role.name}$role$,
          $password$${password}$password$
        );
      else
        execute format(
          'alter role %I with login password %L nosuperuser nocreatedb nocreaterole noinherit nobypassrls',
          $role$${role.name}$role$,
          $password$${password}$password$
        );
      end if;
    end
    $$;
    `,
  );
}

async function setupRoles(options = {}) {
  if (options.loadEnvironment !== false) {
    loadDotEnv();
  }

  const connectionString = process.env.DB_ADMIN_URL;

  if (!connectionString) {
    throw new Error('Set DB_ADMIN_URL before setting up local database roles.');
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const databaseNameResult = await client.query('select current_database() as database_name');
    const databaseName = databaseNameResult.rows[0].database_name;

    for (const role of noLoginRoles) {
      await client.query(
        `
        do $$
        begin
          if not exists (select 1 from pg_roles where rolname = $role$${role.name}$role$) then
            execute format(
              'create role %I nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls',
              $role$${role.name}$role$
            );
          end if;
        end
        $$;
        `,
      );
    }

    for (const role of roles) {
      await upsertRole(client, role);
    }

    await client.query('grant auctionpro_system_functions to auctionpro_migrator');

    for (const role of roles) {
      const databaseIdentifier = client.escapeIdentifier(databaseName);
      const roleIdentifier = client.escapeIdentifier(role.name);

      await client.query(`grant connect on database ${databaseIdentifier} to ${roleIdentifier}`);
      await client.query(`grant ${role.schemaPrivileges} on schema public to ${roleIdentifier}`);

      if (role.name === 'auctionpro_migrator') {
        await client.query(`grant create on database ${databaseIdentifier} to ${roleIdentifier}`);
      } else {
        await client.query(
          `revoke create on database ${databaseIdentifier} from ${roleIdentifier}`,
        );
      }
    }

    for (const role of noLoginRoles) {
      const roleIdentifier = client.escapeIdentifier(role.name);
      await client.query(`grant usage, create on schema public to ${roleIdentifier}`);
    }

    await client.query(`
      do $$
      begin
        if to_regclass('public.schema_migrations') is not null then
          alter table public.schema_migrations owner to auctionpro_migrator;
        end if;
      end
      $$;
    `);

    console.log('Database roles are configured.');
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  setupRoles().catch((error) => {
    const details = error.stack || error.message || util.inspect(error);
    console.error(`Role setup failed: ${details}`);
    process.exitCode = 1;
  });
}

module.exports = { roles, setupRoles };
