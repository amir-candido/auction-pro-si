import test from 'node:test';
import assert from 'node:assert/strict';
import { imageConflict, matchImageName } from '../src/lot-image-matching.ts';

test('image names preserve exact lot numbers and parse image order', () => {
  assert.deepEqual(matchImageName('001-2.JPG', ['001', '1']), {
    fileName: '001-2.JPG',
    lotNumber: '001',
    sequence: 2,
  });
  assert.equal(matchImageName('01-1.jpg', ['001', '1']).lotNumber, '');
  assert.equal(matchImageName('lot-A-3.webp', ['lot-A']).lotNumber, 'lot-A');
  assert.equal(matchImageName('001-0.jpg', ['001']).sequence, null);
  assert.equal(matchImageName('001-1.gif', ['001']).lotNumber, '');
});

test('duplicate image positions are conflicts only within the same lot', () => {
  const first = matchImageName('001-1.jpg', ['001', '002']);
  const second = matchImageName('001-1.png', ['001', '002']);
  const other = matchImageName('002-1.jpg', ['001', '002']);
  assert.equal(imageConflict(first, [first, second, other]), true);
  assert.equal(imageConflict(other, [first, second, other]), false);
});
