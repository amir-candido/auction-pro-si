import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

test('migration files use LF line endings', async () => {
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of await readdir(directory)) {
    if (!name.endsWith('.sql')) continue;
    const contents = await readFile(new URL(name, directory), 'utf8');
    assert.ok(!contents.includes('\r'), `${name} contains CR line endings`);
  }
});
