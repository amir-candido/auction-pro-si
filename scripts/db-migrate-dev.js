#!/usr/bin/env node

const util = require('node:util');
const { assertDevDatabaseTarget } = require('./db-dev-guard');
const { loadDotEnv } = require('./db-env');
const { migrate } = require('./db-migrate');

async function migrateDev() {
  loadDotEnv();

  const connectionString = process.env.MIGRATOR_DATABASE_URL;

  assertDevDatabaseTarget({
    connectionString,
    requiredUser: 'auctionpro_migrator',
    variableName: 'MIGRATOR_DATABASE_URL',
  });

  await migrate({
    connectionString,
    loadEnvironment: false,
  });
}

migrateDev().catch((error) => {
  const details = error.stack || error.message || util.inspect(error);
  console.error(`Dev migration failed: ${details}`);
  process.exitCode = 1;
});
