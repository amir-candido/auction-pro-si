#!/usr/bin/env node

const util = require('node:util');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');
const { seed } = require('./db-seed');

async function seedDevTenants() {
  loadDotEnv();

  const connectionString = process.env.MIGRATOR_DATABASE_URL;

  assertDevDatabaseTarget({
    connectionString,
    requiredUser: 'auctionpro_migrator',
    variableName: 'MIGRATOR_DATABASE_URL',
  });

  await seed({
    connectionString,
    loadEnvironment: false,
  });
}

seedDevTenants().catch((error) => {
  const details = error.stack || error.message || util.inspect(error);
  console.error(`Dev tenant seed failed: ${details}`);
  process.exitCode = 1;
});
