import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

test('staff notifications provide a dismiss control', async () => {
  const result = await build({
    stdin: {
      contents: `import React from 'react';
        import { renderToStaticMarkup } from 'react-dom/server';
        import { Notification } from './apps/staff-web/src/notification.tsx';
        export const render = () => renderToStaticMarkup(React.createElement(Notification, { type: 'success' }, 'Settings saved.'));`,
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
  ).catch((error: Error) => {
    throw new Error(error.message);
  });
  let html: string;
  try {
    html = module.render();
  } catch (error) {
    throw new Error((error as Error).message);
  }
  assert.match(html, /Settings saved\./);
  assert.match(html, /Dismiss/i);
});
