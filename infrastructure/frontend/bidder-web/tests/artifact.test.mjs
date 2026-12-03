import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
import { createHash } from 'node:crypto';

test('the artifact binds the source revision to the entry and a digest of the archive', async () => {
  // Use a tiny synthetic build to exercise the same packaging command used by CI.
  const dir = await mkdtemp(join(tmpdir(), 'auctionpro-artifact-'));
  const build = join(dir, 'build');
  const out = join(dir, 'out');
  await mkdir(join(build, 'assets'), { recursive: true });
  await writeFile(join(build, 'index.html'), '<html><head></head><body></body></html>');
  await writeFile(join(build, 'assets', 'app-ABC123.js'), 'example');
  const revision = 'a'.repeat(40);
  await run(process.execPath, ['infrastructure/frontend/bidder-web/artifact.mjs', build, out, revision]);
  // Independently hash the archive and extracted entry, then compare those bytes
  // with the manifest and the revision embedded in the entry document.
  const archive = await readFile(join(out, 'preview.tar.gz'));
  const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
  assert.equal(manifest.commit, revision);
  assert.equal(manifest.sha256, createHash('sha256').update(archive).digest('hex'));
  const { stdout: entry } = await run('tar', ['-xOzf', join(out, 'preview.tar.gz'), './index.html'], { encoding: 'utf8' });
  assert.match(entry, new RegExp(`<meta name="auctionpro-commit" content="${revision}">`));
  assert.equal(manifest.entrySha256, createHash('sha256').update(entry).digest('hex'));
});

test('publication rejects an artifact whose archive was modified before any AWS operation', async () => {
  // Deliberately supply a digest that does not match the archive. The publisher
  // should stop at local verification, before it attempts to invoke the AWS CLI.
  const dir = await mkdtemp(join(tmpdir(), 'auctionpro-tamper-'));
  await writeFile(join(dir, 'preview.tar.gz'), 'changed');
  await writeFile(join(dir, 'manifest.json'), JSON.stringify({ version: 1, commit: 'a'.repeat(40), sha256: 'b'.repeat(64), entrySha256: 'c'.repeat(64) }));
  await assert.rejects(run(process.execPath, ['infrastructure/frontend/bidder-web/deploy.mjs', dir, 'preview-bucket', 'E123456', 'https://example.cloudfront.net', '123456789012', 'preview']), /archive digest/);
});
