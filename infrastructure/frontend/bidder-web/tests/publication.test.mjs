import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publish } from '../publication.mjs';

// These tests inject a small remote interface to isolate sequencing and failure
// behavior. They do not exercise the real AWS CLI or a deployed distribution.
test('publication uploads assets first, waits for invalidation, and fails if the entry is stale', async () => {
  const calls = [];
  const remote = {
    put: async name => calls.push(`put:${name}`),
    invalidate: async () => calls.push('invalidate'),
    wait: async () => calls.push('wait'),
    get: async name => name === 'index.html' ? Buffer.from('stale') : Buffer.from('marker')
  };
  const artifact = { assets: ['assets/app-abc.js'], entry: Buffer.from('new'), marker: Buffer.from('marker') };
  // A matching marker cannot compensate for an entry page from another build.
  await assert.rejects(publish(artifact, remote), /entry/);
  assert.deepEqual(calls, ['put:assets/app-abc.js', 'put:index.html', 'put:version.json', 'invalidate', 'wait']);
});

test('a failed asset upload stops publication and the same artifact can be retried', async () => {
  const calls = [];
  let fail = true;
  const artifact = { assets: ['assets/app-abc.js'], entry: Buffer.from('entry'), marker: Buffer.from('marker') };
  const remote = {
    put: async name => { calls.push(`put:${name}`); if (fail && name.startsWith('assets/')) throw new Error('upload failed'); },
    invalidate: async () => calls.push('invalidate'), wait: async () => calls.push('wait'),
    get: async name => name === 'index.html' ? artifact.entry : artifact.marker,
    verifyAsset: async name => calls.push(`verify:${name}`)
  };
  // The first failure must prevent the entry and marker from being published.
  await assert.rejects(publish(artifact, remote), /upload failed/);
  assert.deepEqual(calls, ['put:assets/app-abc.js']);
  // Retrying the same artifact completes the normal sequence and asset check.
  fail = false;
  await publish(artifact, remote);
  assert.deepEqual(calls.slice(1), ['put:assets/app-abc.js', 'put:index.html', 'put:version.json', 'invalidate', 'wait', 'verify:assets/app-abc.js']);
});

test('a failed asset check does not report publication as successful', async () => {
  // Even with matching entry and marker bytes, a failed asset check fails the run.
  const artifact = { assets: ['assets/app-abc.js'], entry: Buffer.from('entry'), marker: Buffer.from('marker') };
  const remote = {
    put: async () => {}, invalidate: async () => 'invalidation', wait: async () => {},
    get: async name => name === 'index.html' ? artifact.entry : artifact.marker,
    verifyAsset: async () => { throw new Error('asset mismatch'); }
  };
  await assert.rejects(publish(artifact, remote), /asset mismatch/);
});
