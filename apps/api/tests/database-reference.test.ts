import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

test('the checked-in database reference matches a freshly migrated synthetic database', async () => {
  await exec(process.execPath, ['apps/api/db-reference/generate.ts', '--check']);
});
