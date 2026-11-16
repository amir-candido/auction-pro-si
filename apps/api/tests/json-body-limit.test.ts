import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const apiEntrypoint = path.resolve(testDir, '..', 'src', 'index.ts');
const repoRoot = path.resolve(testDir, '..', '..', '..');

test('API rejects oversized required and optional JSON bodies before authentication or database access', async () => {
  const api = await startApi();
  const oversizedBody = JSON.stringify({ padding: 'x'.repeat(64 * 1024) });

  try {
    const required = await requestJson(
      api.port,
      '/bidder/profile',
      'json-body-limit-required',
      oversizedBody,
    );
    const optional = await requestJson(
      api.port,
      '/auctions/00000000-0000-4000-8000-000000000001/registration',
      'json-body-limit-optional',
      oversizedBody,
    );

    assert.deepEqual(required, {
      body: { error: 'request_body_too_large', request_id: 'json-body-limit-required' },
      statusCode: 413,
    });
    assert.deepEqual(optional, {
      body: { error: 'request_body_too_large', request_id: 'json-body-limit-optional' },
      statusCode: 413,
    });
  } finally {
    api.process.kill('SIGTERM');
    await new Promise<void>((resolve) => api.process.once('exit', () => resolve()));
  }
});

async function startApi(): Promise<{
  port: number;
  process: ReturnType<typeof spawn>;
}> {
  const apiProcess = spawn(process.execPath, ['--experimental-strip-types', apiEntrypoint], {
    cwd: repoRoot,
    env: {
      ...process.env,
      APP_ENV: 'test',
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await new Promise<number>((resolve, reject) => {
    let output = '';
    apiProcess.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      const lines = output.split('\n');
      output = lines.pop() || '';

      for (const line of lines) {
        const parsed = JSON.parse(line) as { action?: string; port?: number; result?: string };
        if (
          parsed.action === 'api.listen' &&
          parsed.result === 'ok' &&
          typeof parsed.port === 'number'
        ) {
          resolve(parsed.port);
        }
      }
    });
    apiProcess.once('error', reject);
    apiProcess.once('exit', (code) =>
      reject(new Error(`API exited before listening: ${code}; stdout=${output}`)),
    );
  });

  return { port, process: apiProcess };
}

function requestJson(
  port: number,
  path: string,
  requestId: string,
  body: string,
): Promise<{ body: unknown; statusCode: number | undefined }> {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: {
          'content-length': Buffer.byteLength(body),
          'content-type': 'application/json',
          'x-request-id': requestId,
        },
      },
      (response) => {
        let responseBody = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (responseBody += chunk));
        response.on('end', () =>
          resolve({ body: JSON.parse(responseBody), statusCode: response.statusCode }),
        );
      },
    );
    request.once('error', reject);
    request.end(body);
  });
}
