import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Package an already-built preview. CI supplies the full source revision associated
// with the checkout; this script does not build the app or verify the checkout itself.
const [buildArg, outputArg, commit] = process.argv.slice(2);
if (!buildArg || !outputArg || !/^[0-9a-f]{40}$/.test(commit ?? '')) {
  throw new Error('Usage: node artifact.mjs BUILD_DIRECTORY OUTPUT_DIRECTORY FULL_COMMIT_SHA');
}
const output  = resolve(outputArg);
const staging = await mkdtemp(join(tmpdir(), 'auctionpro-build-'));
const sha256  = data => createHash('sha256').update(data).digest('hex');
try {
  // Work on a copy so adding deployment metadata does not change the original build.
  await cp(resolve(buildArg), staging, { recursive: true });
  const indexPath = join(staging, 'index.html');
  const html = await readFile(indexPath, 'utf8');
  // Put the revision in the entry page so the publisher can connect the HTML served
  // to the revision in the manifest. Reject an unexpected or already-marked entry.
  if (!html.includes('</head>') || html.includes('name="auctionpro-commit"')) throw new Error('Unexpected entry document');
  const entry = html.replace('</head>', `<meta name="auctionpro-commit" content="${commit}">\n</head>`);
  await writeFile(indexPath, entry);
  await mkdir(output, { recursive: true });
  const archive = join(output, 'preview.tar.gz');
  // Normalize archive ordering and metadata so file timestamps and local ownership
  // do not needlessly change the resulting archive. These flags require GNU tar.
  await run('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '-czf', archive, '-C', staging, '.']);
  // Keep the manifest outside the archive: including the archive's own digest inside
  // it would make the digest self-referential. Hashes detect changes, but do not prove
  // who created either file; obtain both from the trusted CI run.
  const manifest = { version: 1, commit, sha256: sha256(await readFile(archive)), entrySha256: sha256(entry) };
  await writeFile(join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
} finally {
  // Clean up the temporary copy on success and on failure.
  await rm(staging, { recursive: true, force: true });
}
