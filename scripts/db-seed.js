#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const { Client } = require('pg');
const { loadDotEnv } = require('./db-env');
const { seedDevStaff } = require('./db-seed-dev-staff');

const repoRoot = path.resolve(__dirname, '..');
const seedFiles = [path.join(repoRoot, 'packages', 'db', 'seeds', 'dev-tenants.sql')];

async function seed(options = {}) {
  if (options.loadEnvironment !== false) {
    loadDotEnv();
  }

  const connectionString =
    options.connectionString || process.env.MIGRATOR_DATABASE_URL || process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error('Set MIGRATOR_DATABASE_URL or DATABASE_URL before running seeds.');
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    for (const seedFile of seedFiles) {
      const sql = fs.readFileSync(seedFile, 'utf8');

      await client.query('begin');

      try {
        await client.query(sql);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }

      console.log(`Applied seed: ${path.relative(repoRoot, seedFile)}`);
    }

    await seedDevStaff({
      client,
      connectionString,
      loadEnvironment: false,
    });
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  seed().catch((error) => {
    const details = error.stack || error.message || util.inspect(error);
    console.error(`Seed failed: ${details}`);
    process.exitCode = 1;
  });
}

module.exports = { seed };
