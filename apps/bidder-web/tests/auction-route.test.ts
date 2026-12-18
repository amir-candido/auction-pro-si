import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

test('bidders can browse auctions and follow the auction detail and back links', async () => {
  const bundle = await build({
    entryPoints: ['apps/bidder-web/src/main.tsx'],
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    loader: { '.css': 'empty', '.webp': 'empty', '.mp4': 'empty' },
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.VITE_AUCTIONS_LIVE': '"false"' },
  });
  const auction = {
    id: 'auction-1', title: 'Example auction', description: null,
    startsAt: '2027-04-01T16:00:00Z', closesAt: null, timeZone: 'UTC',
    buyerPremiumPercent: 10, currency: 'CAD', depositRequired: false,
    terms: 'Example terms', collectionLocation: null, collectionInstructions: null,
  };
  async function open(path: string) {
    const dom = new JSDOM('<div id="root"></div>', {
      url: `http://localhost${path}`, runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const requests: string[] = [];
    dom.window.fetch = async (input) => {
      requests.push(String(input));
      return { ok: true, json: async () => String(input).endsWith('/auction-1') ? auction : [auction] } as Response;
    };
    dom.window.eval(bundle.outputFiles[0].text);
    for (let i = 0; i < 50 && !dom.window.document.querySelector('article'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return { dom, requests };
  }
  const list = await open('/auctions');
  assert.deepEqual(list.requests, ['/api/auctions']);
  const detailPath = list.dom.window.document.querySelector('article a')?.getAttribute('href');
  assert.equal(detailPath, '/auctions?auction=auction-1');
  list.dom.window.close();

  const detail = await open(detailPath!);
  assert.deepEqual(detail.requests, ['/api/auctions/auction-1']);
  assert.match(detail.dom.window.document.body.textContent!, /Example terms/);
  const back = [...detail.dom.window.document.querySelectorAll('article a')].find((link) => link.textContent === 'Back to auctions');
  assert.equal(back?.getAttribute('href'), '/auctions');
  detail.dom.window.close();
});
