import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

test('staff can reopen formatted description in the editor', async () => {
  const bundle = await build({ stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {DescriptionEditor} from './apps/staff-web/src/auctions/description-editor.tsx'; createRoot(document.getElementById('root')).render(<DescriptionEditor value={'auctionpro-rich-v1:' + JSON.stringify({ops:[{insert:'Important',attributes:{bold:true}},{insert:'\\n'}]})} disabled={false} onChange={(value) => { window.savedDescription = value; }} />);`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic', loader: { '.css': 'empty' } });
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.eval(bundle.outputFiles[0].text);
  for (let i = 0; i < 50 && !dom.window.document.querySelector('.ql-editor strong'); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(dom.window.document.querySelector('.ql-editor strong')?.textContent, 'Important');
  assert.ok(dom.window.document.querySelector('button.ql-bold'));
  assert.ok(dom.window.document.querySelector('button.ql-link'));
  dom.window.document.querySelector('.ql-editor strong')!.textContent = 'Updated';
  for (let i = 0; i < 50 && !(dom.window as any).savedDescription; i++) await new Promise(resolve => setTimeout(resolve, 10));
  const saved = (dom.window as any).savedDescription as string;
  assert.ok(saved.startsWith('auctionpro-rich-v1:'));
  assert.deepEqual(JSON.parse(saved.slice('auctionpro-rich-v1:'.length)), { ops: [{ insert: 'Updated', attributes: { bold: true } }, { insert: '\n' }] });
  dom.window.close();
});
