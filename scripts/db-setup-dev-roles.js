#!/usr/bin/env node

const util = require('node:util');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');
const { roles, setupRoles } = require('./db-setup-roles');

function requireDevRolePasswords() {
  for (const role of roles) {
    const password = process.env[role.envPasswordName];

    if (!password) {
      throw new Error(`Set ${role.envPasswordName} before configuring dev database roles.`);
    }

    if (password === role.password || password.startsWith('local_')) {
      throw new Error(`${role.envPasswordName} must not use the local development password.`);
    }
  }
}

async function setupDevRoles() {
  loadDotEnv();
  assertDevDatabaseTarget({
    connectionString: process.env.DB_ADMIN_URL,
    variableName: 'DB_ADMIN_URL',
  });
  requireDevRolePasswords();

  await setupRoles({ loadEnvironment: false });
}

setupDevRoles().catch((error) => {
  const details = error.stack || error.message || util.inspect(error);
  console.error(`Dev role setup failed: ${details}`);
  process.exitCode = 1;
});
