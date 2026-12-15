import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auctionTimeChoices, formatAuctionTime } from '../src/auctions/auction-datetime.ts';

test('auction date and time choices preserve the named time zone and daylight-saving transitions', () => {
  assert.equal(
    formatAuctionTime('2027-05-01T18:30:00Z', 'America/Edmonton'),
    '2027-05-01T12:30:00',
  );
  assert.deepEqual(auctionTimeChoices('2027-05-01T12:30', 'America/Edmonton'), [
    '2027-05-01T18:30:00.000Z',
  ]);
  assert.deepEqual(auctionTimeChoices('2027-03-14T02:30', 'America/Edmonton'), [
    '2027-03-14T08:30:00.000Z',
  ]);
  assert.deepEqual(auctionTimeChoices('2027-03-14T02:30', 'America/New_York'), []);
  assert.deepEqual(auctionTimeChoices('2027-11-07T01:30', 'America/New_York'), [
    '2027-11-07T05:30:00.000Z',
    '2027-11-07T06:30:00.000Z',
  ]);
});
