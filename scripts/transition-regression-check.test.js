const test = require('node:test');
const assert = require('node:assert/strict');
const { inspect } = require('./transition-regression-check.js');
const check = (source) => inspect(source, 'sample.test.js', 'tracked case');

test('transition marker check distinguishes active, pending, missing and duplicated cases', () => {
  assert.equal(check("test('tracked case', async () => {});"), null);
  assert.match(check("test('tracked case', { todo: 'unfixed' }, async () => {});"), /marked todo/);
  assert.match(check("test('tracked case', { skip: true }, async () => {});"), /marked skip/);
  assert.equal(check("test('tracked case', { skip: false }, async () => {});"), null);
  assert.match(check("// test('tracked case', async () => {});"), /missing/);
  assert.match(check("test.skip('tracked case', async () => {});"), /missing/);
  assert.match(check("test('tracked case', async () => {}); test('tracked case', async () => {});"), /duplicated/);
  assert.match(check("test('tracked case', options, async () => {});"), /cannot be inspected/);
});
