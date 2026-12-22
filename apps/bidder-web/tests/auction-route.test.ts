import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import type { PublicAuction } from '../../../contracts/auctions.ts';

test('bidders can browse auctions and open auction details', async () => {
  const bundle = await build({
    entryPoints: ['apps/bidder-web/src/main.tsx'],
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    loader: { '.css': 'empty', '.webp': 'empty', '.mp4': 'empty' },
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.VITE_AUCTIONS_LIVE': '"false"' },
  });
  const auction: PublicAuction = {
    id: 'auction-1', title: 'Example auction', description: null,
    startsAt: '2027-04-01T16:00:00Z', closesAt: null, timeZone: 'UTC',
    buyerPremiumPercent: '10.0000', currency: 'CAD', depositRequired: false,
    depositAmountCents: null, termsVersion: 1, publishedAt: '2027-01-01T00:00:00Z',
    terms: 'Example terms', collectionLocation: null, collectionInstructions: null,
  };
  async function open(path: string, available = true) {
    const dom = new JSDOM('<div id="root"></div>', {
      url: `http://localhost${path}`, runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const requests: string[] = [];
    dom.window.fetch = async (input) => {
      requests.push(String(input));
      return { ok: available, json: async () => String(input).endsWith('/auction-1') ? auction : [auction] } as Response;
    };
    dom.window.eval(bundle.outputFiles[0].text);
    for (let i = 0; i < 50 && !dom.window.document.querySelector('article, [role="alert"]'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return { dom, requests };
  }
  const loading = new JSDOM('<div id="root"></div>', {
    url: 'http://localhost/auctions', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  let finishRequest!: (response: Response) => void;
  loading.window.fetch = () => new Promise<Response>((resolve) => { finishRequest = resolve; });
  loading.window.eval(bundle.outputFiles[0].text);
  for (let i = 0; i < 50 && !finishRequest; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.match(loading.window.document.body.textContent!, /Loading auctions…/);
  assert.doesNotMatch(loading.window.document.body.textContent!, /No auctions are available yet/);
  finishRequest({ ok: true, json: async () => [] } as Response);
  for (let i = 0; i < 50 && !loading.window.document.body.textContent?.includes('No auctions are available yet.'); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.match(loading.window.document.body.textContent!, /No auctions are available yet\./);
  assert.doesNotMatch(loading.window.document.body.textContent!, /Loading auctions…/);
  loading.window.close();

  const list = await open('/auctions');
  assert.deepEqual(list.requests, ['/api/auctions']);
  const detailPath = list.dom.window.document.querySelector('article a')?.getAttribute('href');
  assert.equal(detailPath, '/auctions?auction=auction-1');
  list.dom.window.close();

  const detail = await open(detailPath!);
  assert.deepEqual(detail.requests, ['/api/auctions/auction-1']);
  assert.match(detail.dom.window.document.body.textContent!, /Example terms/);
  assert.match(detail.dom.window.document.body.textContent!, /Buyer premium: 10\.0000%/);
  assert.match(detail.dom.window.document.body.textContent!, /Lot details are not available on this page yet\./);
  const back = [...detail.dom.window.document.querySelectorAll('article a')].find((link) => link.textContent === 'Back to auctions');
  detail.dom.window.close();
  assert.ok(!back, 'the detail page has no back-to-auctions link');

  const unavailable = await open('/auctions?auction=auction-1', false);
  assert.match(unavailable.dom.window.document.querySelector('[role="alert"]')?.textContent ?? '', /Unable to load auctions/);
  unavailable.dom.window.close();
});
