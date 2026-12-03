import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../routing.js', import.meta.url), 'utf8');
const handler = runInNewContext(`${source}\nhandler`);

test('navigation paths load the app without rewriting assets or unknown paths', () => {
  for (const uri of ['/', '/login', '/signup', '/account', '/account/details', '/my-auctions', '/invoices', '/invoices/INV-1', '/registration-examples', '/auctions/a', '/auctions/a/register', '/auctions/a/lots', '/auctions/a/lots/lot-1']) {
    const request = { uri, querystring: { page: { value: '2' } } };
    assert.equal(handler({ request }).uri, '/index.html', uri);
    assert.equal(request.querystring.page.value, '2');
  }
  for (const uri of ['/assets/missing.js', '/missing.css', '/unknown', '/auctions/a/lots/x/extra', '/auctions//lots']) {
    assert.equal(handler({ request: { uri } }).uri, uri, uri);
  }
});
