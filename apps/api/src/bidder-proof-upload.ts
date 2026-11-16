import { randomUUID } from 'node:crypto';
import type { QueryResult, QueryResultRow } from 'pg';
import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { z } from 'zod';
import {
  appEnvironment,
  errorResponse,
  isLocalOrTestEnvironment,
  proofDocumentStorageConfig,
  type ErrorResponse,
  type JsonObject,
} from '../../../packages/shared/src/index.ts';
import type { BidderProfile } from './bidder-profile.ts';
import type { PublicTenant } from './public-tenant.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface AuctionRegistrationProofRow {
  auction_id: string;
  bidder_profile_id: string;
  deposit_status: string;
  id: string;
  proof_status: string;
  registration_status: string;
  tenant_id: string;
}

interface ProofUploadRow {
  auction_id: string;
  auction_registration_id: string;
  bidder_profile_id: string;
  checksum_sha256: string | null;
  created_at: Date;
  file_size_bytes: string | null;
  id: string;
  mime_type: string | null;
  original_filename: string | null;
  status: string;
  tenant_id: string;
  uploaded_at: Date;
}

export interface ProofUploadIntentRow {
  auction_id: string;
  auction_registration_id: string;
  bidder_profile_id: string;
  checksum_sha256: string;
  expires_at: Date;
  file_size_bytes: string;
  mime_type: string;
  original_filename: string;
  proof_upload_id: string | null;
  proof_upload_reference: string;
  s3_bucket: string;
  s3_object_key: string;
  status: 'completed' | 'expired' | 'pending_upload';
  tenant_id: string;
}

export interface ProofUploadMetadataInput {
  checksumSha256: string;
  fileSizeBytes: number;
  mimeType: string;
  originalFilename: string;
}

export interface ProofUploadUrlRequest {
  expiresInSeconds: number;
  method: 'PUT';
  proofUploadReference: string;
  uploadUrl: string;
}

export interface ProofUploadCompletionInput {
  proofUploadReference: string;
}

export interface PendingProofUploadCompletion {
  intent: ProofUploadIntentRow;
  status: 'pending_verification';
}

export interface CompletedProofUploadCompletion {
  proof: ProofUpload;
  status: 'completed';
}

export type ProofUploadCompletionPreparation =
  CompletedProofUploadCompletion | PendingProofUploadCompletion;

export interface ProofUpload {
  auctionId: string;
  auctionRegistrationId: string;
  bidderProfileId: string;
  checksumSha256: string | null;
  createdAt: string;
  fileSizeBytes: number | null;
  mimeType: string | null;
  originalFilename: string | null;
  proofUploadId: string;
  status: string;
  tenantId: string;
  uploadedAt: string;
}

export class ProofUploadInputError extends Error {
  readonly code = 'invalid_proof_upload_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_proof_upload_input');
    this.name = 'ProofUploadInputError';
  }
}

export class ProofUploadReferenceError extends Error {
  readonly code = 'invalid_proof_upload_reference';
  readonly statusCode = 400;

  constructor() {
    super('invalid_proof_upload_reference');
    this.name = 'ProofUploadReferenceError';
  }
}

export class ProofUploadRegistrationNotFoundError extends Error {
  readonly code = 'auction_registration_not_found';
  readonly statusCode = 404;

  constructor() {
    super('auction_registration_not_found');
    this.name = 'ProofUploadRegistrationNotFoundError';
  }
}

export class ProofUploadRegistrationStateError extends Error {
  readonly code = 'proof_upload_not_allowed';
  readonly statusCode = 409;

  constructor() {
    super('proof_upload_not_allowed');
    this.name = 'ProofUploadRegistrationStateError';
  }
}

export class ProofUploadIntentError extends Error {
  readonly code: string;
  readonly statusCode = 409;

  constructor(code: 'proof_upload_intent_expired' | 'proof_upload_intent_not_found') {
    super(code);
    this.name = 'ProofUploadIntentError';
    this.code = code;
  }
}

export class ProofUploadObjectVerificationError extends Error {
  readonly code: string;
  readonly statusCode = 409;

  constructor(code: 'proof_upload_metadata_mismatch' | 'proof_upload_object_missing') {
    super(code);
    this.name = 'ProofUploadObjectVerificationError';
    this.code = code;
  }
}

const maxProofFileSizeBytes = 10 * 1024 * 1024;
const uploadReferencePattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedMimeTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);

const proofUploadMetadataSchema = z.object({
  original_filename: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((value) => !hasUnsafeFilenameCharacter(value)),
  mime_type: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => allowedMimeTypes.has(value)),
  file_size_bytes: z.number().int().min(1).max(maxProofFileSizeBytes),
  checksum_sha256: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/),
});

const proofUploadCompletionSchema = z.object({
  proof_upload_reference: z.string().regex(uploadReferencePattern),
});

const s3 = new S3Client({});

export function proofUploadAuctionIdFromPath(path: string): string | null {
  const match = /^\/auctions\/([^/]+)\/registration\/proof-upload-url$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function proofUploadCompletionAuctionIdFromPath(path: string): string | null {
  const match = /^\/auctions\/([^/]+)\/registration\/proof-upload-complete$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function parseProofUploadMetadataInput(value: unknown): ProofUploadMetadataInput {
  const parsed = proofUploadMetadataSchema.safeParse(value);

  if (!parsed.success) {
    throw new ProofUploadInputError();
  }

  return {
    checksumSha256: parsed.data.checksum_sha256,
    fileSizeBytes: parsed.data.file_size_bytes,
    mimeType: parsed.data.mime_type,
    originalFilename: parsed.data.original_filename,
  };
}

export function parseProofUploadCompletionInput(value: unknown): ProofUploadCompletionInput {
  const parsed = proofUploadCompletionSchema.safeParse(value);

  if (!parsed.success) {
    throw new ProofUploadInputError();
  }

  return {
    proofUploadReference: parsed.data.proof_upload_reference,
  };
}

export async function createProofUploadUrlRequest(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
  input: ProofUploadMetadataInput,
): Promise<ProofUploadUrlRequest> {
  const registration = await getOwnedProofRegistration(client, tenant, profile, auctionId);
  ensureProofUploadAllowed(registration);

  const storageConfig = proofDocumentStorageConfig();
  const proofUploadReference = randomUUID();
  const objectKey = proofObjectKey(tenant.tenantId, registration, proofUploadReference, input);
  const expiresAt = new Date(Date.now() + storageConfig.uploadPresignSeconds * 1000);
  await insertProofUploadIntent(client, {
    bucketName: storageConfig.bucketName,
    expiresAt,
    input,
    objectKey,
    proofUploadReference,
    registration,
  });
  const uploadUrl = await proofUploadUrl({
    bucketName: storageConfig.bucketName,
    expiresInSeconds: storageConfig.uploadPresignSeconds,
    input,
    objectKey,
  });

  return {
    expiresInSeconds: storageConfig.uploadPresignSeconds,
    method: 'PUT',
    proofUploadReference,
    uploadUrl,
  };
}

export async function prepareProofUploadCompletion(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
  input: ProofUploadCompletionInput,
): Promise<ProofUploadCompletionPreparation> {
  const registration = await getOwnedProofRegistration(client, tenant, profile, auctionId);
  ensureProofUploadAllowed(registration);

  if (!uploadReferencePattern.test(input.proofUploadReference)) {
    throw new ProofUploadReferenceError();
  }

  const intent = await getProofUploadIntent(client, registration, input.proofUploadReference);

  if (intent.status === 'completed' && intent.proof_upload_id) {
    return {
      proof: await getCompletedProofUpload(client, intent),
      status: 'completed',
    };
  }

  if (intent.status === 'expired' || intent.expires_at.getTime() <= Date.now()) {
    if (intent.status === 'pending_upload') {
      await expireProofUploadIntent(client, intent);
    }
    throw new ProofUploadIntentError('proof_upload_intent_expired');
  }

  return { intent, status: 'pending_verification' };
}

export async function finalizeProofUploadCompletion(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
  input: ProofUploadCompletionInput,
  requestId: string,
): Promise<ProofUpload> {
  const registration = await getOwnedProofRegistration(client, tenant, profile, auctionId);
  ensureProofUploadAllowed(registration);

  if (!uploadReferencePattern.test(input.proofUploadReference)) {
    throw new ProofUploadReferenceError();
  }

  const intent = await getProofUploadIntent(client, registration, input.proofUploadReference, true);

  if (intent.status === 'completed' && intent.proof_upload_id) {
    return getCompletedProofUpload(client, intent);
  }

  if (intent.status === 'expired' || intent.expires_at.getTime() <= Date.now()) {
    if (intent.status === 'pending_upload') {
      await expireProofUploadIntent(client, intent);
    }
    throw new ProofUploadIntentError('proof_upload_intent_expired');
  }

  const proof = await insertProofUploadMetadata(client, {
    intent,
    registration,
  });

  await completeProofUploadIntent(client, intent, proof.proofUploadId);

  await markRegistrationPendingReview(client, registration);
  await insertAuditEvent(client, {
    action: 'proof.uploaded',
    afterState: {
      auction_id: proof.auctionId,
      auction_registration_id: proof.auctionRegistrationId,
      bidder_profile_id: proof.bidderProfileId,
      proof_status: 'pending_review',
      deposit_status: 'pending_review',
      proof_upload_id: proof.proofUploadId,
      proof_upload_status: proof.status,
    },
    proof,
    requestId,
  });

  return proof;
}

export function proofUploadErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof ProofUploadInputError ||
    error instanceof ProofUploadReferenceError ||
    error instanceof ProofUploadRegistrationNotFoundError ||
    error instanceof ProofUploadRegistrationStateError ||
    error instanceof ProofUploadIntentError ||
    error instanceof ProofUploadObjectVerificationError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('proof_upload_error', requestId),
    statusCode: 500,
  };
}

export function proofUploadRequestJson(request: ProofUploadUrlRequest): JsonObject {
  return {
    method: request.method,
    uploadUrl: request.uploadUrl,
    expiresInSeconds: request.expiresInSeconds,
    proofUploadReference: request.proofUploadReference,
  };
}

export function proofUploadJson(proof: ProofUpload): JsonObject {
  return {
    proofUploadId: proof.proofUploadId,
    auctionId: proof.auctionId,
    auctionRegistrationId: proof.auctionRegistrationId,
    bidderProfileId: proof.bidderProfileId,
    tenantId: proof.tenantId,
    originalFilename: proof.originalFilename,
    mimeType: proof.mimeType,
    fileSizeBytes: proof.fileSizeBytes,
    checksumSha256: proof.checksumSha256,
    status: proof.status,
    uploadedAt: proof.uploadedAt,
    createdAt: proof.createdAt,
  };
}

async function getOwnedProofRegistration(
  client: QueryClient,
  tenant: PublicTenant,
  profile: BidderProfile,
  auctionId: string | null,
): Promise<AuctionRegistrationProofRow> {
  if (!auctionId) {
    throw new ProofUploadRegistrationNotFoundError();
  }

  const result = await client.query<AuctionRegistrationProofRow>(
    `
    select
      id::text,
      tenant_id::text,
      auction_id::text,
      bidder_profile_id::text,
      registration_status,
      proof_status,
      deposit_status
    from auction_registrations
    where tenant_id = $1
      and auction_id = $2
      and bidder_profile_id = $3
    `,
    [tenant.tenantId, auctionId, profile.bidderProfileId],
  );

  if (result.rowCount !== 1) {
    throw new ProofUploadRegistrationNotFoundError();
  }

  return result.rows[0];
}

function ensureProofUploadAllowed(registration: AuctionRegistrationProofRow): void {
  if (
    registration.registration_status === 'blocked' ||
    registration.registration_status === 'rejected' ||
    registration.proof_status === 'verified' ||
    registration.deposit_status === 'verified'
  ) {
    throw new ProofUploadRegistrationStateError();
  }
}

async function proofUploadUrl(options: {
  bucketName: string;
  expiresInSeconds: number;
  input: ProofUploadMetadataInput;
  objectKey: string;
}): Promise<string> {
  if (isLocalOrTestEnvironment(appEnvironment())) {
    const url = new URL(`https://local-proof-upload.auction-pro.test/${options.objectKey}`);
    url.searchParams.set('bucket', options.bucketName);
    url.searchParams.set('expires', String(options.expiresInSeconds));
    url.searchParams.set('content-type', options.input.mimeType);

    return url.toString();
  }

  const command = new PutObjectCommand({
    Bucket: options.bucketName,
    ChecksumSHA256: checksumSha256ToBase64(options.input.checksumSha256),
    ContentType: options.input.mimeType,
    Key: options.objectKey,
  });

  return getSignedUrl(s3, command, {
    expiresIn: options.expiresInSeconds,
    signableHeaders: new Set(['content-type']),
    unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
  });
}

async function insertProofUploadIntent(
  client: QueryClient,
  options: {
    bucketName: string;
    expiresAt: Date;
    input: ProofUploadMetadataInput;
    objectKey: string;
    proofUploadReference: string;
    registration: AuctionRegistrationProofRow;
  },
): Promise<void> {
  await client.query(
    `
    insert into proof_upload_intents (
      tenant_id,
      auction_id,
      auction_registration_id,
      bidder_profile_id,
      proof_upload_reference,
      s3_bucket,
      s3_object_key,
      original_filename,
      mime_type,
      file_size_bytes,
      checksum_sha256,
      expires_at
    )
    values ($1, $2, $3, $4, $5::uuid, $6, $7, $8, $9, $10, $11, $12)
    `,
    [
      options.registration.tenant_id,
      options.registration.auction_id,
      options.registration.id,
      options.registration.bidder_profile_id,
      options.proofUploadReference,
      options.bucketName,
      options.objectKey,
      options.input.originalFilename,
      options.input.mimeType,
      options.input.fileSizeBytes,
      options.input.checksumSha256,
      options.expiresAt,
    ],
  );
}

async function getProofUploadIntent(
  client: QueryClient,
  registration: AuctionRegistrationProofRow,
  proofUploadReference: string,
  lock = false,
): Promise<ProofUploadIntentRow> {
  const result = await client.query<ProofUploadIntentRow>(
    `
    select
      tenant_id::text,
      auction_id::text,
      auction_registration_id::text,
      bidder_profile_id::text,
      proof_upload_reference::text,
      s3_bucket,
      s3_object_key,
      original_filename,
      mime_type,
      file_size_bytes::text,
      checksum_sha256,
      expires_at,
      status,
      proof_upload_id::text
    from proof_upload_intents
    where tenant_id = $1
      and auction_id = $2
      and auction_registration_id = $3
      and bidder_profile_id = $4
      and proof_upload_reference = $5::uuid
    ${lock ? 'for update' : ''}
    `,
    [
      registration.tenant_id,
      registration.auction_id,
      registration.id,
      registration.bidder_profile_id,
      proofUploadReference,
    ],
  );

  if (result.rowCount !== 1) {
    throw new ProofUploadIntentError('proof_upload_intent_not_found');
  }

  return result.rows[0];
}

export async function verifyProofObject(
  intent: ProofUploadIntentRow,
  headObject: (intent: ProofUploadIntentRow) => Promise<{
    ChecksumSHA256?: string;
    ContentLength?: number;
    ContentType?: string;
  }> = headProofObject,
): Promise<void> {
  if (isLocalOrTestEnvironment(appEnvironment())) {
    return;
  }

  try {
    const object = await headObject(intent);

    if (
      object.ContentLength !== Number(intent.file_size_bytes) ||
      object.ContentType !== intent.mime_type ||
      object.ChecksumSHA256 !== checksumSha256ToBase64(intent.checksum_sha256)
    ) {
      throw new ProofUploadObjectVerificationError('proof_upload_metadata_mismatch');
    }
  } catch (error) {
    if (error instanceof ProofUploadObjectVerificationError) {
      throw error;
    }
    throw new ProofUploadObjectVerificationError('proof_upload_object_missing');
  }
}

async function headProofObject(intent: ProofUploadIntentRow): Promise<{
  ChecksumSHA256?: string;
  ContentLength?: number;
  ContentType?: string;
}> {
  return s3.send(
    new HeadObjectCommand({
      Bucket: intent.s3_bucket,
      ChecksumMode: 'ENABLED',
      Key: intent.s3_object_key,
    }),
  );
}

async function completeProofUploadIntent(
  client: QueryClient,
  intent: ProofUploadIntentRow,
  proofUploadId: string,
): Promise<void> {
  await client.query(
    `
    update proof_upload_intents
    set
      status = 'completed',
      proof_upload_id = $6::uuid,
      completed_at = now()
    where tenant_id = $1
      and auction_id = $2
      and auction_registration_id = $3
      and bidder_profile_id = $4
      and proof_upload_reference = $5::uuid
      and status = 'pending_upload'
    `,
    [
      intent.tenant_id,
      intent.auction_id,
      intent.auction_registration_id,
      intent.bidder_profile_id,
      intent.proof_upload_reference,
      proofUploadId,
    ],
  );
}

async function expireProofUploadIntent(
  client: QueryClient,
  intent: ProofUploadIntentRow,
): Promise<void> {
  await client.query(
    `
    update proof_upload_intents
    set status = 'expired'
    where tenant_id = $1
      and auction_id = $2
      and auction_registration_id = $3
      and bidder_profile_id = $4
      and proof_upload_reference = $5::uuid
      and status = 'pending_upload'
    `,
    [
      intent.tenant_id,
      intent.auction_id,
      intent.auction_registration_id,
      intent.bidder_profile_id,
      intent.proof_upload_reference,
    ],
  );
}

async function getCompletedProofUpload(
  client: QueryClient,
  intent: ProofUploadIntentRow,
): Promise<ProofUpload> {
  const result = await client.query<ProofUploadRow>(
    `
    select
      id::text,
      tenant_id::text,
      auction_id::text,
      auction_registration_id::text,
      bidder_profile_id::text,
      original_filename,
      mime_type,
      file_size_bytes::text,
      checksum_sha256,
      status,
      uploaded_at,
      created_at
    from proof_uploads
    where tenant_id = $1
      and auction_id = $2
      and id = $3::uuid
    `,
    [intent.tenant_id, intent.auction_id, intent.proof_upload_id],
  );

  if (result.rowCount !== 1) {
    throw new ProofUploadIntentError('proof_upload_intent_not_found');
  }

  return rowToProofUpload(result.rows[0]);
}

function checksumSha256ToBase64(checksumSha256: string): string {
  return Buffer.from(checksumSha256, 'hex').toString('base64');
}

async function insertProofUploadMetadata(
  client: QueryClient,
  options: {
    intent: ProofUploadIntentRow;
    registration: AuctionRegistrationProofRow;
  },
): Promise<ProofUpload> {
  const result = await client.query<ProofUploadRow>(
    `
    with new_proof as (
      insert into proof_uploads (
        tenant_id,
        auction_id,
        auction_registration_id,
        bidder_profile_id,
        s3_bucket,
        s3_object_key,
        original_filename,
        mime_type,
        file_size_bytes,
        checksum_sha256,
        status,
        uploaded_by_user_id
      )
      values (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8,
        $9,
        $10,
        'pending_review',
        nullif(current_setting('app.current_actor_user_id', true), '')::uuid
      )
      returning *
    ),
    superseded as (
      update proof_uploads old
      set
        status = 'superseded',
        superseded_by_proof_upload_id = new_proof.id,
        superseded_at = now()
      from new_proof
      where old.tenant_id = new_proof.tenant_id
        and old.auction_id = new_proof.auction_id
        and old.auction_registration_id = new_proof.auction_registration_id
        and old.id <> new_proof.id
        and old.status in ('uploaded', 'pending_review')
      returning old.id
    )
    select
      id::text,
      tenant_id::text,
      auction_id::text,
      auction_registration_id::text,
      bidder_profile_id::text,
      original_filename,
      mime_type,
      file_size_bytes::text,
      checksum_sha256,
      status,
      uploaded_at,
      created_at
    from new_proof
    `,
    [
      options.intent.tenant_id,
      options.intent.auction_id,
      options.intent.auction_registration_id,
      options.intent.bidder_profile_id,
      options.intent.s3_bucket,
      options.intent.s3_object_key,
      options.intent.original_filename,
      options.intent.mime_type,
      options.intent.file_size_bytes,
      options.intent.checksum_sha256,
    ],
  );

  if (result.rowCount !== 1) {
    throw new ProofUploadRegistrationNotFoundError();
  }

  return rowToProofUpload(result.rows[0]);
}

async function markRegistrationPendingReview(
  client: QueryClient,
  registration: AuctionRegistrationProofRow,
): Promise<void> {
  await client.query(
    `
    update auction_registrations
    set
      proof_status = 'pending_review',
      deposit_status = 'pending_review',
      updated_at = now()
    where tenant_id = $1
      and auction_id = $2
      and id = $3
      and bidder_profile_id = $4
    `,
    [
      registration.tenant_id,
      registration.auction_id,
      registration.id,
      registration.bidder_profile_id,
    ],
  );
}

async function insertAuditEvent(
  client: QueryClient,
  event: {
    action: string;
    afterState: JsonObject;
    proof: ProofUpload;
    requestId: string;
  },
): Promise<void> {
  await client.query(
    `
    insert into audit_events (
      tenant_id,
      auction_id,
      bidder_profile_id,
      auction_registration_id,
      actor_type,
      actor_user_id,
      action,
      after_state,
      request_id
    )
    values (
      $1,
      $2,
      $3,
      $4,
      'bidder',
      nullif(current_setting('app.current_actor_user_id', true), '')::uuid,
      $5,
      $6::jsonb,
      $7
    )
    `,
    [
      event.proof.tenantId,
      event.proof.auctionId,
      event.proof.bidderProfileId,
      event.proof.auctionRegistrationId,
      event.action,
      JSON.stringify(event.afterState),
      event.requestId,
    ],
  );
}

function proofObjectKey(
  tenantId: string,
  registration: AuctionRegistrationProofRow,
  proofUploadReference: string,
  input: ProofUploadMetadataInput,
): string {
  return [
    'tenants',
    tenantId,
    'auctions',
    registration.auction_id,
    'registrations',
    registration.id,
    'proofs',
    proofUploadReference,
    safeObjectFilename(input.originalFilename),
  ].join('/');
}

function safeObjectFilename(filename: string): string {
  return (
    filename
      .trim()
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 120) || 'proof-upload'
  );
}

function hasUnsafeFilenameCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);

    return (
      character === '/' ||
      character === '\\' ||
      codePoint === undefined ||
      codePoint < 32 ||
      codePoint === 127
    );
  });
}

function rowToProofUpload(row: ProofUploadRow): ProofUpload {
  return {
    auctionId: row.auction_id,
    auctionRegistrationId: row.auction_registration_id,
    bidderProfileId: row.bidder_profile_id,
    checksumSha256: row.checksum_sha256,
    createdAt: row.created_at.toISOString(),
    fileSizeBytes: row.file_size_bytes === null ? null : Number(row.file_size_bytes),
    mimeType: row.mime_type,
    originalFilename: row.original_filename,
    proofUploadId: row.id,
    status: row.status,
    tenantId: row.tenant_id,
    uploadedAt: row.uploaded_at.toISOString(),
  };
}
