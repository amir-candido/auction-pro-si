import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Load the same plain JavaScript source that CDK embeds in the CloudFront function.
// A VM lets the test call its handler without requiring a deployed distribution.
const source = readFileSync(new URL('../routing.js', import.meta.url), 'utf8');
const handler = runInNewContext(`${source}\nhandler`);

test('navigation paths load the app without rewriting assets or unknown paths', () => {
  // Every current route shape must return the app shell on a direct browser visit.
  for (const uri of ['/', '/login', '/signup', '/account', '/account/details', '/my-auctions', '/invoices', '/invoices/INV-1', '/registration-examples', '/auctions/a', '/auctions/a/register', '/auctions/a/lots', '/auctions/a/lots/lot-1']) {
    const request = { uri, querystring: { page: { value: '2' } } };
    assert.equal(handler({ request }).uri, '/index.html', uri);
    assert.equal(request.querystring.page.value, '2');
  }
  // Leave file requests and unmatched routes unchanged, so they are not disguised
  // as successful HTML responses. The deployed origin behavior is tested separately.
  for (const uri of ['/assets/missing.js', '/missing.css', '/unknown', '/auctions/a/lots/x/extra', '/auctions//lots']) {
    assert.equal(handler({ request: { uri } }).uri, uri, uri);
  }
});
