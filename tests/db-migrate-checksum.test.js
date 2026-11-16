const test = require('node:test');
const assert = require('node:assert/strict');
const { appliedChecksumDisposition } = require('../scripts/db-migrate');

const approvedCorrections = [
  {
    migration: '063_atomic_invoice_generation.sql',
    original: 'bb64a6f511351b243cf60d10206d6df19cf06600c8f42e80141a59e50a0cb93b',
    corrected: '94aead817ed22cfbd719fc3ffafc8a08393521e90ef484053468279d4a48bce1',
  },
  {
    migration: '064_invoice_approval_outbox_queueing.sql',
    original: '27c41fa67d065d8178f33eb57a417f407fa71970e4384f84e6cc39de7c28b512',
    previouslyCorrected: ['582cf716a29ff8bc389be7a699a911147488437bce68e6342b9875f71c21e028'],
    corrected: 'd1531038bfdf9e96fc36e4cadbb25c7493ac8dedda24914ee38c78bd23ea679e',
  },
  {
    migration: '066_settlement_review_hardening.sql',
    original: 'fdcfe3b969b354d14572b3762f7d9b5a0474fc427890468ebf1ebbf427647f69',
    corrected: 'd47f62722b6eede15e7575f7c7d88ff638a42adc86185c094f272bcfeef5cc7c',
  },
];

test('migration runner upgrades only approved historical checksums to their corrected content', () => {
  for (const correction of approvedCorrections) {
    assert.equal(
      appliedChecksumDisposition(correction.migration, correction.corrected, correction.corrected),
      'current',
    );
    assert.equal(
      appliedChecksumDisposition(correction.migration, correction.original, correction.corrected),
      'approved_correction',
    );
    for (const previous of correction.previouslyCorrected ?? []) {
      assert.equal(
        appliedChecksumDisposition(correction.migration, previous, correction.corrected),
        'approved_correction',
      );
    }
    assert.throws(
      () => appliedChecksumDisposition(correction.migration, 'a'.repeat(64), correction.corrected),
      /Applied migration checksum changed/,
    );
    assert.throws(
      () => appliedChecksumDisposition(correction.migration, correction.original, 'b'.repeat(64)),
      /Applied migration checksum changed/,
    );
  }
});
