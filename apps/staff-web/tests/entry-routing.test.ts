import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { readFile } from 'node:fs/promises';

test('staff URLs open the connected app and the removed publication URL opens the prototype', async () => {
  const result = await build({
    stdin: { contents: await readFile('apps/staff-web/src/main.tsx', 'utf8'), loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    define: { 'import.meta.env.VITE_STAFF_PUBLICATION_LIVE': '"false"' },
    plugins: [{
      name: 'observe-entry',
      setup(builder) {
        builder.onResolve({ filter: /\.\/(staff-entry|prototype)\.tsx$/ }, (args) => ({ path: args.path, namespace: 'entry' }));
        builder.onLoad({ filter: /.*/, namespace: 'entry' }, (args) => ({ contents: `globalThis.opened = ${JSON.stringify(args.path)};` }));
      },
    }],
  });
  for (const [pathname, expected] of [
    ['/staff/auctions', './staff-entry.tsx'],
    ['/staff/settings', './staff-entry.tsx'],
    ['/publication', './prototype.tsx'],
  ]) {
    const context = { window: { location: { pathname } }, opened: '' };
    runInNewContext(result.outputFiles[0].text, context);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(context.opened, expected, pathname);
  }
});
