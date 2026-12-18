import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicationProblems } from '../src/auctions/publication-validation.ts';

test('an incomplete draft reports the publication details that need attention', () => {
  const problems = publicationProblems({
    id: 'synthetic',
    status: 'draft',
    version: 0,
    title: null,
    startsAt: null,
    timeZone: null,
    terms: null,
    buyerPremiumPercent: null,
    depositRequired: null,
    depositAmountCents: null,
  });
  assert.deepEqual(problems, [
    'seller',
    'title',
    'terms',
    'future bidding start',
    'named time zone',
    'buyer premium',
    'deposit requirement',
  ]);
});

test('a complete synthetic future auction passes immediate publication guidance', () => {
  const problems = publicationProblems({
    id: 'synthetic',
    status: 'draft',
    version: 1,
    sellerId: 'seller',
    title: 'Auction',
    startsAt: '2099-05-01T18:00:00Z',
    timeZone: 'America/Edmonton',
    terms: 'Terms',
    buyerPremiumPercent: '10.0000',
    depositRequired: false,
    depositAmountCents: null,
  });
  assert.deepEqual(problems, []);
});
