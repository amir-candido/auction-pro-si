import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localImageStorage } from '../src/image-storage.ts';

test('local auction image storage persists and removes an image', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'auction-images-'));
  try {
    const storage = localImageStorage(directory);
    const bytes = Buffer.from('synthetic image');
    await storage.put('e4e2cc61-13e2-48c4-8fdc-3545be47f58e', bytes);
    assert.deepEqual(await localImageStorage(directory).get('e4e2cc61-13e2-48c4-8fdc-3545be47f58e'), bytes);
    await storage.remove('e4e2cc61-13e2-48c4-8fdc-3545be47f58e');
    assert.equal(await storage.get('e4e2cc61-13e2-48c4-8fdc-3545be47f58e'), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
