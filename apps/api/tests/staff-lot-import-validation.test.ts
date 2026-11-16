import assert from 'node:assert/strict';
import test from 'node:test';
import {
  maxBulkLotImportCsvBytes,
  maxBulkLotImportRows,
  validateBulkLotImportCsv,
} from '../src/staff-lot-import-validation.ts';

const header = [
  'lot_number',
  'title',
  'opening_bid_amount',
  'minimum_bid_increment',
  'scheduled_close_at',
  'effective_close_at',
  'description',
  'category',
].join(',');
const validRow =
  '1,"First, valid lot",100.00,5.00,2026-08-01T10:00:00Z,2026-08-01T10:00:00Z,"A description",Vehicles';

test('bulk lot CSV validation parses RFC-4180 values into reusable lot inputs', () => {
  const result = validateBulkLotImportCsv(`${header}\n${validRow}\n`);

  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].line, 2);
  assert.deepEqual(result.rows[0].input, {
    category: 'Vehicles',
    description: 'A description',
    effectiveCloseAt: '2026-08-01T10:00:00Z',
    lotNumber: '1',
    minimumBidIncrement: '5.00',
    openingBidAmount: '100.00',
    scheduledCloseAt: '2026-08-01T10:00:00Z',
    title: 'First, valid lot',
  });
});

test('bulk lot CSV validation reports line-level reusable lot contract failures', () => {
  const result = validateBulkLotImportCsv(
    `${header}\n2,Invalid money,100.001,0,2026-08-01T10:00:00Z,2026-07-31T10:00:00Z,,\n`,
  );

  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.errors, [
    {
      code: 'invalid_field',
      fields: ['opening_bid_amount', 'minimum_bid_increment', 'effective_close_at'],
      line: 2,
    },
  ]);
});

test('bulk lot CSV validation rejects missing and unexpected header columns', () => {
  const result = validateBulkLotImportCsv(
    'lot_number,title,opening_bid_amount,minimum_bid_increment,scheduled_close_at,tenant_id\n1,One,0,1,2026-08-01T10:00:00Z,tenant-a\n',
  );

  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.errors, [
    { code: 'unexpected_column', fields: ['tenant_id'], line: 1 },
    { code: 'invalid_field', fields: ['effective_close_at'], line: 1 },
  ]);
});

test('bulk lot CSV validation rejects duplicate lot numbers within the import', () => {
  const result = validateBulkLotImportCsv(
    `${header}\n${validRow}\n1,Second lot,1,1,2026-08-01T10:00:00Z,2026-08-01T10:00:00Z,,\n`,
  );

  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.errors, [
    { code: 'duplicate_lot_number', fields: ['lot_number'], line: 3 },
  ]);
});

test('bulk lot CSV validation rejects malformed CSV and too many rows', () => {
  const malformed = validateBulkLotImportCsv(
    `${header}\n1,"unterminated,1,1,2026-08-01T10:00:00Z,2026-08-01T10:00:00Z\n`,
  );
  assert.deepEqual(malformed, { errors: [{ code: 'invalid_csv', line: 1 }], rows: [] });

  const tooManyRows = validateBulkLotImportCsv(
    `${header}\n${Array.from(
      { length: maxBulkLotImportRows + 1 },
      (_, index) => `${index + 1},Lot ${index + 1},1,1,2026-08-01T10:00:00Z,2026-08-01T10:00:00Z,,`,
    ).join('\n')}`,
  );
  assert.deepEqual(tooManyRows.rows, []);
  assert.deepEqual(tooManyRows.errors, [{ code: 'row_limit_exceeded', line: 102 }]);
});

test('bulk lot CSV validation rejects a file above the raw CSV byte limit', () => {
  const result = validateBulkLotImportCsv('x'.repeat(maxBulkLotImportCsvBytes + 1));

  assert.deepEqual(result, { errors: [{ code: 'file_too_large', line: 1 }], rows: [] });
});

test('bulk lot CSV validation rejects a header-only import', () => {
  const result = validateBulkLotImportCsv(header);

  assert.deepEqual(result, { errors: [{ code: 'empty_import', line: 1 }], rows: [] });
});
