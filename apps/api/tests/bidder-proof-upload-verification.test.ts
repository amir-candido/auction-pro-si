import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ProofUploadObjectVerificationError,
  verifyProofObject,
  type ProofUploadIntentRow,
} from '../src/bidder-proof-upload.ts';

const intent: ProofUploadIntentRow = {
  auction_id: '00000000-0000-4000-8000-000000000001',
  auction_registration_id: '00000000-0000-4000-8000-000000000002',
  bidder_profile_id: '00000000-0000-4000-8000-000000000003',
  checksum_sha256: 'a'.repeat(64),
  expires_at: new Date('2026-07-18T12:00:00.000Z'),
  file_size_bytes: '4321',
  mime_type: 'application/pdf',
  original_filename: 'proof.pdf',
  proof_upload_id: null,
  proof_upload_reference: '00000000-0000-4000-8000-000000000004',
  s3_bucket: 'proof-private-bucket',
  s3_object_key: 'tenants/a/auctions/b/registrations/c/proofs/d/proof.pdf',
  status: 'pending_upload',
  tenant_id: '00000000-0000-4000-8000-000000000005',
};

test('proof object verification rejects a missing object and metadata mismatches', async () => {
  const priorEnvironment = process.env.APP_ENV;
  process.env.APP_ENV = 'dev';

  try {
    await assert.rejects(
      verifyProofObject(intent, async () => {
        throw new Error('NotFound');
      }),
      (error: unknown) =>
        error instanceof ProofUploadObjectVerificationError &&
        error.code === 'proof_upload_object_missing',
    );

    await assert.rejects(
      verifyProofObject(intent, async () => ({
        ChecksumSHA256: Buffer.from(intent.checksum_sha256, 'hex').toString('base64'),
        ContentLength: 4320,
        ContentType: intent.mime_type,
      })),
      (error: unknown) =>
        error instanceof ProofUploadObjectVerificationError &&
        error.code === 'proof_upload_metadata_mismatch',
    );
  } finally {
    if (priorEnvironment === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = priorEnvironment;
    }
  }
});

test('proof object verification accepts the object bound to the intent', async () => {
  const priorEnvironment = process.env.APP_ENV;
  process.env.APP_ENV = 'dev';

  try {
    await verifyProofObject(intent, async () => ({
      ChecksumSHA256: Buffer.from(intent.checksum_sha256, 'hex').toString('base64'),
      ContentLength: 4321,
      ContentType: 'application/pdf',
    }));
  } finally {
    if (priorEnvironment === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = priorEnvironment;
    }
  }
});
