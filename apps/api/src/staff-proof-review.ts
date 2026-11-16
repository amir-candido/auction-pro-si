import type { QueryResult, QueryResultRow } from 'pg';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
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
import type { StaffTenantContext } from './staff-tenant-context.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface StaffProofUploadRow {
  auction_id: string;
  auction_registration_id: string;
  auction_title: string;
  bidder_email: string;
  bidder_first_name: string;
  bidder_last_name: string;
  bidder_profile_id: string;
  checksum_sha256: string | null;
  deposit_status: string;
  file_size_bytes: string | null;
  id: string;
  mime_type: string | null;
  original_filename: string | null;
  proof_status: string;
  s3_bucket: string;
  s3_object_key: string;
  status: string;
  tenant_id: string;
  uploaded_at: Date;
  uploaded_by_user_id: string | null;
}

interface DepositReviewRow {
  auction_id: string;
  auction_registration_id: string;
  bidder_profile_id: string;
  created_at: Date;
  decision: StaffDepositReviewDecision;
  id: string;
  payment_date: Date | string | null;
  payment_reference: string | null;
  proof_upload_id: string | null;
  review_notes: string | null;
  reviewed_at: Date;
  reviewed_by_user_id: string;
  tenant_id: string;
  verified_amount: string | null;
  verified_currency: string | null;
}

interface ReviewTargetRow extends StaffProofUploadRow {
  registration_deposit_status: string;
  registration_proof_status: string;
  registration_verified_deposit_amount: string | null;
  registration_verified_deposit_currency: string | null;
}

export interface StaffProofUpload {
  auctionId: string;
  auctionRegistrationId: string;
  auctionTitle: string;
  bidderEmail: string;
  bidderFirstName: string;
  bidderLastName: string;
  bidderProfileId: string;
  checksumSha256: string | null;
  depositStatus: string;
  fileSizeBytes: number | null;
  mimeType: string | null;
  originalFilename: string | null;
  proofStatus: string;
  proofUploadId: string;
  status: string;
  tenantId: string;
  uploadedAt: string;
  uploadedByUserId: string | null;
}

type StaffDepositReviewDecision = 'verified' | 'rejected' | 'resubmission_requested';

export interface StaffDepositReviewInput {
  decision: StaffDepositReviewDecision;
  paymentDate: string | null;
  paymentReference: string | null;
  reason: string | null;
  reviewNotes: string | null;
  verifiedAmount: string | null;
  verifiedCurrency: string | null;
}

export interface StaffDepositReview {
  auctionId: string;
  auctionRegistrationId: string;
  bidderProfileId: string;
  createdAt: string;
  decision: StaffDepositReviewDecision;
  depositReviewId: string;
  paymentDate: string | null;
  paymentReference: string | null;
  proofUploadId: string | null;
  reviewNotes: string | null;
  reviewedAt: string;
  reviewedByUserId: string;
  tenantId: string;
  verifiedAmount: string | null;
  verifiedCurrency: string | null;
}

export interface StaffDepositReviewResult {
  depositReview: StaffDepositReview;
  proofUpload: StaffProofUpload;
  registration: {
    auctionRegistrationId: string;
    depositStatus: string;
    proofStatus: string;
    verifiedDepositAmount: string | null;
    verifiedDepositCurrency: string | null;
  };
}

export interface StaffProofViewUrl {
  expiresInSeconds: number;
  method: 'GET';
  proofUpload: StaffProofUpload;
  viewUrl: string;
}

export class StaffProofReviewForbiddenError extends Error {
  readonly code = 'staff_proof_review_forbidden';
  readonly statusCode = 403;

  constructor() {
    super('staff_proof_review_forbidden');
    this.name = 'StaffProofReviewForbiddenError';
  }
}

export class StaffProofUploadNotFoundError extends Error {
  readonly code = 'proof_upload_not_found';
  readonly statusCode = 404;

  constructor() {
    super('proof_upload_not_found');
    this.name = 'StaffProofUploadNotFoundError';
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedProofReviewRoles = new Set(['account_owner', 'auction_manager', 'finance_staff']);
const moneyPattern = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;

const depositReviewInputSchema = z.discriminatedUnion('decision', [
  z
    .object({
      decision: z.literal('verified'),
      payment_date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      payment_reference: z.string().trim().min(1).max(120).optional(),
      review_notes: z.string().trim().min(1).max(1000).optional(),
      verified_amount: z.string().trim().regex(moneyPattern),
      verified_currency: z
        .string()
        .trim()
        .regex(/^[A-Z]{3}$/),
    })
    .strict(),
  z
    .object({
      decision: z.literal('rejected'),
      reason: z.string().trim().min(1).max(1000),
      review_notes: z.string().trim().min(1).max(1000).optional(),
    })
    .strict(),
  z
    .object({
      decision: z.literal('resubmission_requested'),
      reason: z.string().trim().min(1).max(1000),
      review_notes: z.string().trim().min(1).max(1000).optional(),
    })
    .strict(),
]);

export class StaffDepositReviewInputError extends Error {
  readonly code = 'invalid_deposit_review_input';
  readonly statusCode = 400;

  constructor() {
    super('invalid_deposit_review_input');
    this.name = 'StaffDepositReviewInputError';
  }
}

export function staffProofUploadIdFromPath(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/proof-uploads\/([^/]+)$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function staffProofViewUploadIdFromPath(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/proof-uploads\/([^/]+)\/view-url$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function staffDepositReviewUploadIdFromPath(path: string): string | null {
  const match = /^\/staff\/tenants\/[^/]+\/proof-uploads\/([^/]+)\/deposit-review$/.exec(path);

  return match && uuidPattern.test(match[1]) ? match[1] : null;
}

export function parseStaffDepositReviewInput(value: unknown): StaffDepositReviewInput {
  const parsed = depositReviewInputSchema.safeParse(value);

  if (!parsed.success) {
    throw new StaffDepositReviewInputError();
  }

  if (parsed.data.decision === 'verified') {
    return {
      decision: parsed.data.decision,
      paymentDate: parsed.data.payment_date || null,
      paymentReference: parsed.data.payment_reference || null,
      reason: null,
      reviewNotes: parsed.data.review_notes || null,
      verifiedAmount: parsed.data.verified_amount,
      verifiedCurrency: parsed.data.verified_currency,
    };
  }

  return {
    decision: parsed.data.decision,
    paymentDate: null,
    paymentReference: null,
    reason: parsed.data.reason,
    reviewNotes: parsed.data.review_notes || null,
    verifiedAmount: null,
    verifiedCurrency: null,
  };
}

export async function listStaffProofUploads(
  client: QueryClient,
  tenantContext: StaffTenantContext,
): Promise<StaffProofUpload[]> {
  ensureCanReviewProofs(tenantContext);

  const result = await client.query<StaffProofUploadRow>(
    `
    select
      pu.id::text,
      pu.tenant_id::text,
      pu.auction_id::text,
      pu.auction_registration_id::text,
      pu.bidder_profile_id::text,
      pu.s3_bucket,
      pu.s3_object_key,
      pu.original_filename,
      pu.mime_type,
      pu.file_size_bytes::text,
      pu.checksum_sha256,
      pu.status,
      pu.uploaded_by_user_id::text,
      pu.uploaded_at,
      a.title as auction_title,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      bp.email::text as bidder_email,
      ar.proof_status,
      ar.deposit_status
    from proof_uploads pu
    join auctions a
      on a.tenant_id = pu.tenant_id
      and a.id = pu.auction_id
    join bidder_profiles bp
      on bp.tenant_id = pu.tenant_id
      and bp.id = pu.bidder_profile_id
    join auction_registrations ar
      on ar.tenant_id = pu.tenant_id
      and ar.auction_id = pu.auction_id
      and ar.id = pu.auction_registration_id
    where pu.tenant_id = $1
      and pu.status in ('uploaded', 'pending_review', 'rejected', 'resubmission_requested')
    order by pu.uploaded_at desc, pu.id
    limit 100
    `,
    [tenantContext.tenantId],
  );

  return result.rows.map(rowToStaffProofUpload);
}

export async function getStaffProofUpload(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  proofUploadId: string | null,
): Promise<StaffProofUpload> {
  const proof = await getStaffProofUploadRow(client, tenantContext, proofUploadId);

  return rowToStaffProofUpload(proof);
}

export async function createStaffProofViewUrl(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  proofUploadId: string | null,
): Promise<StaffProofViewUrl> {
  const row = await getStaffProofUploadRow(client, tenantContext, proofUploadId);
  const proof = rowToStaffProofUpload(row);
  const storageConfig = proofDocumentStorageConfig();
  const viewUrl = await proofViewUrl({
    bucketName: row.s3_bucket,
    expiresInSeconds: storageConfig.viewPresignSeconds,
    objectKey: row.s3_object_key,
  });

  await insertProofViewedAuditEvent(client, tenantContext, proof);

  return {
    expiresInSeconds: storageConfig.viewPresignSeconds,
    method: 'GET',
    proofUpload: proof,
    viewUrl,
  };
}

export async function reviewStaffDeposit(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  proofUploadId: string | null,
  input: StaffDepositReviewInput,
): Promise<StaffDepositReviewResult> {
  ensureCanReviewProofs(tenantContext);

  if (!proofUploadId) {
    throw new StaffProofUploadNotFoundError();
  }

  const target = await getStaffProofReviewTargetRow(client, tenantContext, proofUploadId);
  const beforeState = registrationState(target);
  const nextState = nextRegistrationState(input);
  const review = await insertDepositReview(client, tenantContext, target, input);

  await updateProofAndRegistration(client, target, input, nextState, tenantContext.userId);
  await insertDepositReviewedAuditEvent(
    client,
    tenantContext,
    target,
    input,
    beforeState,
    nextState,
  );

  if (input.decision === 'verified') {
    await insertDepositVerifiedAuditEvent(client, tenantContext, target, review, nextState);
  }

  return {
    depositReview: review,
    proofUpload: {
      ...rowToStaffProofUpload(target),
      depositStatus: nextState.depositStatus,
      proofStatus: nextState.proofStatus,
      status: nextState.proofUploadStatus,
    },
    registration: {
      auctionRegistrationId: target.auction_registration_id,
      depositStatus: nextState.depositStatus,
      proofStatus: nextState.proofStatus,
      verifiedDepositAmount: nextState.verifiedDepositAmount,
      verifiedDepositCurrency: nextState.verifiedDepositCurrency,
    },
  };
}

export function staffProofReviewErrorResponse(
  error: unknown,
  requestId: string,
): { body: ErrorResponse; statusCode: number } {
  if (
    error instanceof StaffProofReviewForbiddenError ||
    error instanceof StaffProofUploadNotFoundError ||
    error instanceof StaffDepositReviewInputError
  ) {
    return {
      body: errorResponse(error.code, requestId),
      statusCode: error.statusCode,
    };
  }

  return {
    body: errorResponse('staff_proof_review_error', requestId),
    statusCode: 500,
  };
}

export function staffProofUploadJson(proof: StaffProofUpload): JsonObject {
  return {
    proofUploadId: proof.proofUploadId,
    tenantId: proof.tenantId,
    auctionId: proof.auctionId,
    auctionTitle: proof.auctionTitle,
    auctionRegistrationId: proof.auctionRegistrationId,
    bidderProfileId: proof.bidderProfileId,
    bidderFirstName: proof.bidderFirstName,
    bidderLastName: proof.bidderLastName,
    bidderEmail: proof.bidderEmail,
    originalFilename: proof.originalFilename,
    mimeType: proof.mimeType,
    fileSizeBytes: proof.fileSizeBytes,
    checksumSha256: proof.checksumSha256,
    status: proof.status,
    proofStatus: proof.proofStatus,
    depositStatus: proof.depositStatus,
    uploadedByUserId: proof.uploadedByUserId,
    uploadedAt: proof.uploadedAt,
  };
}

export function staffProofViewUrlJson(viewUrl: StaffProofViewUrl): JsonObject {
  return {
    method: viewUrl.method,
    viewUrl: viewUrl.viewUrl,
    expiresInSeconds: viewUrl.expiresInSeconds,
    proofUpload: staffProofUploadJson(viewUrl.proofUpload),
  };
}

export function staffDepositReviewResultJson(result: StaffDepositReviewResult): JsonObject {
  return {
    depositReview: {
      depositReviewId: result.depositReview.depositReviewId,
      tenantId: result.depositReview.tenantId,
      auctionId: result.depositReview.auctionId,
      auctionRegistrationId: result.depositReview.auctionRegistrationId,
      bidderProfileId: result.depositReview.bidderProfileId,
      proofUploadId: result.depositReview.proofUploadId,
      decision: result.depositReview.decision,
      verifiedAmount: result.depositReview.verifiedAmount,
      verifiedCurrency: result.depositReview.verifiedCurrency,
      paymentReference: result.depositReview.paymentReference,
      paymentDate: result.depositReview.paymentDate,
      reviewNotes: result.depositReview.reviewNotes,
      reviewedByUserId: result.depositReview.reviewedByUserId,
      reviewedAt: result.depositReview.reviewedAt,
      createdAt: result.depositReview.createdAt,
    },
    proofUpload: staffProofUploadJson(result.proofUpload),
    registration: result.registration,
  };
}

async function getStaffProofUploadRow(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  proofUploadId: string | null,
): Promise<StaffProofUploadRow> {
  ensureCanReviewProofs(tenantContext);

  if (!proofUploadId) {
    throw new StaffProofUploadNotFoundError();
  }

  const result = await client.query<StaffProofUploadRow>(
    `
    select
      pu.id::text,
      pu.tenant_id::text,
      pu.auction_id::text,
      pu.auction_registration_id::text,
      pu.bidder_profile_id::text,
      pu.s3_bucket,
      pu.s3_object_key,
      pu.original_filename,
      pu.mime_type,
      pu.file_size_bytes::text,
      pu.checksum_sha256,
      pu.status,
      pu.uploaded_by_user_id::text,
      pu.uploaded_at,
      a.title as auction_title,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      bp.email::text as bidder_email,
      ar.proof_status,
      ar.deposit_status
    from proof_uploads pu
    join auctions a
      on a.tenant_id = pu.tenant_id
      and a.id = pu.auction_id
    join bidder_profiles bp
      on bp.tenant_id = pu.tenant_id
      and bp.id = pu.bidder_profile_id
    join auction_registrations ar
      on ar.tenant_id = pu.tenant_id
      and ar.auction_id = pu.auction_id
      and ar.id = pu.auction_registration_id
    where pu.tenant_id = $1
      and pu.id = $2
    `,
    [tenantContext.tenantId, proofUploadId],
  );

  if (result.rowCount !== 1) {
    throw new StaffProofUploadNotFoundError();
  }

  return result.rows[0];
}

async function getStaffProofReviewTargetRow(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  proofUploadId: string,
): Promise<ReviewTargetRow> {
  const result = await client.query<ReviewTargetRow>(
    `
    select
      pu.id::text,
      pu.tenant_id::text,
      pu.auction_id::text,
      pu.auction_registration_id::text,
      pu.bidder_profile_id::text,
      pu.s3_bucket,
      pu.s3_object_key,
      pu.original_filename,
      pu.mime_type,
      pu.file_size_bytes::text,
      pu.checksum_sha256,
      pu.status,
      pu.uploaded_by_user_id::text,
      pu.uploaded_at,
      a.title as auction_title,
      bp.first_name as bidder_first_name,
      bp.last_name as bidder_last_name,
      bp.email::text as bidder_email,
      ar.proof_status,
      ar.deposit_status,
      ar.proof_status as registration_proof_status,
      ar.deposit_status as registration_deposit_status,
      ar.verified_deposit_amount::text as registration_verified_deposit_amount,
      ar.verified_deposit_currency as registration_verified_deposit_currency
    from proof_uploads pu
    join auctions a
      on a.tenant_id = pu.tenant_id
      and a.id = pu.auction_id
    join bidder_profiles bp
      on bp.tenant_id = pu.tenant_id
      and bp.id = pu.bidder_profile_id
    join auction_registrations ar
      on ar.tenant_id = pu.tenant_id
      and ar.auction_id = pu.auction_id
      and ar.id = pu.auction_registration_id
    where pu.tenant_id = $1
      and pu.id = $2
    for update of pu, ar
    `,
    [tenantContext.tenantId, proofUploadId],
  );

  if (result.rowCount !== 1) {
    throw new StaffProofUploadNotFoundError();
  }

  return result.rows[0];
}

function ensureCanReviewProofs(tenantContext: StaffTenantContext): void {
  if (!allowedProofReviewRoles.has(tenantContext.role)) {
    throw new StaffProofReviewForbiddenError();
  }
}

async function proofViewUrl(options: {
  bucketName: string;
  expiresInSeconds: number;
  objectKey: string;
}): Promise<string> {
  if (isLocalOrTestEnvironment(appEnvironment())) {
    const url = new URL(`https://local-proof-view.auction-pro.test/${options.objectKey}`);
    url.searchParams.set('bucket', options.bucketName);
    url.searchParams.set('expires', String(options.expiresInSeconds));

    return url.toString();
  }

  const s3 = new S3Client({});
  const command = new GetObjectCommand({
    Bucket: options.bucketName,
    Key: options.objectKey,
  });

  return getSignedUrl(s3, command, { expiresIn: options.expiresInSeconds });
}

async function insertProofViewedAuditEvent(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  proof: StaffProofUpload,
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
      'staff_user',
      $5,
      'proof.viewed',
      $6::jsonb,
      $7
    )
    `,
    [
      proof.tenantId,
      proof.auctionId,
      proof.bidderProfileId,
      proof.auctionRegistrationId,
      tenantContext.userId,
      JSON.stringify({
        proof_upload_id: proof.proofUploadId,
        auction_id: proof.auctionId,
        auction_registration_id: proof.auctionRegistrationId,
        bidder_profile_id: proof.bidderProfileId,
      }),
      tenantContext.requestId,
    ],
  );
}

function nextRegistrationState(input: StaffDepositReviewInput): {
  depositStatus: string;
  proofStatus: string;
  proofUploadStatus: string;
  verifiedDepositAmount: string | null;
  verifiedDepositCurrency: string | null;
} {
  if (input.decision === 'verified') {
    return {
      depositStatus: 'verified',
      proofStatus: 'verified',
      proofUploadStatus: 'verified',
      verifiedDepositAmount: input.verifiedAmount,
      verifiedDepositCurrency: input.verifiedCurrency,
    };
  }

  return {
    depositStatus: input.decision,
    proofStatus: input.decision,
    proofUploadStatus: input.decision,
    verifiedDepositAmount: null,
    verifiedDepositCurrency: null,
  };
}

function registrationState(row: ReviewTargetRow): JsonObject {
  return {
    proof_upload_id: row.id,
    proof_upload_status: row.status,
    auction_id: row.auction_id,
    auction_registration_id: row.auction_registration_id,
    bidder_profile_id: row.bidder_profile_id,
    proof_status: row.registration_proof_status,
    deposit_status: row.registration_deposit_status,
    verified_deposit_amount: row.registration_verified_deposit_amount,
    verified_deposit_currency: row.registration_verified_deposit_currency,
  };
}

function nextStateJson(
  row: ReviewTargetRow,
  input: StaffDepositReviewInput,
  nextState: ReturnType<typeof nextRegistrationState>,
): JsonObject {
  return {
    proof_upload_id: row.id,
    proof_upload_status: nextState.proofUploadStatus,
    auction_id: row.auction_id,
    auction_registration_id: row.auction_registration_id,
    bidder_profile_id: row.bidder_profile_id,
    decision: input.decision,
    proof_status: nextState.proofStatus,
    deposit_status: nextState.depositStatus,
    verified_deposit_amount: nextState.verifiedDepositAmount,
    verified_deposit_currency: nextState.verifiedDepositCurrency,
  };
}

async function insertDepositReview(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  row: ReviewTargetRow,
  input: StaffDepositReviewInput,
): Promise<StaffDepositReview> {
  const result = await client.query<DepositReviewRow>(
    `
    insert into deposit_reviews (
      tenant_id,
      auction_id,
      auction_registration_id,
      bidder_profile_id,
      proof_upload_id,
      decision,
      verified_amount,
      verified_currency,
      payment_reference,
      payment_date,
      review_notes,
      reviewed_by_user_id
    )
    values ($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9, $10::date, $11, $12)
    returning
      id::text,
      tenant_id::text,
      auction_id::text,
      auction_registration_id::text,
      bidder_profile_id::text,
      proof_upload_id::text,
      decision,
      verified_amount::text,
      verified_currency,
      payment_reference,
      payment_date,
      review_notes,
      reviewed_by_user_id::text,
      reviewed_at,
      created_at
    `,
    [
      row.tenant_id,
      row.auction_id,
      row.auction_registration_id,
      row.bidder_profile_id,
      row.id,
      input.decision,
      input.verifiedAmount,
      input.verifiedCurrency,
      input.paymentReference,
      input.paymentDate,
      input.reason || input.reviewNotes,
      tenantContext.userId,
    ],
  );

  return rowToDepositReview(result.rows[0]);
}

async function updateProofAndRegistration(
  client: QueryClient,
  row: ReviewTargetRow,
  input: StaffDepositReviewInput,
  nextState: ReturnType<typeof nextRegistrationState>,
  staffUserId: string,
): Promise<void> {
  await client.query(
    `
    update proof_uploads
    set status = $1
    where tenant_id = $2
      and auction_id = $3
      and id = $4
    `,
    [nextState.proofUploadStatus, row.tenant_id, row.auction_id, row.id],
  );

  await client.query(
    `
    update auction_registrations
    set
      proof_status = $1,
      deposit_status = $2,
      verified_deposit_amount = $3::numeric,
      verified_deposit_currency = $4,
      reviewed_by_user_id = $5,
      reviewed_at = now(),
      updated_at = now()
    where tenant_id = $6
      and auction_id = $7
      and id = $8
      and bidder_profile_id = $9
    `,
    [
      nextState.proofStatus,
      nextState.depositStatus,
      input.decision === 'verified' ? nextState.verifiedDepositAmount : null,
      input.decision === 'verified' ? nextState.verifiedDepositCurrency : null,
      staffUserId,
      row.tenant_id,
      row.auction_id,
      row.auction_registration_id,
      row.bidder_profile_id,
    ],
  );
}

async function insertDepositReviewedAuditEvent(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  row: ReviewTargetRow,
  input: StaffDepositReviewInput,
  beforeState: JsonObject,
  nextState: ReturnType<typeof nextRegistrationState>,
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
      before_state,
      after_state,
      reason,
      request_id
    )
    values ($1, $2, $3, $4, 'staff_user', $5, 'proof.reviewed', $6::jsonb, $7::jsonb, $8, $9)
    `,
    [
      row.tenant_id,
      row.auction_id,
      row.bidder_profile_id,
      row.auction_registration_id,
      tenantContext.userId,
      JSON.stringify(beforeState),
      JSON.stringify(nextStateJson(row, input, nextState)),
      input.reason,
      tenantContext.requestId,
    ],
  );
}

async function insertDepositVerifiedAuditEvent(
  client: QueryClient,
  tenantContext: StaffTenantContext,
  row: ReviewTargetRow,
  review: StaffDepositReview,
  nextState: ReturnType<typeof nextRegistrationState>,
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
    values ($1, $2, $3, $4, 'staff_user', $5, 'deposit.verified', $6::jsonb, $7)
    `,
    [
      row.tenant_id,
      row.auction_id,
      row.bidder_profile_id,
      row.auction_registration_id,
      tenantContext.userId,
      JSON.stringify({
        proof_upload_id: row.id,
        deposit_review_id: review.depositReviewId,
        verified_deposit_amount: nextState.verifiedDepositAmount,
        verified_deposit_currency: nextState.verifiedDepositCurrency,
      }),
      tenantContext.requestId,
    ],
  );
}

function rowToStaffProofUpload(row: StaffProofUploadRow): StaffProofUpload {
  return {
    auctionId: row.auction_id,
    auctionRegistrationId: row.auction_registration_id,
    auctionTitle: row.auction_title,
    bidderEmail: row.bidder_email,
    bidderFirstName: row.bidder_first_name,
    bidderLastName: row.bidder_last_name,
    bidderProfileId: row.bidder_profile_id,
    checksumSha256: row.checksum_sha256,
    depositStatus: row.deposit_status,
    fileSizeBytes: row.file_size_bytes === null ? null : Number(row.file_size_bytes),
    mimeType: row.mime_type,
    originalFilename: row.original_filename,
    proofStatus: row.proof_status,
    proofUploadId: row.id,
    status: row.status,
    tenantId: row.tenant_id,
    uploadedAt: row.uploaded_at.toISOString(),
    uploadedByUserId: row.uploaded_by_user_id,
  };
}

function rowToDepositReview(row: DepositReviewRow): StaffDepositReview {
  return {
    auctionId: row.auction_id,
    auctionRegistrationId: row.auction_registration_id,
    bidderProfileId: row.bidder_profile_id,
    createdAt: row.created_at.toISOString(),
    decision: row.decision,
    depositReviewId: row.id,
    paymentDate: row.payment_date === null ? null : dateOnly(row.payment_date),
    paymentReference: row.payment_reference,
    proofUploadId: row.proof_upload_id,
    reviewNotes: row.review_notes,
    reviewedAt: row.reviewed_at.toISOString(),
    reviewedByUserId: row.reviewed_by_user_id,
    tenantId: row.tenant_id,
    verifiedAmount: row.verified_amount,
    verifiedCurrency: row.verified_currency,
  };
}

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}
