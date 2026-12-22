import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { MessageChannel } from 'node:worker_threads';

test('staff browse, search and edit lots in a paginated table', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const channels: MessageChannel[] = [];
  const NativeRequest = globalThis.Request;
  const NativeAbortController = globalThis.AbortController;
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
    MutationObserver: dom.window.MutationObserver, getComputedStyle: dom.window.getComputedStyle,
    AbortController: dom.window.AbortController, AbortSignal: dom.window.AbortSignal,
    Request: class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        if (!init?.signal) { super(input, init); return; }
        const controller = new NativeAbortController();
        if (init.signal.aborted) controller.abort(init.signal.reason);
        else init.signal.addEventListener('abort', () => controller.abort(init.signal?.reason), { once: true });
        super(input, { ...init, signal: controller.signal });
      }
    },
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    MessageChannel: class extends MessageChannel { constructor() { super(); this.port1.unref(); this.port2.unref(); channels.push(this); } },
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false, media: '' });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const lots = Array.from({ length: 27 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, number: i + 1, version: 1, title: `Synthetic lot ${i + 1}`, description: null, openingBidCents: '12345', incrementCents: '250' }));
  let app: { render: (request: () => Promise<Response>) => Promise<void>; cleanup: () => Promise<void>; act: (fn: () => void | Promise<void>) => Promise<void> } | undefined;
  try {
    const result = await build({ stdin: { contents: `import React, { act } from 'react';
      import { createRoot } from 'react-dom/client';
      import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router-dom';
      import { Lots } from './apps/staff-web/src/lots/lots.tsx';
      const root = createRoot(document.getElementById('root')); let router;
      function Screen({request}) { const navigate = useNavigate(); return <Lots auctionId="auction" auctionTitle="Synthetic auction" currency="CAD" defaultOpeningBidCents="100" defaultBidIncrementCents="10" request={request} onBack={() => {}} onAuctions={() => {}} onDirtyChange={() => {}} onBusyChange={() => {}} onRoute={navigate} />; }
      export { act }; export async function render(request) { router = createMemoryRouter([{path:'*', element:<Screen request={request} />}], {initialEntries:['/staff/auctions/auction/lots']}); await act(async () => root.render(<RouterProvider router={router}/>)); }
      export async function cleanup() { await act(async () => root.unmount()); router.dispose(); }`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, jsx: 'automatic', platform: 'node', format: 'esm', loader: { '.css': 'empty' }, banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/package.json');" }, write: false });
    app = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
    await app!.render(async () => Response.json(lots));
    assert.ok(document.querySelector('table'), 'lots appear in a table');
    assert.match(document.body.textContent!, /1–25 of 27/);
    assert.match(document.body.textContent!, /123\.45/);
    assert.doesNotMatch(document.body.textContent!, /Synthetic lot 26/);
    const next = document.querySelector('button[aria-label="Next page"]') as HTMLButtonElement;
    assert.ok(next);
    await app!.act(async () => next.click());
    assert.match(document.body.textContent!, /26–27 of 27/);
    assert.match(document.body.textContent!, /Synthetic lot 26/);
    const filter = document.querySelector('input[placeholder="Find lots"]') as HTMLInputElement;
    assert.ok(filter);
    await app!.act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(filter, '27'); filter.dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
    assert.match(document.body.textContent!, /1–1 of 1/);
    assert.match(document.body.textContent!, /Synthetic lot 27/);
    const edit = [...document.querySelectorAll('button')].find((node) => node.textContent?.trim() === 'Edit Synthetic lot 27');
    assert.ok(edit);
    await app!.act(async () => edit.click());
    assert.equal((document.querySelector('input[placeholder="Lot title"]') as HTMLInputElement).value, 'Synthetic lot 27');
  } finally {
    if (app) await app.cleanup();
    for (const channel of channels) { channel.port1.close(); channel.port2.close(); }
    dom.window.close();
    for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); }
  }
});
