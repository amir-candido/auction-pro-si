import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import pg from 'pg';
import { migrate } from '../src/db/migrate.ts';
import { assertSyntheticInstance } from '../tests/support.ts';

const run = promisify(execFile);
const target = new URL('./application.sql', import.meta.url);
const check = process.argv[2] === '--check';
if (process.argv.length > 3 || (process.argv[2] && !check))
  throw new Error('Usage: generate.ts [--check]');
const connection = { host: '127.0.0.1', port: 55432 };
const admin = new pg.Client({ ...connection, user: 'postgres', database: 'auctionpro_test' });
const name = `auction_reference_${randomUUID().replaceAll('-', '')}`;
let created = false;
await admin.connect();
try {
  await assertSyntheticInstance(admin);
  const version = await admin.query(
    "SELECT current_setting('server_version_num')::int / 10000 AS major",
  );
  const dumpVersion = await run('docker', [
    'compose',
    'exec',
    '-T',
    'postgres',
    'pg_dump',
    '--version',
  ]);
  if (version.rows[0].major !== 16 || !/^pg_dump \(PostgreSQL\) 16\./.test(dumpVersion.stdout)) {
    throw new Error('Reference generation requires PostgreSQL 16 server and pg_dump 16');
  }
  const roles = await admin.query(
    "SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('auction_owner', 'auction_migrator', 'bidder_read', 'staff_runtime', 'public_read')",
  );
  if (roles.rowCount === 0)
    await admin.query(await readFile(new URL('../role-provisioning.sql', import.meta.url), 'utf8'));
  else if (roles.rowCount !== 5) throw new Error('Incomplete synthetic role provisioning');
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  await admin.query(`GRANT CREATE ON DATABASE "${name}" TO auction_owner`);
  const migrator = new pg.Client({ ...connection, user: 'auction_migrator', database: name });
  await migrator.connect();
  try {
    await migrate(migrator);
  } finally {
    await migrator.end();
  }
  const dump = await run(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'postgres',
      'pg_dump',
      '--username',
      'postgres',
      '--schema-only',
      '--schema',
      'auction_app',
      name,
    ],
    { maxBuffer: 4 * 1024 * 1024 },
  );
  // Newer PostgreSQL 16 patch releases generate a random psql restriction key.
  const sql = dump.stdout.replace(/^\\(?:un)?restrict [^\n]+\n/gm, '');
  const output =
    '-- GENERATED REFERENCE. DO NOT EDIT OR DEPLOY.\n-- Generated from the synthetic PostgreSQL 16 database and ordered migrations.\n-- Add a migration, then regenerate this reference.\n\n' +
    sql;
  if (check) {
    const current = await readFile(target, 'utf8');
    if (current !== output)
      throw new Error(
        'Database reference is stale; run npm run db-reference:generate and review the diff',
      );
  } else await writeFile(target, output);
} finally {
  if (created) await admin.query(`DROP DATABASE "${name}"`);
  await admin.end();
}
