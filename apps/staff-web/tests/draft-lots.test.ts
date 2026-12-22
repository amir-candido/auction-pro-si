import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { MessageChannel } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createFixture } from '../../api/tests/support.ts';
import { createApp } from '../../api/src/app.ts';
import { localImageStorage } from '../../api/src/image-storage.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('staff manage lots on a saved draft through the real API and database', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const imageDirectory = await mkdtemp(join(tmpdir(), 'staff-lot-photos-'));
  const admin = await fixture.adminConnection();
  const staffPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
  });
  const publicPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
  });
  const actor = randomUUID();
  await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
  await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
    'cognito',
    fixture.config.issuer,
    'lot-staff',
    actor,
  ]);
  await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
  const server = createApp({
    ...fixture.config,
    auctions: { ...fixture.config, staffPool, publicPool, imageStorage: localImageStorage(imageDirectory) },
  }).listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const headers = {
    authorization: `Bearer ${await fixture.token('lot-staff')}`,
    'content-type': 'application/json',
  };
  const saved = await fetch(`${base}/staff/auctions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      version: 0,
      sellerId: null,
      title: 'Synthetic auction',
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
      defaultOpeningBidCents: '1000',
      defaultBidIncrementCents: '100',
    }),
  });
  assert.equal(saved.status, 201);
  const { id } = (await saved.json()) as { id: string };
  assert.equal(
    (
      await fetch(`${base}/staff/auctions/${id}/lots`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: 'Synthetic lot',
          description: null,
          openingBidCents: '1000',
          incrementCents: '100',
        }),
      })
    ).status,
    201,
  );
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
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
    File: dom.window.File,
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
  let stale = false;
  let unknownCreate = false;
  let photoUploads = 0;
  let rejectPhotoAt = 0;
  const request = async (path: string, init?: RequestInit) => {
    if (path.endsWith('/photos') && init?.method === 'POST' && ++photoUploads === rejectPhotoAt)
      return new Response(null, { status: 400 });
    if (stale && init?.method === 'PUT') return new Response(null, { status: 409 });
    if (unknownCreate && path.endsWith('/lots') && init?.method === 'POST')
      throw new Error('Connection lost');
    return fetch(`${base}${path}`, { ...init, headers });
  };
  let app:
    | {
        render: (request: typeof request) => Promise<void>;
        cleanup: () => Promise<void>;
        act: (fn: () => void | Promise<void>) => Promise<void>;
        path: () => string;
        history: (delta: number) => Promise<void>;
      }
    | undefined;
  try {
    const result = await build({
      stdin: {
        contents: `import React, { act } from 'react';
      import { createRoot } from 'react-dom/client';
      import { createMemoryRouter, RouterProvider } from 'react-router-dom';
      import { Auctions } from './apps/staff-web/src/auctions/auctions.tsx';
      const root = createRoot(document.getElementById('root')); let router;
      export { act };
      export async function render(request) { router = createMemoryRouter([{ path: '*', element: <Auctions request={request} businessName="" onSettings={() => {}} /> }], { initialEntries: ['/staff/auctions'] }); await act(async () => root.render(<RouterProvider router={router} />)); }
      export function path() { return router.state.location.pathname; }
      export async function history(delta) { await act(async () => { await router.navigate(delta); }); }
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
    const waitFor = async (predicate: () => boolean) => {
      for (let attempt = 0; attempt < 100 && !predicate(); attempt++)
        await app!.act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
        });
      assert.ok(predicate(), `timed out waiting for staff UI: ${document.body.textContent}`);
    };
    await waitFor(() => document.body.textContent?.includes('Synthetic auction') === true);
    const auctionLink = [...document.querySelectorAll('button, a')].find(
      (node) => node.textContent?.trim() === 'Synthetic auction',
    ) as HTMLElement;
    assert.ok(auctionLink);
    await app!.act(async () => auctionLink.click());
    assert.equal(app!.path(), `/staff/auctions/${id}/edit`);
    const manage = [...document.querySelectorAll('button, a')].find(
      (node) => node.textContent?.trim() === 'Manage lots',
    ) as HTMLElement;
    assert.ok(manage, 'saved drafts offer Manage lots');
    await app!.act(async () => manage.click());
    assert.equal(app!.path(), `/staff/auctions/${id}/lots`);
    await waitFor(() => document.body.textContent?.includes('Synthetic lot') === true);
    assert.match(document.body.textContent!, /Synthetic lot/);
    await app!.history(-1);
    assert.equal(app!.path(), `/staff/auctions/${id}/edit`);
    assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Manage lots'));
    await app!.history(1);
    assert.equal(app!.path(), `/staff/auctions/${id}/lots`);
    await waitFor(() => document.body.textContent?.includes('Synthetic lot') === true);
    const breadcrumbs = document.querySelector('nav[aria-label="Breadcrumbs"]');
    const lotsHeading = [...document.querySelectorAll('h2')].find((heading) => heading.textContent?.trim() === 'Lots');
    assert.ok(breadcrumbs && lotsHeading);
    assert.ok(breadcrumbs.compareDocumentPosition(lotsHeading) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'breadcrumbs appear above the lot card');
    assert.equal([...document.querySelectorAll('h1')].some((heading) => heading.textContent?.trim() === 'Auctions'), false, 'breadcrumbs replace the Auctions title');
    const click = async (text: string) => {
      const button = [...document.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === text,
      );
      assert.ok(button, `missing ${text}`);
      await app!.act(async () => button.click());
    };
    let prompts = 0;
    dom.window.confirm = () => { prompts++; return false; };
    const auctionBreadcrumb = async () => {
      const link = document.querySelector(`nav[aria-label="Breadcrumbs"] a[href="/staff/auctions/${id}/edit"]`) as HTMLAnchorElement;
      assert.ok(link, 'auction breadcrumb is available');
      await app!.act(async () => link.click());
    };
    await click('Edit Synthetic lot');
    await auctionBreadcrumb();
    assert.equal(prompts, 0, 'an unchanged lot does not prompt on return to the auction');
    assert.equal(app!.path(), `/staff/auctions/${id}/edit`);
    await click('Manage lots');
    await waitFor(() => document.body.textContent?.includes('Edit Synthetic lot') === true);
    await click('Edit Synthetic lot');
    const editTitle = document.querySelector('input[placeholder="Lot title"]') as HTMLInputElement;
    const changeTitle = async (value: string) => app!.act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(editTitle, value);
      editTitle.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await changeTitle('Changed lot');
    await app!.history(-1);
    assert.equal(prompts, 1, 'browser history prompts before discarding an edited lot');
    assert.ok(document.querySelector('input[placeholder="Lot title"]'));
    await auctionBreadcrumb();
    assert.equal(prompts, 2, 'an edited lot still prompts before discarding');
    assert.ok(document.querySelector('input[placeholder="Lot title"]'));
    await changeTitle('Synthetic lot');
    await auctionBreadcrumb();
    assert.equal(prompts, 2, 'restoring the saved value clears the unsaved warning');
    await click('Manage lots');
    await waitFor(() => document.body.textContent?.includes('Edit Synthetic lot') === true);
    await click('Edit Synthetic lot');
    const lotsBreadcrumb = document.querySelector(`nav[aria-label="Breadcrumbs"] a[href="/staff/auctions/${id}/lots"]`) as HTMLAnchorElement;
    assert.ok(lotsBreadcrumb);
    await app!.act(async () => lotsBreadcrumb.click());
    assert.equal(app!.path(), `/staff/auctions/${id}/lots`);
    assert.ok(document.body.textContent?.includes('Edit Synthetic lot'));
    const auctionsBreadcrumb = document.querySelector('nav[aria-label="Breadcrumbs"] a[href="/staff/auctions"]') as HTMLAnchorElement;
    assert.ok(auctionsBreadcrumb);
    await app!.act(async () => auctionsBreadcrumb.click());
    assert.equal(app!.path(), '/staff/auctions');
    const reopenedAuction = [...document.querySelectorAll('a')].find((node) => node.textContent?.trim() === 'Synthetic auction');
    assert.ok(reopenedAuction);
    await app!.act(async () => reopenedAuction.click());
    await click('Manage lots');
    await waitFor(() => document.body.textContent?.includes('Edit Synthetic lot') === true);
    assert.equal(document.querySelector('input[type="file"]'), null);
    assert.doesNotMatch(document.body.textContent!, /Photos for Synthetic lot/);
    await click('Add lot');
    assert.equal((document.querySelector('input[placeholder="Opening bid in cents"]') as HTMLInputElement).value, '1000');
    assert.equal((document.querySelector('input[placeholder="Increment in cents"]') as HTMLInputElement).value, '100');
    assert.equal((document.querySelector('input[placeholder="Opening bid in cents"]') as HTMLInputElement).disabled, false);
    assert.equal((document.querySelector('input[placeholder="Increment in cents"]') as HTMLInputElement).disabled, false);
    for (const [placeholder, value] of [
      ['Lot title', 'Second lot'],
      ['Opening bid in cents', '1500'],
      ['Increment in cents', '150'],
    ]) {
      const input = document.querySelector(
        `input[placeholder="${placeholder}"]`,
      ) as HTMLInputElement;
      assert.ok(input, `missing ${placeholder}`);
      await app!.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    }
    await click('Save lot');
    await waitFor(() => document.body.textContent?.includes('Edit Second lot') === true);
    assert.match(document.body.textContent!, /Second lot/);
    const createdLots = await (await fetch(`${base}/staff/auctions/${id}/lots`, { headers })).json() as Array<{ title: string; openingBidCents: string; incrementCents: string }>;
    assert.deepEqual(createdLots.filter((lot) => lot.title === 'Second lot').map(({ openingBidCents, incrementCents }) => ({ openingBidCents, incrementCents })), [{ openingBidCents: '1500', incrementCents: '150' }]);
    await click('Edit Synthetic lot');
    assert.match(app!.path(), new RegExp(`^/staff/auctions/${id}/lots/[0-9a-f-]+/edit$`));
    assert.doesNotMatch(document.body.textContent!, /Edit Second lot|Photos for Second lot/);
    const photoInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    assert.ok(photoInput);
    assert.equal(photoInput.multiple, true);
    const photo = new dom.window.File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'first.png', { type: 'image/png' });
    const secondPhoto = new dom.window.File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'second.png', { type: 'image/png' });
    Object.defineProperty(photoInput, 'files', { configurable: true, value: [photo, secondPhoto] });
    await app!.act(async () => { photoInput.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    await waitFor(() => document.body.textContent?.includes('Photo 2') === true);
    assert.match(document.body.textContent!, /Photo 1 \(main\)/);
    rejectPhotoAt = photoUploads + 2;
    Object.defineProperty(photoInput, 'files', { configurable: true, value: [photo, secondPhoto] });
    await app!.act(async () => { photoInput.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    await waitFor(() => document.body.textContent?.includes('1 of 2 photos uploaded') === true);
    await waitFor(() => document.body.textContent?.includes('Photo 3') === true);
    await waitFor(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Save lot' && !button.disabled));
    await click('Remove photo');
    await waitFor(() => document.body.textContent?.includes('Photo 3') === false);
    await waitFor(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Save lot' && !button.disabled));
    await click('Save lot');
    await waitFor(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Edit Second lot' && !button.disabled));
    await click('Edit Second lot');
    const titleInput = document.querySelector('input[placeholder="Lot title"]') as HTMLInputElement;
    await app!.act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(
        titleInput,
        'Updated lot',
      );
      titleInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    for (const [placeholder, value] of [['Opening bid in cents', '2500'], ['Increment in cents', '250']]) {
      const input = document.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement;
      await app!.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    }
    await click('Save lot');
    await waitFor(() => document.body.textContent?.includes('Edit Updated lot') === true);
    assert.match(document.body.textContent!, /Updated lot/);
    const savedLots = await (await fetch(`${base}/staff/auctions/${id}/lots`, { headers })).json() as Array<{ title: string; openingBidCents: string; incrementCents: string }>;
    assert.deepEqual(savedLots.filter((lot) => lot.title === 'Updated lot').map(({ openingBidCents, incrementCents }) => ({ openingBidCents, incrementCents })), [{ openingBidCents: '2500', incrementCents: '250' }]);
    stale = true;
    await click('Edit Updated lot');
    await click('Save lot');
    assert.match(document.body.textContent!, /changed or is unavailable/);
    assert.equal(
      (document.querySelector('input[placeholder="Lot title"]') as HTMLInputElement).value,
      'Updated lot',
    );
    assert.equal(
      (
        [...document.querySelectorAll('button')].find(
          (node) => node.textContent?.trim() === 'Save lot',
        ) as HTMLButtonElement
      ).disabled,
      true,
    );
    await click('Cancel');
    await waitFor(() => {
      const add = [...document.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === 'Add lot',
      );
      return !!add && !add.disabled;
    });
    await click('Add lot');
    const newTitle = document.querySelector('input[placeholder="Lot title"]') as HTMLInputElement;
    await app!.act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(newTitle, 'Uncertain lot');
      newTitle.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    dom.window.confirm = () => false;
    await auctionBreadcrumb();
    assert.ok(
      document.querySelector('input[placeholder="Lot title"]'),
      'lot editor remains open when discard is declined',
    );
    for (const [placeholder, value] of [
      ['Lot title', 'Uncertain lot'],
    ]) {
      const input = document.querySelector(
        `input[placeholder="${placeholder}"]`,
      ) as HTMLInputElement;
      await app!.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    }
    unknownCreate = true;
    await click('Save lot');
    assert.match(document.body.textContent!, /could not confirm.*saved/i);
    assert.equal(
      (
        [...document.querySelectorAll('button')].find(
          (node) => node.textContent?.trim() === 'Save lot',
        ) as HTMLButtonElement
      ).disabled,
      true,
    );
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
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await staffPool.end();
    await publicPool.end();
    await admin.end();
    await fixture.close();
    await rm(imageDirectory, { recursive: true, force: true });
  }
});
