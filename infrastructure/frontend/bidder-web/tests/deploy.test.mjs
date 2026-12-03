import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, chmod, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

test('publisher verifies its target and publishes and retries a synthetic artifact', async () => {
  // Give the real publisher a disposable synthetic build and a private test
  // directory. All files and the revision here are fictional.
  const dir = await mkdtemp(join(tmpdir(), 'auctionpro-deploy-test-'));
  const build = join(dir, 'build'), artifact = join(dir, 'artifact'), bin = join(dir, 'bin'), store = join(dir, 'store');
  await mkdir(join(build, 'assets'), { recursive: true });
  await mkdir(bin); await mkdir(store);
  await writeFile(join(build, 'index.html'), '<html><head></head><body>preview</body></html>');
  await writeFile(join(build, 'assets', 'app-ABC12345.js'), 'asset');
  await run(process.execPath, ['infrastructure/frontend/bidder-web/artifact.mjs', build, artifact, 'a'.repeat(40)]);
  // Put a fake `aws` executable first on PATH. It implements only the calls this
  // scenario needs, records their order, and stores objects in local files. It is
  // a test double, not evidence of real AWS permissions or API behavior.
  const aws = `#!/usr/bin/env node\n${String.raw`
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), store = process.env.FAKE_STORE;
if (process.env.REQUIRE_ENV_CREDENTIALS && args.includes('--profile')) { fs.writeSync(2, 'unexpected profile'); process.exit(1); }
const get = n => args[args.indexOf(n) + 1];
fs.appendFileSync(path.join(store, 'calls'), args.slice(0, 2).join(' ') + '\n');
if (args[0] === 'sts') fs.writeSync(1, JSON.stringify({ Account: '123456789012', Arn: process.env.FAKE_IDENTITY || 'arn:aws:iam::123456789012:role/operator' }));
else if (args[0] === 'cloudfront' && args[1] === 'get-distribution') fs.writeSync(1, JSON.stringify({ Distribution: { DomainName: 'example.cloudfront.net', DistributionConfig: { Origins: { Items: [{ DomainName: 'preview-bucket.s3.ca-central-1.amazonaws.com' }] } } } }));
else if (args[0] === 'cloudfront' && args[1] === 'create-invalidation') fs.writeSync(1, JSON.stringify({ Invalidation: { Id: 'I1' } }));
else if (args[0] === 'cloudfront' && args[1] === 'wait') {}
else if (args[0] === 's3api' && args[1] === 'put-object') {
  const dest = path.join(store, get('--key')); fs.mkdirSync(path.dirname(dest), { recursive: true });
  try { fs.copyFileSync(get('--body'), dest, fs.constants.COPYFILE_EXCL); } catch (e) { if (e.code === 'EEXIST') { fs.writeSync(2, 'PreconditionFailed'); process.exit(1); } throw e; }
} else if (args[0] === 's3api' && args[1] === 'delete-object') fs.unlinkSync(path.join(store, get('--key')));
else if (args[0] === 's3api' && args[1] === 'get-object') fs.copyFileSync(path.join(store, get('--key')), args[args.indexOf('--key') + 2]);
else if (args[0] === 's3' && args[1] === 'cp') {
  if (process.env.FAIL_MARKER && args[3].endsWith('/version.json')) { fs.writeSync(2, 'marker upload failed'); process.exit(1); }
  fs.copyFileSync(args[2], path.join(store, args[3].split('/').pop()));
}
else { console.error('unexpected AWS call', args); process.exit(1); }
`}`;
  await writeFile(join(bin, 'aws'), aws); await chmod(join(bin, 'aws'), 0o755);
  // Replace viewer-facing fetches with reads from the fake object store. This
  // keeps the whole scenario local while exercising the publisher's HTTP checks.
  const preload = join(dir, 'fetch.mjs');
  await writeFile(preload, `import { readFile } from 'node:fs/promises';\nimport { join } from 'node:path';\nglobalThis.fetch = async url => new Response(await readFile(join(process.env.FAKE_STORE, new URL(url).pathname)));\n`);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_STORE: store, NODE_OPTIONS: `--import ${preload}` };
  const args = ['infrastructure/frontend/bidder-web/deploy.mjs', artifact, 'preview-bucket', 'E123456', 'https://example.cloudfront.net', '123456789012', 'preview'];
  // An existing publication lock must stop a second publisher before it changes
  // any preview object, including when the lock was left by an interrupted run.
  await mkdir(join(store, 'control'), { recursive: true });
  // Environment credentials must resolve to the explicitly expected assumed role
  // before the publisher changes any object.
  const oidcArgs = [...args.slice(0, -1), '--environment', 'preview-publisher', 'a'.repeat(40)];
  const missingCredentials = { ...env, AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '', AWS_SESSION_TOKEN: '' };
  await assert.rejects(run(process.execPath, oidcArgs, { env: missingCredentials }), /environment credentials/i);
  const oidcEnv = { ...env, AWS_ACCESS_KEY_ID: 'synthetic', AWS_SECRET_ACCESS_KEY: 'synthetic', AWS_SESSION_TOKEN: 'synthetic' };
  await assert.rejects(run(process.execPath, [...oidcArgs.slice(0, -1), 'b'.repeat(40)], { env: oidcEnv }), /expected revision/i);
  await assert.rejects(readFile(join(store, 'calls')), { code: 'ENOENT' });
  await assert.rejects(run(process.execPath, oidcArgs, { env: oidcEnv }), /expected assumed role/i);
  await assert.rejects(readFile(join(store, 'index.html')), { code: 'ENOENT' });
  await run(process.execPath, oidcArgs, { env: { ...oidcEnv, REQUIRE_ENV_CREDENTIALS: '1', FAKE_IDENTITY: 'arn:aws:sts::123456789012:assumed-role/preview-publisher/test-session' } });
  await unlink(join(store, 'index.html'));
  await writeFile(join(store, 'control', 'publish.lock'), 'another publisher');
  await assert.rejects(run(process.execPath, args, { env }), /publication lock/i);
  await assert.rejects(readFile(join(store, 'index.html')), { code: 'ENOENT' });
  await unlink(join(store, 'control', 'publish.lock'));
  // Publish once, then run the same artifact again to exercise the existing-asset
  // path. A valid retry reuses the immutable asset and republishes the entry.
  await run(process.execPath, args, { env });
  await run(process.execPath, args, { env });
  assert.equal(await readFile(join(store, 'assets', 'app-ABC12345.js'), 'utf8'), 'asset');
  assert.equal(JSON.parse(await readFile(join(store, 'version.json'), 'utf8')).commit, 'a'.repeat(40));
  // Check the identity/target checks and publication order observed by the fake.
  const calls = await readFile(join(store, 'calls'), 'utf8');
  assert.match(calls, /sts get-caller-identity\ncloudfront get-distribution\ns3api put-object\ns3api put-object\ns3 cp\ns3 cp\ncloudfront create-invalidation\ncloudfront wait\ns3api delete-object/);
  assert.match(calls, /s3api get-object/);
  // A failed marker upload leaves a mixed state. Republishing the retained
  // known-good artifact restores and verifies both entry and marker.
  const newer = join(dir, 'newer');
  await writeFile(join(build, 'index.html'), '<html><head></head><body>new preview</body></html>');
  await run(process.execPath, ['infrastructure/frontend/bidder-web/artifact.mjs', build, newer, 'b'.repeat(40)]);
  await assert.rejects(run(process.execPath, [args[0], newer, ...args.slice(2)], { env: { ...env, FAIL_MARKER: '1' } }), /marker upload failed/);
  assert.match(await readFile(join(store, 'index.html'), 'utf8'), /new preview/);
  assert.equal(JSON.parse(await readFile(join(store, 'version.json'), 'utf8')).commit, 'a'.repeat(40));
  await run(process.execPath, args, { env });
  assert.match(await readFile(join(store, 'index.html'), 'utf8'), /<body>preview<\/body>/);
  assert.equal(JSON.parse(await readFile(join(store, 'version.json'), 'utf8')).commit, 'a'.repeat(40));
  // A filename collision with different bytes must fail instead of overwriting an
  // asset that an existing browser session may still need.
  await writeFile(join(store, 'assets', 'app-ABC12345.js'), 'different bytes');
  await assert.rejects(run(process.execPath, args, { env }), /Existing immutable asset differs/);
});
