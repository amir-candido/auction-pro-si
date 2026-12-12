import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { publish } from './publication.mjs';

// Draft operator-run publisher for the synthetic bidder preview. The README records
// the remaining review and deployed-verification work. Running this script makes AWS
// changes; local fake-AWS tests do not establish that it is ready for deployment.
const run = promisify(execFile);
const [artifactDir, bucket, distribution, origin, account, profile, expectedRole, expectedRevision, ...extra] = process.argv.slice(2);
const environmentCredentials = profile === '--environment';
// Require explicit target details and a named profile so the operator can review
// the intended account and resources before invoking the publisher.
if (!artifactDir || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket ?? '') || !/^E[A-Z0-9]+$/.test(distribution ?? '') || !/^https:\/\/[a-z0-9-]+\.cloudfront\.net$/.test(origin ?? '') || !/^\d{12}$/.test(account ?? '') || !profile || profile === 'default' || extra.length || (environmentCredentials ? !/^[\w+=,.@-]{1,64}$/.test(expectedRole ?? '') || !/^[a-f0-9]{40}$/.test(expectedRevision ?? '') : expectedRole !== undefined || expectedRevision !== undefined || profile.startsWith('-'))) {
  throw new Error('Usage: node deploy.mjs ARTIFACT_DIR BUCKET DISTRIBUTION_ID https://HOST.cloudfront.net ACCOUNT_ID NON_DEFAULT_PROFILE | --environment EXPECTED_ROLE_NAME EXPECTED_REVISION');
}
if (environmentCredentials && !['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN'].every(key => process.env[key])) throw new Error('Temporary environment credentials are required');
const aws = async (...args) => (await run('aws', [...args, ...(environmentCredentials ? [] : ['--profile', profile]), '--region', 'ca-central-1'], { maxBuffer: 5_000_000 })).stdout;
const hash = data => createHash('sha256').update(data).digest('hex');
const dir = resolve(artifactDir);
const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
const archive = join(dir, 'preview.tar.gz');
// Validate the manifest shape and archive digest before making AWS calls. This
// detects an altered archive; it does not authenticate the manifest or its source.
if (manifest.version !== 1 || !/^[a-f0-9]{40}$/.test(manifest.commit) || !/^[a-f0-9]{64}$/.test(manifest.sha256) || !/^[a-f0-9]{64}$/.test(manifest.entrySha256) || hash(await readFile(archive)) !== manifest.sha256) throw new Error('Invalid artifact manifest or archive digest');
if (environmentCredentials && manifest.commit !== expectedRevision) throw new Error('Artifact does not match the expected revision');
// Confirm the caller is a non-root identity in the account supplied by the operator.
const identity = JSON.parse(await aws('sts', 'get-caller-identity', '--output', 'json'));
if (identity.Account !== account || identity.Arn.endsWith(':root')) throw new Error('AWS identity does not match the approved non-root account');
const [assumedRoleArn, roleName, sessionName, ...identityExtra] = identity.Arn.split('/');
if (environmentCredentials && (assumedRoleArn !== `arn:aws:sts::${account}:assumed-role` || roleName !== expectedRole || !sessionName || identityExtra.length)) throw new Error('AWS identity is not the expected assumed role');
// Cross-check the hostname and bucket against the chosen distribution before
// uploading. The origin is expected in the selected Canada Central region.
const target = JSON.parse(await aws('cloudfront', 'get-distribution', '--id', distribution, '--output', 'json')).Distribution;
if (`https://${target.DomainName}` !== origin || !target.DistributionConfig.Origins.Items.some(item => item.DomainName === `${bucket}.s3.ca-central-1.amazonaws.com`)) {
  throw new Error('Distribution, hostname, and origin bucket do not match');
}
// Inspect archive names and entry types before extraction. The current artifact
// contract allows only the entry document and flat assets directory; links and
// unexpected paths are rejected. GNU tar supplies both listings.
const listing = (await run('tar', ['-tzf', archive], { maxBuffer: 5_000_000 })).stdout.trim().split('\n');
const types = (await run('tar', ['-tvzf', archive], { maxBuffer: 5_000_000 })).stdout.trim().split('\n');
if (listing.length !== types.length || listing.some((name, i) => !['-', 'd'].includes(types[i][0]) || !/^(\.\/|\.\/index\.html|\.\/assets\/(?:[A-Za-z0-9_-]+\.[A-Za-z0-9]+)?)$/.test(name))) throw new Error('Unexpected archive contents');
const temp = await mkdtemp(join(tmpdir(), 'auctionpro-publish-'));
try {
  await run('tar', ['-xzf', archive, '-C', temp]);
  const entry = await readFile(join(temp, 'index.html'));
  // Check both the entry bytes and its embedded revision against the manifest.
  if (hash(entry) !== manifest.entrySha256 || !entry.includes(Buffer.from(`<meta name="auctionpro-commit" content="${manifest.commit}">`))) throw new Error('Entry identity does not match the manifest');
  const assets = (await readdir(join(temp, 'assets'))).map(name => `assets/${name}`).sort();
  if (!assets.length || assets.some(name => !/-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/.test(name))) throw new Error('Artifact assets must use hashed filenames');
  // Publish the external manifest as the public version marker. The marker is
  // created after extraction and is not part of the archive whose digest it names.
  const marker = Buffer.from(`${JSON.stringify(manifest)}\n`);
  await writeFile(join(temp, 'version.json'), marker);
  const lockFile = join(temp, 'publish.lock');
  await writeFile(lockFile, `${manifest.commit} ${manifest.sha256}\n`);
  const contentTypes = { html: 'text/html; charset=utf-8', json: 'application/json', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', webp: 'image/webp', mp4: 'video/mp4' };
  // Adapt the publication sequence to AWS CLI uploads and HTTP reads. Only the
  // file types listed here are accepted by this draft publisher.
  const remote = {
    async put(name, cache) {
      const type = contentTypes[name.split('.').pop()];
      if (!type) throw new Error(`Unsupported artifact content type: ${name}`);
      if (name.startsWith('assets/')) {
        try {
          // Create each immutable asset only if its key is absent. This protects
          // assets still referenced by an older entry page from being overwritten.
          await aws('s3api', 'put-object', '--bucket', bucket, '--key', name, '--body', join(temp, name), '--if-none-match', '*', '--cache-control', cache, '--content-type', type);
        } catch (error) {
          // A previously uploaded identical asset is safe to reuse on retry. Any
          // other failure, or different bytes at the same key, stops publication.
          if (!String(error.stderr).includes('PreconditionFailed')) throw error;
          const previous = join(temp, 'existing-asset');
          await aws('s3api', 'get-object', '--bucket', bucket, '--key', name, previous);
          if (!(await readFile(previous)).equals(await readFile(join(temp, name)))) throw new Error(`Existing immutable asset differs: ${name}`);
        }
        return;
      }
      // The entry and version marker are mutable and are updated after assets.
      await aws('s3', 'cp', join(temp, name), `s3://${bucket}/${name}`, '--cache-control', cache, '--content-type', type, '--only-show-errors');
    },
    async invalidate() {
      // The app shell can be requested through the root or its explicit filename.
      const result = JSON.parse(await aws('cloudfront', 'create-invalidation', '--distribution-id', distribution, '--paths', '/', '/index.html', '/version.json', '--output', 'json'));
      return result.Invalidation.Id;
    },
    async wait(id) { await aws('cloudfront', 'wait', 'invalidation-completed', '--distribution-id', distribution, '--id', id); },
    async get(name) {
      // Read through CloudFront so the checks exercise the viewer-facing endpoint.
      const response = await fetch(`${origin}/${name}`, { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${name}`);
      return Buffer.from(await response.arrayBuffer());
    },
    async verifyAsset(name) {
      if (!(await this.get(name)).equals(await readFile(join(temp, name)))) throw new Error(`Deployed asset differs: ${name}`);
    }
  };
  // Report success only after publication and all checks in publish() complete.
  try {
    await aws('s3api', 'put-object', '--bucket', bucket, '--key', 'control/publish.lock', '--body', lockFile, '--if-none-match', '*');
  } catch (error) {
    if (String(error.stderr).includes('PreconditionFailed')) throw new Error('Publication lock is held; inspect it before recovery');
    throw error;
  }
  try {
    await publish({ assets, entry, marker }, remote);
  } finally {
    await aws('s3api', 'delete-object', '--bucket', bucket, '--key', 'control/publish.lock');
  }
  process.stdout.write(`Verified preview ${manifest.commit} (${manifest.sha256})\n`);
} finally {
  // Local extracted files are temporary; the input archive remains available for retry.
  await rm(temp, { recursive: true, force: true });
}
