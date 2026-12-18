import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

test('the staff header displays the saved auctioneer name', async () => {
  const result = await build({
    stdin: {
      contents: `import React from 'react';
        import { renderToStaticMarkup } from 'react-dom/server';
        import { StaffLayout } from './apps/staff-web/src/staff-layout.tsx';
        export const render = () => renderToStaticMarkup(<StaffLayout view="auctions" businessName="Synthetic Auction House" onNavigate={() => {}}>Content</StaffLayout>);`,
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
  assert.match(module.render(), /AuctionPro · Synthetic Auction House/);
});
