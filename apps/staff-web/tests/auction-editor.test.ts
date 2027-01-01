import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { MessageChannel } from 'node:worker_threads';

test('staff recover a stale edit and delete a draft without an unavailable error', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/staff/auctions',
    pretendToBeVisual: true,
  });
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const channels: MessageChannel[] = [];
  const NativeRequest = globalThis.Request;
  const NativeAbortController = globalThis.AbortController;
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Text: dom.window.Text,
    MutationObserver: dom.window.MutationObserver,
    AbortController: dom.window.AbortController,
    AbortSignal: dom.window.AbortSignal,
    Request: class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        if (!init?.signal) { super(input, init); return; }
        const controller = new NativeAbortController();
        if (init.signal.aborted) controller.abort(init.signal.reason);
        else init.signal.addEventListener('abort', () => controller.abort(init.signal?.reason), { once: true });
        super(input, { ...init, signal: controller.signal });
      }
    },
    FileReader: dom.window.FileReader,
    getComputedStyle: dom.window.getComputedStyle,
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
    description: 'auctionpro-rich-v1:' + JSON.stringify({ ops: [{ insert: 'Original description', attributes: { bold: true } }, { insert: '\n' }] }),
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
  let deleted = false;
  let created: Record<string, unknown> | undefined;
  let savedDetails: Record<string, unknown> | undefined;
  let uploaded: { version: number; image: string } | undefined;
  let saveConflict = true;
  let imageFailure = false;
  let defaultWindow = '120';
  let defaultClosingType = 'soft';
  let defaultsUnavailable = false;
  const request = async (path: string, init?: RequestInit) => {
    if (path === '/staff/settings') return defaultsUnavailable ? new Response(null, { status: 503 }) : Response.json({ businessName: 'Synthetic auctioneer', timezone: 'America/Toronto', currency: 'CAD', defaultBuyerPremiumPercent: '12.5', defaultTerms: 'Synthetic terms', defaultDepositRequired: 'yes', defaultDepositAmountCents: '5000', defaultBidIncrementCents: '200', defaultCollectionLocation: 'Synthetic hall', defaultClosingType, defaultSoftCloseWindowSeconds: defaultWindow, defaultSoftCloseDurationSeconds: '180', defaultSoftCloseCap: '3' });
    if (path === '/staff/sellers') return Response.json([{ id: '22222222-2222-4222-8222-222222222222', name: 'Synthetic seller' }]);
    if (path.endsWith('/featured-image')) {
      if (init?.method === 'PUT') {
        uploaded = JSON.parse(String(init.body));
        if (imageFailure) return new Response(null, { status: 503 });
        return Response.json({ version: 3 });
      }
      return new Response(null, { status: 404 });
    }
    if (init?.method === 'PUT') { savedDetails = JSON.parse(String(init.body)); return saveConflict ? new Response(null, { status: 409 }) : Response.json({ version: 3 }); }
    if (init?.method === 'DELETE') { deleted = true; return Response.json({ deleted: true }); }
    if (init?.method === 'POST') { created = JSON.parse(String(init.body)); return Response.json({ id: auction.id, version: 1 }); }
    lists++;
    return Response.json(deleted ? [] : [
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
        import { Settings } from './apps/staff-web/src/settings.tsx';
        const root = createRoot(document.getElementById('root'));
        let router;
        export { act };
        export async function render(request) {
          router = createMemoryRouter([{ path: '*', element: <Auctions request={request} businessName="" onSettings={() => {}} /> }], { initialEntries: ['/staff/auctions'] });
          await act(async () => { root.render(<RouterProvider router={router} />); });
        }
        export async function renderSettings(request) {
          router.dispose();
          router = createMemoryRouter([{ path: '*', element: <Settings request={request} businessName="" onBusinessName={() => {}} onBack={() => {}} onSellers={() => {}} /> }], { initialEntries: ['/staff/settings'] });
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
    assert.match(document.body.textContent!, /Enter a valid auction time zone to select a date and time/);
    assert.doesNotMatch(document.body.textContent!, /Synthetic terms/);
    const breadcrumbs = document.querySelector('nav[aria-label="Breadcrumbs"]');
    assert.ok(breadcrumbs, 'auction editor has breadcrumbs');
    assert.match(breadcrumbs.textContent!, /Original/);
    assert.equal([...document.querySelectorAll('h1')].some((heading) => heading.textContent?.trim() === 'Auctions'), false);
    const auctionListBreadcrumb = breadcrumbs.querySelector('a[href="/staff/auctions"]') as HTMLAnchorElement;
    assert.ok(auctionListBreadcrumb);
    const featuredImage = document.querySelector('input[aria-label="Choose featured image"]') as HTMLInputElement;
    assert.ok(featuredImage);
    assert.equal(featuredImage.hidden, true);
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Choose file'));
    let filePickerOpened = false;
    featuredImage.click = () => { filePickerOpened = true; };
    await click('Choose file');
    assert.equal(filePickerOpened, true);
    assert.equal(featuredImage.disabled, false);
    const description = document.querySelector('.ql-editor strong');
    assert.equal(description?.textContent, 'Original description');
    await app!.act(async () => { description!.textContent = 'Edited description'; await new Promise(resolve => setTimeout(resolve, 0)); });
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
    assert.match(String(savedDetails?.description), /Edited description/);
    assert.match(document.body.textContent!, /Reload the list and select an auction again/);
    assert.equal(title.value, 'Unsaved edit');
    assert.equal(featuredImage.disabled, true);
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
    await app!.act(async () => auctionListBreadcrumb.click());
    assert.equal(title.value, 'Unsaved edit');
    discard = true;
    await app!.act(async () => auctionListBreadcrumb.click());
    await click('Fresh version');
    assert.equal((document.querySelector('input') as HTMLInputElement).value, 'Fresh version');
    assert.doesNotMatch(document.body.textContent!, /Reload the list and select an auction again/);
    assert.equal([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Create seller'), false);
    assert.match(document.body.textContent!, /Synthetic seller/);
    const imageInput = document.querySelector('input[aria-label="Choose featured image"]') as HTMLInputElement;
    const image = new dom.window.File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'synthetic.png', { type: 'image/png' });
    Object.defineProperty(imageInput, 'files', { configurable: true, value: [image] });
    await app!.act(async () => {
      imageInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    assert.equal(uploaded, undefined);
    assert.ok(document.querySelector('img[alt="Selected auction featured image"]'));
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Replace image'));
    assert.equal([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Choose file'), false);
    await click('Remove image');
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Choose file'));
    assert.equal(document.querySelector('img[alt="Selected auction featured image"]'), null);
    await app!.act(async () => {
      imageInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    saveConflict = false;
    await click('Save draft');
    assert.equal(uploaded?.version, 3);
    assert.match(uploaded?.image ?? '', /^data:image\/png;base64,/);
    assert.match(document.body.textContent!, /Draft saved/);
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Replace image'));
    assert.equal([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Choose file'), false);
    await click('Delete draft');
    assert.equal(deleted, true);
    assert.match(document.body.textContent!, /Draft deleted\./);
    assert.doesNotMatch(document.body.textContent!, /This auction is unavailable\./);
    await click('Create auction');
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'No deposit'));
    const currency = document.querySelector('select[aria-label="Currency"]') as HTMLSelectElement;
    assert.equal(currency.value, 'CAD');
    await app!.act(async () => { currency.value = 'USD'; currency.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    assert.doesNotMatch(document.body.textContent!, /Current default at first save/);
    assert.match(document.querySelector('nav[aria-label="Breadcrumbs"]')?.textContent ?? '', /Create auction/);
    assert.equal((document.querySelector('input') as HTMLInputElement).value, '');
    assert.match(document.body.textContent!, /Time zone: America\/Toronto/);
    assert.equal((document.querySelector('input[type="datetime-local"]') as HTMLInputElement).disabled, false);
    assert.doesNotMatch(document.body.textContent!, /Deposit required/);
    assert.ok([...document.querySelectorAll('input')].some((input) => input.value === '12.5'));
    assert.ok(![...document.querySelectorAll('input')].some((input) => input.value === '5000'));
    for (const [label, value] of [['Trigger window (seconds)', '120'], ['Extension duration (seconds)', '180'], ['Extension limit', '3']]) {
      const field = [...document.querySelectorAll('input')].find((input) =>
        [...(input.labels ?? [])].some((item) => item.textContent?.includes(label)),
      );
      assert.equal(field?.value, value, `${label} uses the configured default`);
    }
    assert.match(document.body.textContent!, /final 120 seconds.*180 seconds after the bid.*3 extensions/);
    assert.match(document.body.textContent!, /Closing type/);
    const trigger = [...document.querySelectorAll('input')].find((input) =>
      [...(input.labels ?? [])].some((item) => item.textContent?.includes('Trigger window (seconds)')),
    )!;
    await app!.act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(trigger, '90');
      trigger.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    defaultWindow = '150';
    discard = false;
    await click('Reset closing rules to defaults');
    assert.equal(trigger.value, '90');
    discard = true;
    await click('Reset closing rules to defaults');
    assert.equal(trigger.value, '150');
    defaultsUnavailable = true;
    await click('Reset closing rules to defaults');
    assert.equal(trigger.value, '150');
    assert.match(document.body.textContent!, /Could not load the current closing defaults/);
    defaultsUnavailable = false;
    defaultWindow = '120';
    await click('Reset closing rules to defaults');
    assert.equal(trigger.value, '120');
    defaultClosingType = 'hard';
    await click('Reset closing rules to defaults');
    assert.match(document.body.textContent!, /Bids do not extend closing/);
    assert.doesNotMatch(document.body.textContent!, /Trigger window \(seconds\)/);
    defaultClosingType = 'soft';
    await click('Reset closing rules to defaults');
    assert.match(document.body.textContent!, /Trigger window \(seconds\)/);
    assert.ok([...document.querySelectorAll('textarea')].some((input) => input.value === 'Synthetic terms'));
    assert.ok([...document.querySelectorAll('textarea, input')].some((input) => (input as HTMLInputElement).value === 'Synthetic hall'));
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Save draft'));
    const newImageInput = document.querySelector('input[aria-label="Choose featured image"]') as HTMLInputElement;
    assert.equal(newImageInput.disabled, false);
    Object.defineProperty(newImageInput, 'files', { configurable: true, value: [image] });
    await app!.act(async () => {
      newImageInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Replace image'));
    assert.equal([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Choose file'), false);
    const increment = [...document.querySelectorAll('input')].find((input) =>
      [...(input.labels ?? [])].some((item) => item.textContent?.includes('Default bid increment (cents)')),
    )!;
    assert.equal(increment.value, '');
    for (const [label, value] of [['Default opening bid (cents)', '1000'], ['Default bid increment (cents)', '100']]) {
      const field = [...document.querySelectorAll('input')].find((input) =>
        [...(input.labels ?? [])].some((item) => item.textContent?.includes(label)),
      );
      assert.ok(field, `missing ${label}`);
      await app!.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    }
    await app!.act(async () => { currency.value = 'CAD'; currency.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    assert.equal(increment.value, '');
    await app!.act(async () => { currency.value = 'USD'; currency.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    for (const [label, value] of [['Default opening bid (cents)', '1000'], ['Default bid increment (cents)', '100']]) {
      const field = [...document.querySelectorAll('input')].find((input) => [...(input.labels ?? [])].some((item) => item.textContent?.includes(label)))!;
      await app!.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    }
    const duration = [...document.querySelectorAll('input')].find((input) =>
      [...(input.labels ?? [])].some((item) => item.textContent?.includes('Extension duration (seconds)')),
    )!;
    await app!.act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(duration, '60');
      duration.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await click('Save draft');
    assert.match(document.body.textContent!, /Extension duration must be at least the trigger window/);
    await app!.act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(duration, '180');
      duration.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    imageFailure = true;
    await click('Save draft');
    assert.equal(created?.sellerId, null);
    assert.equal(created?.currency, 'USD');
    assert.equal(created?.timeZone, 'America/Toronto');
    assert.equal(created?.buyerPremiumPercent, '12.5');
    assert.equal(created?.terms, 'Synthetic terms');
    assert.equal(created?.depositRequired, false);
    assert.equal(created?.depositAmountCents, null);
    assert.equal(created?.defaultBidIncrementCents, '100');
    assert.equal(created?.collectionLocation, 'Synthetic hall');
    assert.equal(created?.defaultOpeningBidCents, '1000');
    assert.equal(created?.softCloseWindowSeconds, '120');
    assert.equal(created?.softCloseDurationSeconds, '180');
    assert.equal(created?.softCloseCap, '3');
    assert.equal(created?.closingType, 'soft');
    assert.equal(created?.closingScope, 'auction');
    assert.match(document.body.textContent!, /Auction saved, but the featured image save could not be confirmed/);
    assert.ok(document.querySelector('img[alt="Selected auction featured image"]'));
    imageFailure = false;
    await click('Save draft');
    assert.match(document.body.textContent!, /Draft saved\./);
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Replace image'));
    assert.equal([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Choose file'), false);
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Manage lots'));
    await (app as typeof app & { renderSettings: (request: typeof request) => Promise<void> }).renderSettings(request);
    assert.doesNotMatch(document.querySelector('[role="tabpanel"]')?.textContent ?? '', /Regional defaults/);
    const auctionsTab = [...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.trim() === 'Auctions') as HTMLElement;
    assert.ok(auctionsTab);
    await app!.act(async () => { auctionsTab.click(); await new Promise((resolve) => setTimeout(resolve, 400)); });
    assert.match(document.body.textContent!, /Regional defaults/);
    assert.match(document.body.textContent!, /Time zone/);
    assert.match(document.body.textContent!, /Currency/);
    assert.doesNotMatch(document.body.textContent!, /Deposit requirement|Deposit amount \(cents\)|Bid increment \(cents\)/);
    assert.match(document.body.textContent!, /Trigger window \(seconds\)/);
    defaultClosingType = 'hard';
    await (app as typeof app & { renderSettings: (request: typeof request) => Promise<void> }).renderSettings(request);
    await app!.act(async () => { ([...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.trim() === 'Auctions') as HTMLElement).click(); await new Promise((resolve) => setTimeout(resolve, 400)); });
    assert.doesNotMatch(document.body.textContent!, /Trigger window \(seconds\)|Extension duration \(seconds\)|Extension cap \(optional\)/);
    defaultClosingType = 'soft';
    await (app as typeof app & { renderSettings: (request: typeof request) => Promise<void> }).renderSettings(request);
    await app!.act(async () => { ([...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.trim() === 'Auctions') as HTMLElement).click(); await new Promise((resolve) => setTimeout(resolve, 400)); });
    for (const [label, value] of [['Trigger window (seconds)', '120'], ['Extension duration (seconds)', '180'], ['Extension cap (optional)', '3']]) {
      const field = [...document.querySelectorAll('input')].find((input) => [...(input.labels ?? [])].some((item) => item.textContent?.includes(label)));
      assert.equal(field?.value, value, `${label} retains its default`);
    }
    defaultClosingType = 'hard';
    await app!.render(request);
    await click('Create auction');
    assert.match(document.body.textContent!, /Bids do not extend closing/);
    for (const [label, value] of [['Default opening bid (cents)', '1000'], ['Default bid increment (cents)', '100']]) {
      const field = [...document.querySelectorAll('input')].find((input) => [...(input.labels ?? [])].some((item) => item.textContent?.includes(label)))!;
      await app!.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    }
    await click('Save draft');
    assert.equal(created?.closingType, 'hard');
    assert.equal(created?.closingScope, null);
    assert.equal(created?.softCloseWindowSeconds, null);
    assert.equal(created?.softCloseDurationSeconds, null);
    assert.equal(created?.softCloseCap, null);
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
