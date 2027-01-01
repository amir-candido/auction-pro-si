import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

test('published auction shows formatted description and preserves plain text', async () => {
  const bundle = await build({ entryPoints: ['apps/bidder-web/src/auctions/auctions.tsx'], bundle: true, write: false, format: 'iife', jsx: 'automatic', loader: { '.css': 'empty' } });
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/auctions', runScripts: 'outside-only' });
  const common = { startsAt: '2027-04-01T16:00:00Z', timeZone: 'UTC', currency: 'CAD', buyerPremiumPercent: '10', depositRequired: false };
  dom.window.fetch = async () => ({ ok: true, json: async () => [
    { ...common, id: 'one', title: 'Formatted', description: 'auctionpro-rich-v1:' + JSON.stringify({ ops: [{ insert: 'Important', attributes: { bold: true } }, { insert: '\n', attributes: { header: 2 } }, { insert: 'First item' }, { insert: '\n', attributes: { list: 'bullet' } }, { insert: 'Map', attributes: { link: 'https://example.org/map' } }, { insert: '\n' }] }) },
    { ...common, id: 'two', title: 'Plain', description: 'Existing plain text' },
  ] }) as Response;
  dom.window.eval(bundle.outputFiles[0].text);
  for (let i = 0; i < 50 && dom.window.document.querySelectorAll('article').length < 2; i++) await new Promise(resolve => setTimeout(resolve, 10));
  const articles = dom.window.document.querySelectorAll('article');
  assert.equal(articles[0].querySelector('strong')?.textContent, 'Important');
  assert.equal(articles[0].querySelector('h2 strong')?.textContent, 'Important');
  assert.equal(articles[0].querySelector('ul li')?.textContent, 'First item');
  assert.equal(articles[0].querySelector('a[href="https://example.org/map"]')?.textContent, 'Map');
  assert.match(articles[1].textContent!, /Existing plain text/);
  dom.window.close();
});
