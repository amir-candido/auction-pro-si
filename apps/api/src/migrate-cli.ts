import pg from 'pg';
import { migrate } from './db/migrate.ts';

const connectionString = process.env.MIGRATOR_DATABASE_URL;
if (!connectionString) {
  console.error(JSON.stringify({ event: 'migration_configuration_missing' }));
  process.exitCode = 1;
} else {
  const client = new pg.Client({ connectionString });
  try {
    await client.connect();
    await migrate(client);
    console.log(JSON.stringify({ event: 'migrations_complete' }));
  } catch {
    // Database errors can include connection details; do not log them.
    console.error(JSON.stringify({ event: 'migrations_failed' }));
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
