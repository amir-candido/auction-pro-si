import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

test('the auctions screen presents a searchable table of connected auctions', async () => {
  const result = await build({
    stdin: {
      contents: `import React from 'react';
        import { renderToStaticMarkup } from 'react-dom/server';
        import { AuctionList } from './apps/staff-web/src/auctions/auction-list.tsx';
        export const render = () => renderToStaticMarkup(<AuctionList auctions={[{id: '1', title: 'Synthetic sale', status: 'draft', closesAt: null}]} busy={false} onSelect={() => {}} />);`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    bundle: true,
    jsx: 'automatic',
    platform: 'node',
    format: 'esm',
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/package.json');",
    },
    loader: { '.css': 'empty' },
    write: false,
  });
  const module = await import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`
  );
  const html = module.render();
  assert.match(html, /All auctions/);
  assert.match(html, /Find auctions/);
  assert.match(html, /Synthetic sale/);
  assert.match(html, /Scheduled close/);
});
