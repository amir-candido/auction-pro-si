import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { MessageChannel } from 'node:worker_threads';

test('a stale save preserves edits until a fresh auction is selected', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/staff/auctions',
    pretendToBeVisual: true,
  });
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const channels: MessageChannel[] = [];
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    MutationObserver: dom.window.MutationObserver,
    getComputedStyle: dom.window.getComputedStyle,
    AbortController: dom.window.AbortController,
    AbortSignal: dom.window.AbortSignal,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    MessageChannel: class extends MessageChannel {
      constructor() {
        super();
        this.port1.unref();
        this.port2.unref();
        channels.push(this);
      }
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  dom.window.matchMedia = () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
    media: '',
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  let discard = false;
  dom.window.confirm = () => discard;
  const auction = {
    id: '11111111-1111-1111-1111-111111111111',
    version: 1,
    status: 'draft',
    sellerId: '22222222-2222-4222-8222-222222222222',
    currency: 'CAD',
    title: 'Original',
    description: null,
    closesAt: null,
    collectionLocation: null,
    collectionInstructions: null,
    startsAt: null,
    timeZone: null,
    terms: null,
    buyerPremiumPercent: null,
    depositRequired: null,
    depositAmountCents: null,
  };
  let lists = 0;
  const request = async (path: string, init?: RequestInit) => {
    if (path === '/staff/sellers') return Response.json([{ id: '22222222-2222-4222-8222-222222222222', name: 'Synthetic seller' }]);
    if (init?.method === 'PUT') return new Response(null, { status: 409 });
    lists++;
    return Response.json([
      { ...auction, ...(lists > 1 ? { title: 'Fresh version', version: 2 } : {}) },
    ]);
  };
  let app:
    | {
        render: (request: typeof request) => Promise<void>;
        cleanup: () => Promise<void>;
        act: (fn: () => void | Promise<void>) => Promise<void>;
      }
    | undefined;
  try {
    const result = await build({
      stdin: {
        contents: `import React, { act } from 'react';
        import { createRoot } from 'react-dom/client';
        import { createMemoryRouter, RouterProvider } from 'react-router-dom';
        import { Auctions } from './apps/staff-web/src/auctions/auctions.tsx';
        const root = createRoot(document.getElementById('root'));
        let router;
        export { act };
        export async function render(request) {
          router = createMemoryRouter([{ path: '/staff/auctions', element: <Auctions request={request} businessName="" onSettings={() => {}} /> }], { initialEntries: ['/staff/auctions'] });
          await act(async () => { root.render(<RouterProvider router={router} />); });
        }
        export async function cleanup() { await act(async () => root.unmount()); router.dispose(); }`,
        resolveDir: process.cwd(),
        loader: 'tsx',
      },
      bundle: true,
      jsx: 'automatic',
      platform: 'node',
      format: 'esm',
      loader: { '.css': 'empty' },
      banner: {
        js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/package.json');",
      },
      write: false,
    });
    app = await import(
      `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`
    );
    await app!.render(request);
    const click = async (text: string) => {
      const element = [...document.querySelectorAll('button, a')].find(
        (node) => node.textContent?.trim() === text,
      ) as HTMLElement | undefined;
      assert.ok(element, `missing ${text}`);
      await app!.act(async () => {
        element.click();
      });
    };
    await click('Original');
    const title = document.querySelector('input') as HTMLInputElement;
    assert.ok(title);
    await app!.act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(
        title,
        'Unsaved edit',
      );
      title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await click('Save draft');
    assert.match(document.body.textContent!, /Reload the list and select an auction again/);
    assert.equal(title.value, 'Unsaved edit');
    assert.equal(
      (
        [...document.querySelectorAll('button')].find(
          (button) => button.textContent?.trim() === 'Save draft',
        ) as HTMLButtonElement
      ).disabled,
      true,
    );
    await click('Refresh auctions');
    assert.equal(title.value, 'Unsaved edit');
    await click('Auctions');
    assert.equal(title.value, 'Unsaved edit');
    discard = true;
    await click('Auctions');
    await click('Fresh version');
    assert.equal((document.querySelector('input') as HTMLInputElement).value, 'Fresh version');
    assert.doesNotMatch(document.body.textContent!, /Reload the list and select an auction again/);
    assert.equal([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Create seller'), false);
    assert.match(document.body.textContent!, /Synthetic seller/);
  } finally {
    if (app) await app.cleanup();
    for (const channel of channels) {
      channel.port1.close();
      channel.port2.close();
    }
    dom.window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
