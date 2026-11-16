#!/usr/bin/env node

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const { Client } = require('pg');
const { loadDotEnv } = require('./db-env');

const repoRoot = path.resolve(__dirname, '..');
const migrationsDir = path.join(repoRoot, 'packages', 'db', 'migrations');
const metadataTable = 'schema_migrations';
const approvedChecksumCorrections = Object.freeze({
  '063_atomic_invoice_generation.sql': Object.freeze({
    previous: 'bb64a6f511351b243cf60d10206d6df19cf06600c8f42e80141a59e50a0cb93b',
    corrected: '94aead817ed22cfbd719fc3ffafc8a08393521e90ef484053468279d4a48bce1',
  }),
  '064_invoice_approval_outbox_queueing.sql': Object.freeze({
    previous: [
      '27c41fa67d065d8178f33eb57a417f407fa71970e4384f84e6cc39de7c28b512',
      '582cf716a29ff8bc389be7a699a911147488437bce68e6342b9875f71c21e028',
    ],
    corrected: 'd1531038bfdf9e96fc36e4cadbb25c7493ac8dedda24914ee38c78bd23ea679e',
  }),
  '066_settlement_review_hardening.sql': Object.freeze({
    previous: 'fdcfe3b969b354d14572b3762f7d9b5a0474fc427890468ebf1ebbf427647f69',
    corrected: 'd47f62722b6eede15e7575f7c7d88ff638a42adc86185c094f272bcfeef5cc7c',
  }),
});

function checksum(contents) {
  return crypto.createHash('sha256').update(contents).digest('hex');
}

function appliedChecksumDisposition(fileName, appliedChecksum, fileChecksum) {
  if (appliedChecksum === fileChecksum) return 'current';

  const correction = approvedChecksumCorrections[fileName];
  if (
    correction &&
    (Array.isArray(correction.previous)
      ? correction.previous.includes(appliedChecksum)
      : appliedChecksum === correction.previous) &&
    fileChecksum === correction.corrected
  ) {
    return 'approved_correction';
  }

  throw new Error(`Applied migration checksum changed: ${fileName}`);
}

async function ensureMetadataTable(client) {
  await client.query(`
    create table if not exists ${metadataTable} (
      version text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )
  `);
}

async function appliedMigrations(client) {
  const result = await client.query(`select version, checksum from ${metadataTable}`);
  return new Map(result.rows.map((row) => [row.version, row.checksum]));
}

async function migrate(options = {}) {
  if (options.loadEnvironment !== false) {
    loadDotEnv();
  }

  const connectionString =
    options.connectionString || process.env.MIGRATOR_DATABASE_URL || process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error('Set MIGRATOR_DATABASE_URL or DATABASE_URL before running migrations.');
  }

  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((fileName) => fileName.endsWith('.sql'))
    .sort();

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await ensureMetadataTable(client);

    const applied = await appliedMigrations(client);
    let appliedCount = 0;

    for (const fileName of migrationFiles) {
      const filePath = path.join(migrationsDir, fileName);
      const sql = fs.readFileSync(filePath, 'utf8');
      const sqlChecksum = checksum(sql);
      const appliedChecksum = applied.get(fileName);

      if (appliedChecksum) {
        const disposition = appliedChecksumDisposition(fileName, appliedChecksum, sqlChecksum);
        if (disposition === 'approved_correction') {
          await client.query('begin');
          try {
            await client.query(sql);
            const updated = await client.query(
              `update ${metadataTable} set checksum = $1 where version = $2 and checksum = $3`,
              [sqlChecksum, fileName, appliedChecksum],
            );
            if (updated.rowCount !== 1) {
              throw new Error(
                `Could not record approved migration checksum correction: ${fileName}`,
              );
            }
            await client.query('commit');
          } catch (error) {
            await client.query('rollback');
            throw error;
          }
          console.log(`Reapplied approved migration correction: ${fileName}`);
        }

        continue;
      }

      await client.query('begin');

      try {
        await client.query(sql);
        await client.query(`insert into ${metadataTable} (version, checksum) values ($1, $2)`, [
          fileName,
          sqlChecksum,
        ]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }

      appliedCount += 1;
      console.log(`Applied migration: ${fileName}`);
    }

    if (appliedCount === 0) {
      console.log('No pending migrations.');
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  migrate().catch((error) => {
    const details = error.stack || error.message || util.inspect(error);
    console.error(`Migration failed: ${details}`);
    process.exitCode = 1;
  });
}

module.exports = { appliedChecksumDisposition, migrate };
