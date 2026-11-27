import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicHostnameFromHeaders, resolvePublicTenant } from '../src/public-tenant.ts';

const apiTestDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(apiTestDir, '..', '..', '..');
const apiEntrypoint = path.join(repoRoot, 'apps', 'api', 'src', 'index.ts');
const apiDatabaseUrl =
  process.env.API_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://auctionpro_app:local_password@localhost:5432/auctionpro';

function readJsonLine(stream, processHandle, stderrLines, predicate) {
  return new Promise((resolve, reject) => {
    let buffer = '';

    function onData(chunk) {
      buffer += chunk.toString('utf8');

      for (;;) {
        const newlineIndex = buffer.indexOf('\n');

        if (newlineIndex === -1) {
          return;
        }

        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);

        if (!line.trim()) {
          continue;
        }

        let parsed;

        try {
          parsed = JSON.parse(line);
        } catch (error) {
          reject(error);
          return;
        }

        if (predicate(parsed)) {
          cleanup();
          resolve(parsed);
          return;
        }
      }
    }

    function onError(error) {
      cleanup();
      reject(error);
    }

    function onExit(code, signal) {
      cleanup();
      reject(
        new Error(
          `API process exited before expected log line: code=${code} signal=${signal} stderr=${stderrLines.join('')}`,
        ),
      );
    }

    function cleanup() {
      stream.off('data', onData);
      stream.off('error', onError);
      processHandle.off('exit', onExit);
    }

    stream.on('data', onData);
    stream.on('error', onError);
    processHandle.on('exit', onExit);
  });
}

function requestJson(port, requestPath, requestId, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        headers: {
          'x-request-id': requestId,
          ...headers,
        },
        hostname: '127.0.0.1',
        method: 'GET',
        path: requestPath,
        port,
      },
      (response) => {
        let body = '';

        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => {
          try {
            resolve({
              body: JSON.parse(body),
              headers: response.headers,
              statusCode: response.statusCode,
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );

    request.on('error', reject);
    request.end();
  });
}

async function startApi(envOverrides = {}) {
  const apiProcess = spawn(process.execPath, ['--experimental-strip-types', apiEntrypoint], {
    env: {
      ...process.env,
      API_DATABASE_URL: apiDatabaseUrl,
      APP_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '0',
      ...envOverrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderrLines = [];

  apiProcess.stderr.on('data', (chunk) => {
    stderrLines.push(chunk.toString('utf8'));
  });

  const listenLog = await readJsonLine(
    apiProcess.stdout,
    apiProcess,
    stderrLines,
    (line) => line.action === 'api.listen' && line.result === 'ok',
  );

  return {
    apiProcess,
    port: listenLog.port,
    stderrLines,
    stop() {
      apiProcess.kill();
    },
  };
}

test('GET /public/tenant resolves tenant-a and tenant-b from public host', async () => {
  const api = await startApi();

  try {
    const tenantA = await requestJson(api.port, '/public/tenant', 'api-public-tenant-a', {
      host: 'tenant-a.auction-pro.test',
    });
    const tenantB = await requestJson(api.port, '/public/tenant', 'api-public-tenant-b', {
      host: 'tenant-b.auction-pro.test',
    });

    assert.equal(tenantA.statusCode, 200);
    assert.equal(tenantB.statusCode, 200);
    assert.deepEqual(Object.keys(tenantA.body).sort(), ['request_id', 'tenant']);
    assert.deepEqual(Object.keys(tenantA.body.tenant).sort(), [
      'companyName',
      'hostname',
      'publicAccentColor',
      'publicBrandColor',
      'publicDisplayName',
      'slug',
      'tenantId',
    ]);
    assert.equal(tenantA.body.tenant.slug, 'tenant-a');
    assert.equal(tenantA.body.tenant.hostname, 'tenant-a.auction-pro.test');
    assert.equal(tenantA.body.tenant.publicDisplayName, 'Tenant A Auctioneers');
    assert.equal(tenantB.body.tenant.slug, 'tenant-b');
    assert.notEqual(tenantA.body.tenant.tenantId, tenantB.body.tenant.tenantId);
    assert.equal(tenantA.headers['cache-control'], 'no-store');
  } finally {
    api.stop();
  }
});

test('GET /public/tenant supports a local/test-only public host override', async () => {
  const api = await startApi();

  try {
    const response = await requestJson(api.port, '/public/tenant', 'api-public-tenant-override', {
      host: '127.0.0.1',
      'x-auctionpro-public-host': 'tenant-a.auction-pro.test',
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.tenant.slug, 'tenant-a');
  } finally {
    api.stop();
  }
});

test('public host override is gated to local/test or explicitly enabled dev', () => {
  const headers = {
    host: 'execute-api.example.test',
    'x-auctionpro-public-host': 'tenant-a.auction-pro.test',
  };

  assert.equal(
    publicHostnameFromHeaders(headers, { APP_ENV: 'test' }),
    'tenant-a.auction-pro.test',
  );
  assert.equal(
    publicHostnameFromHeaders(headers, { APP_ENV: 'local' }),
    'tenant-a.auction-pro.test',
  );
  assert.equal(publicHostnameFromHeaders(headers, { APP_ENV: 'dev' }), 'execute-api.example.test');
  assert.equal(
    publicHostnameFromHeaders(headers, {
      APP_ENV: 'dev',
      AUCTIONPRO_ENABLE_DEV_PUBLIC_HOST_OVERRIDE: 'true',
    }),
    'tenant-a.auction-pro.test',
  );
  assert.equal(
    publicHostnameFromHeaders(headers, {
      APP_ENV: 'production',
      AUCTIONPRO_ENABLE_DEV_PUBLIC_HOST_OVERRIDE: 'true',
    }),
    'execute-api.example.test',
  );
});

test('public host resolution rejects invalid or reserved hosts before querying', async () => {
  let queries = 0;
  let queriedHostname;
  const client = {
    query: async (_query, values) => {
      queries += 1;
      queriedHostname = values[0];
      return { rowCount: 0, rows: [] };
    },
  };

  for (const [host, code] of [
    ['bad..example.test', 'invalid_public_host'],
    ['app.example.test', 'reserved_public_host'],
  ]) {
    await assert.rejects(
      resolvePublicTenant({ client, env: { APP_ENV: 'production' }, headers: { host } }),
      (error) => error.code === code,
    );
  }
  assert.equal(queries, 0);

  await assert.rejects(
    resolvePublicTenant({
      client,
      env: { APP_ENV: 'production', AUCTIONPRO_ENABLE_DEV_PUBLIC_HOST_OVERRIDE: 'true' },
      headers: {
        host: 'unknown.example.test',
        'x-auctionpro-public-host': 'tenant-a.example.test',
        'x-forwarded-host': 'tenant-a.example.test',
      },
    }),
    (error) => error.code === 'public_tenant_not_found',
  );
  assert.equal(queries, 1);
  assert.equal(queriedHostname, 'unknown.example.test');
});

test('GET /public/tenant supports the public host override in explicitly enabled dev', async () => {
  const api = await startApi({
    APP_ENV: 'dev',
    AUCTIONPRO_ENABLE_DEV_PUBLIC_HOST_OVERRIDE: 'true',
  });

  try {
    const response = await requestJson(
      api.port,
      '/public/tenant',
      'api-public-tenant-dev-override',
      {
        host: 'execute-api.example.test',
        'x-auctionpro-public-host': 'tenant-a.auction-pro.test',
      },
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.tenant.slug, 'tenant-a');
  } finally {
    api.stop();
  }
});

test('GET /public/tenant hides unknown and reserved public hosts safely', async () => {
  const unknownApi = await startApi();
  const reservedApi = await startApi();

  try {
    const unknownLogPromise = readJsonLine(
      unknownApi.apiProcess.stdout,
      unknownApi.apiProcess,
      unknownApi.stderrLines,
      (line) =>
        line.action === 'GET /public/tenant' && line.request_id === 'api-public-tenant-unknown',
    );
    const reservedLogPromise = readJsonLine(
      reservedApi.apiProcess.stdout,
      reservedApi.apiProcess,
      reservedApi.stderrLines,
      (line) =>
        line.action === 'GET /public/tenant' && line.request_id === 'api-public-tenant-reserved',
    );

    const unknown = await requestJson(
      unknownApi.port,
      '/public/tenant',
      'api-public-tenant-unknown',
      {
        host: 'unknown.auction-pro.test',
      },
    );
    const reserved = await requestJson(
      reservedApi.port,
      '/public/tenant',
      'api-public-tenant-reserved',
      {
        host: 'app.auction-pro.test',
      },
    );
    const unknownLog = await unknownLogPromise;
    const reservedLog = await reservedLogPromise;

    assert.equal(unknown.statusCode, 404);
    assert.deepEqual(unknown.body, {
      error: 'not_found',
      request_id: 'api-public-tenant-unknown',
    });
    assert.equal(reserved.statusCode, 404);
    assert.deepEqual(reserved.body, {
      error: 'not_found',
      request_id: 'api-public-tenant-reserved',
    });
    assert.equal(unknownLog.error_code, 'public_tenant_not_found');
    assert.equal(reservedLog.error_code, 'reserved_public_host');
    assert.equal(unknownLog.tenant_id, undefined);
    assert.equal(reservedLog.tenant_id, undefined);
  } finally {
    unknownApi.stop();
    reservedApi.stop();
  }
});

test('GET /public/tenant rejects client-supplied tenant context', async () => {
  const api = await startApi();

  try {
    const logPromise = readJsonLine(
      api.apiProcess.stdout,
      api.apiProcess,
      api.stderrLines,
      (line) =>
        line.action === 'GET /public/tenant' && line.request_id === 'api-public-tenant-id-query',
    );
    const response = await requestJson(
      api.port,
      '/public/tenant?tenant_id=00000000-0000-4000-8000-000000000001',
      'api-public-tenant-id-query',
      {
        host: 'tenant-a.auction-pro.test',
      },
    );
    const log = await logPromise;

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.body, {
      error: 'invalid_request',
      request_id: 'api-public-tenant-id-query',
    });
    assert.equal(log.error_code, 'invalid_public_tenant_context');
    assert.equal(log.tenant_id, undefined);
  } finally {
    api.stop();
  }
});
