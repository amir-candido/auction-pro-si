import { randomUUID } from 'node:crypto';

import {
  appEnvironment,
  bidderCognitoConfig,
  createPollingController,
  isLocalOrTestEnvironment,
  type AppEnvironment,
  type PollingController,
} from '../../../packages/shared/src/index.ts';

type PublicCatalogueStatus = 'empty' | 'error' | 'loading' | 'not-found' | 'ready';
type BidderProofUploadStatus =
  | 'api-error'
  | 'loading'
  | 'no-proof-required'
  | 'not-authorized'
  | 'not-found'
  | 'pending-review'
  | 'proof-required'
  | 'rejected'
  | 'resubmission-requested'
  | 'upload-complete'
  | 'upload-in-progress'
  | 'upload-ready'
  | 'verified';
type BidderRegistrationShellStatus =
  | 'api-error'
  | 'loading'
  | 'not-authenticated'
  | 'not-found'
  | 'profile-needed'
  | 'registered'
  | 'registration-missing'
  | 'registration-pending'
  | 'terms-required';
type BidderReadinessShellStatus =
  | 'api-error'
  | 'awaiting-review'
  | 'blocked'
  | 'limit-reached'
  | 'limit-zero'
  | 'loading'
  | 'no-registration'
  | 'not-authorized'
  | 'not-found'
  | 'ready'
  | 'rejected'
  | 'unlimited';
type BidderBidFormShellStatus =
  | 'accepted'
  | 'api-error'
  | 'duplicate'
  | 'loading'
  | 'not-authenticated'
  | 'not-found'
  | 'not-ready'
  | 'not-registered'
  | 'outbid'
  | 'ready'
  | 'rejected'
  | 'submitting'
  | 'winning';
type BidderLotStatePollingStatus = 'error' | 'final' | 'loading' | 'ready' | 'retrying';
export type BidderBidLimitStatus =
  | 'at-limit'
  | 'below-limit'
  | 'limit-reached'
  | 'limit-reached-after-bid'
  | 'limit-zero'
  | 'unlimited'
  | 'unknown';

interface BidderWebFetchResponse {
  json(): Promise<unknown>;
  ok: boolean;
  status: number;
}

interface BidderWebFetch {
  (
    url: string,
    init: {
      body?: ArrayBuffer | Uint8Array | string;
      headers: Record<string, string>;
      method: 'GET' | 'POST' | 'PUT';
    },
  ): Promise<BidderWebFetchResponse>;
}

export interface BidderWebConfig {
  apiBaseUrl: string;
  appEnv: AppEnvironment;
  cognitoAppClientId?: string;
  cognitoHostedUiBaseUrl?: string;
  loginRedirectUri?: string;
  logoutRedirectUri?: string;
  publicHost?: string;
  webSocketUrl?: string;
}

export interface PublicTenantBranding {
  companyName: string;
  hostname: string;
  publicAccentColor: string | null;
  publicBrandColor: string | null;
  publicDisplayName: string;
  slug: string;
  tenantId: string;
}

export interface PublicAuction {
  auctionId: string;
  biddingClosesAt: string;
  biddingOpensAt: string;
  currency: string;
  description: string | null;
  publishedAt: string | null;
  status: 'published';
  timezone: string;
  title: string;
}

export interface PublicLot {
  auctionId: string;
  category: string | null;
  currentBidAmount: string | null;
  currentBidIncrement: string;
  description: string | null;
  effectiveCloseAt: string;
  lotId: string;
  lotNumber: string;
  minimumBidIncrement: string;
  nextRequiredBid: string;
  openingBidAmount: string;
  scheduledCloseAt: string;
  status: 'published';
  title: string;
}

export interface PublicCatalogueState {
  auctions: PublicAuction[];
  error?: string;
  requestId?: string;
  status: PublicCatalogueStatus;
  tenant?: PublicTenantBranding;
}

export interface PublicAuctionDetailState {
  auction?: PublicAuction;
  error?: string;
  lots: PublicLot[];
  requestId?: string;
  status: PublicCatalogueStatus;
  tenant?: PublicTenantBranding;
}

export interface PublicLotDetailState {
  auction?: PublicAuction;
  error?: string;
  lot?: PublicLot;
  requestId?: string;
  status: PublicCatalogueStatus;
  tenant?: PublicTenantBranding;
}

export interface BidderAddress {
  city?: string;
  country?: string;
  line1?: string;
  line2?: string;
  postalCode?: string;
  state?: string;
}

export interface BidderProfileCreateInput {
  address?: BidderAddress | null;
  country?: string | null;
  firstName: string;
  lastName: string;
  phone?: string | null;
}

export interface BidderProfile {
  address: BidderAddress | null;
  bidderProfileId: string;
  country: string | null;
  createdAt: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  status: 'active' | 'closed' | 'suspended';
  tenantId: string;
  updatedAt: string;
}

export interface BidderAuctionRegistration {
  acceptedTermsAt: string | null;
  auctionId: string;
  auctionRegistrationId: string;
  bidderProfileId: string;
  createdAt: string;
  depositStatus: string;
  proofStatus: string;
  readinessStatus: string;
  registrationStatus:
    'approved' | 'awaiting_deposit' | 'awaiting_review' | 'blocked' | 'pending' | 'rejected';
  tenantId: string;
  updatedAt: string;
}

export interface BidderProofFileMetadata {
  checksumSha256: string;
  fileSizeBytes: number;
  mimeType: string;
  originalFilename: string;
}

export interface BidderProofFileLike {
  name: string;
  size: number;
  type: string;
}

export interface BidderProofUploadRequest {
  expiresInSeconds: number;
  method: 'PUT';
  proofUploadReference: string;
  uploadUrl: string;
}

export interface BidderProofUpload {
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

export interface BidderReadinessBlocker {
  code: string;
  message: string;
}

export interface BidderReadinessSummary {
  auctionId: string;
  auctionRegistrationId: string;
  bidderProfileId: string;
  blockers: BidderReadinessBlocker[];
  counts: {
    currentLeadingLotCount: number;
    soldLotCount: number;
    totalWinningLotCount: number;
  };
  deposit: {
    status: string;
    verifiedAmount: string | null;
    verifiedCurrency: string | null;
  };
  limit: {
    isUnlimited: boolean;
    maxWinningLotLimit: number | null;
  };
  proof: {
    status: string;
  };
  readinessStatus: string;
  registrationStatus: string;
  tenantId: string;
  terms: {
    accepted: boolean;
    acceptedAt: string | null;
  };
}

export interface BidderWinningLotCount {
  currentLeadingLotCount: number;
  isLimitReached: boolean;
  isLimitUnlimited: boolean;
  maxWinningLotLimit: number | null;
  soldLotCount: number;
  totalWinningLotCount: number;
}

export type BidderBidMode = 'manual' | 'proxy';

export interface BidderSoftCloseResult {
  effectiveCloseAt: string;
  extended: boolean;
  extensionCount: number;
  previousEffectiveCloseAt: string;
}

export interface BidderTrailingCloseResult {
  effectiveCloseAt: string;
  enabled: boolean;
  extended: boolean;
  extensionCount: number | null;
  previousEffectiveCloseAt: string;
}

export interface AcceptedBidResult {
  acceptedAmount: string;
  auctionId: string;
  bidId: string;
  bidMode?: BidderBidMode;
  currency: string;
  currentBidAmount: string;
  isCurrentLeader: boolean;
  lotId: string;
  message: string;
  nextRequiredBidAmount: string;
  previousLeadingRegistrationChanged: boolean;
  requestId?: string;
  softClose?: BidderSoftCloseResult;
  trailingClose?: BidderTrailingCloseResult;
  status: 'accepted';
  winningLotCount?: BidderWinningLotCount;
}

export interface DuplicateBidResult {
  acceptedAmount?: string;
  auctionId: string;
  bidId?: string;
  bidMode?: BidderBidMode;
  currency?: string;
  currentBidAmount?: string;
  effectiveCloseAt?: string;
  isCurrentLeader?: boolean;
  lotId: string;
  message: string;
  nextRequiredBidAmount?: string;
  originalStatus: 'accepted' | 'rejected';
  previousLeadingRegistrationChanged?: boolean;
  reason?: string;
  requestId?: string;
  softClose?: BidderSoftCloseResult;
  trailingClose?: BidderTrailingCloseResult;
  status: 'duplicate';
  winningLotCount?: BidderWinningLotCount;
}

export interface RejectedBidResult {
  auctionId: string;
  bidMode?: BidderBidMode;
  currentBidAmount?: string;
  effectiveCloseAt?: string;
  lotId: string;
  message: string;
  nextRequiredBidAmount?: string;
  reason: string;
  requestId?: string;
  status: 'rejected';
  winningLotCount?: BidderWinningLotCount;
}

export interface BidderRegistrationShellState {
  error?: string;
  profile?: BidderProfile;
  registration?: BidderAuctionRegistration;
  requestId?: string;
  status: BidderRegistrationShellStatus;
}

export interface BidderProofUploadShellState {
  error?: string;
  profile?: BidderProfile;
  proofUpload?: BidderProofUpload;
  registration?: BidderAuctionRegistration;
  requestId?: string;
  status: BidderProofUploadStatus;
  uploadRequest?: BidderProofUploadRequest;
}

export interface BidderReadinessShellState {
  error?: string;
  readiness?: BidderReadinessSummary;
  requestId?: string;
  status: BidderReadinessShellStatus;
}

export interface BidderBidFormShellState {
  acceptedBid?: AcceptedBidResult;
  amount?: string;
  auction?: PublicAuction;
  bidMode: BidderBidMode;
  duplicateBid?: DuplicateBidResult;
  error?: string;
  lot?: PublicLot;
  lotState?: BidderLotState;
  nextRequiredBidAmount?: string;
  readiness?: BidderReadinessSummary;
  rejectedBid?: RejectedBidResult;
  requestId?: string;
  status: BidderBidFormShellStatus;
  tenant?: PublicTenantBranding;
}

export interface BidderLotState {
  auctionId: string;
  bidCount: number;
  bidderState?: {
    isCurrentLeader: boolean;
    limit: {
      isLimitReached: boolean;
      isLimitUnlimited: boolean;
      maxWinningLotLimit: number | null;
    };
    readinessStatus: string;
    registrationStatus: string;
    status: 'limit_reached' | 'not_eligible' | 'outbid' | 'winning';
    winningLotCount: {
      currentLeadingLotCount: number;
      soldLotCount: number;
      totalWinningLotCount: number;
    };
  };
  canAcceptBids: boolean;
  currentBidAmount: string | null;
  currentBidIncrement: string;
  currentLeader: {
    isAuthenticatedBidder?: boolean;
    isPresent: boolean;
  };
  displayStatus: string;
  effectiveCloseAt: string;
  lotId: string;
  message: string;
  nextRequiredBid: string;
  serverTime: string;
  storedStatus: string;
  trailingClose: {
    enabled: boolean;
    extensionCount: number;
    reason: 'accepted_bid_in_trailing_window' | 'not_extended';
  };
}

export interface BidderLotStatePollingShellState {
  error?: string;
  isStale: boolean;
  lastUpdatedAt?: string;
  lotState?: BidderLotState;
  requestId?: string;
  status: BidderLotStatePollingStatus;
}

export interface BidderLotStatePollingConfig {
  hiddenIntervalMs: number;
  visibleIntervalMs: number;
}

interface BidderVisibilitySource {
  addEventListener?: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener?: (type: 'visibilitychange', listener: () => void) => void;
  visibilityState: 'hidden' | 'visible';
}

export interface BidderLotStatePollerOptions {
  auctionId: string;
  bearerToken?: string;
  config: BidderWebConfig;
  fetchImpl?: BidderWebFetch;
  hiddenIntervalMs?: number;
  lotId: string;
  now?: () => Date;
  onState?: (state: BidderLotStatePollingShellState) => void;
  setTimeoutImpl?: (callback: () => void, delayMs: number) => unknown;
  clearTimeoutImpl?: (timer: unknown) => void;
  visibilitySource?: BidderVisibilitySource;
  visibleIntervalMs?: number;
}

export interface BidderLotStatePoller {
  getState(): BidderLotStatePollingShellState;
  handleVisibilityChange(): void;
  refreshNow(
    reason?:
      | 'bid-accepted'
      | 'manual'
      | 'poll'
      | 'start'
      | 'visibility'
      | 'websocket-connect'
      | 'websocket-hint',
  ): Promise<void>;
  setIntervals(intervals: BidderLotStatePollingConfig): void;
  start(): Promise<void>;
  stop(): void;
}

export const defaultBidderLotStatePollingConfig: BidderLotStatePollingConfig = {
  hiddenIntervalMs: 20000,
  visibleIntervalMs: 2000,
};

export const healthyBidderLotStatePollingConfig: BidderLotStatePollingConfig = {
  hiddenIntervalMs: 60000,
  visibleIntervalMs: 10000,
};

export interface BidderWebSocket {
  close(): void;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onopen: (() => void) | null;
  send(data: string): void;
}

export interface BidderWebSocketClientOptions {
  auctionId: string;
  bearerToken: string;
  config: BidderWebConfig;
  fetchImpl?: BidderWebFetch;
  lotId: string;
  poller: BidderLotStatePoller;
  random?: () => number;
  setTimeoutImpl?: (callback: () => void, delayMs: number) => unknown;
  clearTimeoutImpl?: (timer: unknown) => void;
  webSocketFactory?: (url: string, protocols: string[]) => BidderWebSocket;
}

export interface BidderWebSocketClient {
  getStatus(): 'connecting' | 'disabled' | 'fallback' | 'healthy' | 'stopped';
  start(): Promise<void>;
  stop(): void;
}

export function bidderWebConfigFromEnv(env: NodeJS.ProcessEnv = process.env): BidderWebConfig {
  const appEnv = appEnvironment(env);
  const localOrTest = isLocalOrTestEnvironment(appEnv);
  const apiBaseUrl = env.BIDDER_WEB_API_BASE_URL || (localOrTest ? 'http://127.0.0.1:3000' : '');

  if (!apiBaseUrl) {
    throw new Error(`BIDDER_WEB_API_BASE_URL is required for APP_ENV=${appEnv}.`);
  }

  const config: BidderWebConfig = {
    apiBaseUrl,
    appEnv,
    publicHost: env.BIDDER_WEB_PUBLIC_HOST,
  };

  if (env.BIDDER_WEB_LOGIN_REDIRECT_URI) {
    config.loginRedirectUri = env.BIDDER_WEB_LOGIN_REDIRECT_URI;
  }

  if (env.BIDDER_WEB_LOGOUT_REDIRECT_URI) {
    config.logoutRedirectUri = env.BIDDER_WEB_LOGOUT_REDIRECT_URI;
  }

  if (env.BIDDER_WEB_WEBSOCKET_URL) {
    config.webSocketUrl = env.BIDDER_WEB_WEBSOCKET_URL;
  }

  if (
    env.BIDDER_COGNITO_APP_CLIENT_ID &&
    env.BIDDER_COGNITO_ISSUER &&
    env.BIDDER_COGNITO_USER_POOL_ID
  ) {
    const cognito = bidderCognitoConfig(env);

    config.cognitoAppClientId = cognito.appClientId;
    config.cognitoHostedUiBaseUrl = cognito.hostedUiBaseUrl;
  }

  return config;
}

export function loadingPublicCatalogueState(): PublicCatalogueState {
  return { auctions: [], status: 'loading' };
}

export function emptyPublicCatalogueState(
  tenant: PublicTenantBranding,
  requestId?: string,
): PublicCatalogueState {
  return { auctions: [], requestId, status: 'empty', tenant };
}

export function readyPublicCatalogueState(
  tenant: PublicTenantBranding,
  auctions: PublicAuction[],
  requestId?: string,
): PublicCatalogueState {
  return { auctions, requestId, status: auctions.length > 0 ? 'ready' : 'empty', tenant };
}

export function notFoundPublicCatalogueState(
  error = 'not_found',
  requestId?: string,
): PublicCatalogueState {
  return { auctions: [], error, requestId, status: 'not-found' };
}

export function errorPublicCatalogueState(error: string, requestId?: string): PublicCatalogueState {
  return { auctions: [], error, requestId, status: 'error' };
}

export function loadingPublicAuctionDetailState(): PublicAuctionDetailState {
  return { lots: [], status: 'loading' };
}

export function readyPublicAuctionDetailState(
  tenant: PublicTenantBranding,
  auction: PublicAuction,
  lots: PublicLot[],
  requestId?: string,
): PublicAuctionDetailState {
  return { auction, lots, requestId, status: lots.length > 0 ? 'ready' : 'empty', tenant };
}

export function notFoundPublicAuctionDetailState(
  error = 'not_found',
  requestId?: string,
): PublicAuctionDetailState {
  return { error, lots: [], requestId, status: 'not-found' };
}

export function errorPublicAuctionDetailState(
  error: string,
  requestId?: string,
): PublicAuctionDetailState {
  return { error, lots: [], requestId, status: 'error' };
}

export function loadingPublicLotDetailState(): PublicLotDetailState {
  return { status: 'loading' };
}

export function readyPublicLotDetailState(
  tenant: PublicTenantBranding,
  auction: PublicAuction,
  lot: PublicLot,
  requestId?: string,
): PublicLotDetailState {
  return { auction, lot, requestId, status: 'ready', tenant };
}

export function notFoundPublicLotDetailState(
  error = 'not_found',
  requestId?: string,
): PublicLotDetailState {
  return { error, requestId, status: 'not-found' };
}

export function errorPublicLotDetailState(error: string, requestId?: string): PublicLotDetailState {
  return { error, requestId, status: 'error' };
}

export function loadingBidderRegistrationShellState(): BidderRegistrationShellState {
  return { status: 'loading' };
}

export function notAuthenticatedBidderRegistrationShellState(): BidderRegistrationShellState {
  return { status: 'not-authenticated' };
}

export function profileNeededBidderRegistrationShellState(
  requestId?: string,
): BidderRegistrationShellState {
  return { requestId, status: 'profile-needed' };
}

export function registrationMissingBidderRegistrationShellState(
  profile: BidderProfile,
  requestId?: string,
): BidderRegistrationShellState {
  return { profile, requestId, status: 'registration-missing' };
}

export function registrationPendingBidderRegistrationShellState(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  requestId?: string,
): BidderRegistrationShellState {
  return { profile, registration, requestId, status: 'registration-pending' };
}

export function termsRequiredBidderRegistrationShellState(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  requestId?: string,
): BidderRegistrationShellState {
  return { profile, registration, requestId, status: 'terms-required' };
}

export function registeredBidderRegistrationShellState(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  requestId?: string,
): BidderRegistrationShellState {
  return { profile, registration, requestId, status: 'registered' };
}

export function notFoundBidderRegistrationShellState(
  error = 'not_found',
  requestId?: string,
): BidderRegistrationShellState {
  return { error, requestId, status: 'not-found' };
}

export function apiErrorBidderRegistrationShellState(
  error: string,
  requestId?: string,
): BidderRegistrationShellState {
  return { error, requestId, status: 'api-error' };
}

export function loadingBidderProofUploadShellState(): BidderProofUploadShellState {
  return { status: 'loading' };
}

export function notAuthorizedBidderProofUploadShellState(): BidderProofUploadShellState {
  return { status: 'not-authorized' };
}

export function notFoundBidderProofUploadShellState(
  error = 'not_found',
  requestId?: string,
): BidderProofUploadShellState {
  return { error, requestId, status: 'not-found' };
}

export function apiErrorBidderProofUploadShellState(
  error: string,
  requestId?: string,
): BidderProofUploadShellState {
  return { error, requestId, status: 'api-error' };
}

export function loadingBidderReadinessShellState(): BidderReadinessShellState {
  return { status: 'loading' };
}

export function loadingBidderBidFormShellState(): BidderBidFormShellState {
  return { bidMode: 'manual', status: 'loading' };
}

export function loadingBidderLotStatePollingShellState(): BidderLotStatePollingShellState {
  return { isStale: false, status: 'loading' };
}

export function readyBidderLotStatePollingShellState(
  lotState: BidderLotState,
  requestId?: string,
  updatedAt: Date = new Date(),
): BidderLotStatePollingShellState {
  return {
    isStale: false,
    lastUpdatedAt: updatedAt.toISOString(),
    lotState,
    requestId,
    status: isFinalLotState(lotState) ? 'final' : 'ready',
  };
}

export function retryingBidderLotStatePollingShellState(
  previous: BidderLotStatePollingShellState,
  error: string,
  requestId?: string,
): BidderLotStatePollingShellState {
  return {
    ...previous,
    error,
    isStale: !!previous.lotState,
    requestId: requestId || previous.requestId,
    status: previous.lotState ? 'retrying' : 'error',
  };
}

export function errorBidderLotStatePollingShellState(
  error: string,
  requestId?: string,
): BidderLotStatePollingShellState {
  return {
    error,
    isStale: false,
    requestId,
    status: 'error',
  };
}

export function notAuthorizedBidderReadinessShellState(): BidderReadinessShellState {
  return { status: 'not-authorized' };
}

export function notAuthenticatedBidderBidFormShellState(): BidderBidFormShellState {
  return { bidMode: 'manual', status: 'not-authenticated' };
}

export function noRegistrationBidderReadinessShellState(
  error = 'auction_registration_not_found',
  requestId?: string,
): BidderReadinessShellState {
  return { error, requestId, status: 'no-registration' };
}

export function notFoundBidderReadinessShellState(
  error = 'not_found',
  requestId?: string,
): BidderReadinessShellState {
  return { error, requestId, status: 'not-found' };
}

export function notFoundBidderBidFormShellState(
  error = 'not_found',
  requestId?: string,
): BidderBidFormShellState {
  return { bidMode: 'manual', error, requestId, status: 'not-found' };
}

export function apiErrorBidderReadinessShellState(
  error: string,
  requestId?: string,
): BidderReadinessShellState {
  return { error, requestId, status: 'api-error' };
}

export function apiErrorBidderBidFormShellState(
  error: string,
  requestId?: string,
): BidderBidFormShellState {
  return { bidMode: 'manual', error, requestId, status: 'api-error' };
}

export function notRegisteredBidderBidFormShellState(
  tenant: PublicTenantBranding,
  auction: PublicAuction,
  lot: PublicLot,
  error = 'auction_registration_not_found',
  requestId?: string,
): BidderBidFormShellState {
  return {
    auction,
    bidMode: 'manual',
    error,
    lot,
    nextRequiredBidAmount: nextRequiredBidAmountForLot(lot),
    requestId,
    status: 'not-registered',
    tenant,
  };
}

export function readyBidderBidFormShellState(
  tenant: PublicTenantBranding,
  auction: PublicAuction,
  lot: PublicLot,
  readiness: BidderReadinessSummary,
  requestId?: string,
): BidderBidFormShellState {
  return {
    auction,
    bidMode: 'manual',
    lot,
    nextRequiredBidAmount: nextRequiredBidAmountForLot(lot),
    readiness,
    requestId,
    status: 'ready',
    tenant,
  };
}

export function notReadyBidderBidFormShellState(
  tenant: PublicTenantBranding,
  auction: PublicAuction,
  lot: PublicLot,
  readiness: BidderReadinessSummary,
  requestId?: string,
): BidderBidFormShellState {
  return {
    auction,
    bidMode: 'manual',
    lot,
    nextRequiredBidAmount: nextRequiredBidAmountForLot(lot),
    readiness,
    requestId,
    status: 'not-ready',
    tenant,
  };
}

export function submittingBidderBidFormShellState(
  state: BidderBidFormShellState,
  amount: string,
): BidderBidFormShellState {
  return { ...state, amount, status: 'submitting' };
}

export function withBidModeBidderBidFormShellState(
  state: BidderBidFormShellState,
  bidMode: BidderBidMode,
): BidderBidFormShellState {
  return { ...state, bidMode };
}

export function acceptedBidderBidFormShellState(
  state: BidderBidFormShellState,
  lot: PublicLot,
  acceptedBid: AcceptedBidResult,
): BidderBidFormShellState {
  const effectiveLot = lotFromTrailingClose(
    lotFromSoftClose(lot, acceptedBid.softClose),
    acceptedBid.trailingClose,
  );

  return {
    ...state,
    acceptedBid,
    amount: acceptedBid.nextRequiredBidAmount,
    bidMode: acceptedBid.bidMode || state.bidMode,
    lot: effectiveLot,
    nextRequiredBidAmount: acceptedBid.nextRequiredBidAmount,
    duplicateBid: undefined,
    rejectedBid: undefined,
    requestId: acceptedBid.requestId || state.requestId,
    status: acceptedBid.isCurrentLeader ? 'winning' : 'accepted',
  };
}

export function outbidBidderBidFormShellState(
  state: BidderBidFormShellState,
  lot: PublicLot,
  requestId?: string,
): BidderBidFormShellState {
  return {
    ...state,
    amount: nextRequiredBidAmountForLot(lot),
    lot,
    nextRequiredBidAmount: nextRequiredBidAmountForLot(lot),
    requestId: requestId || state.requestId,
    status: 'outbid',
  };
}

export function duplicateBidderBidFormShellState(
  state: BidderBidFormShellState,
  lot: PublicLot,
  duplicateBid: DuplicateBidResult,
): BidderBidFormShellState {
  const effectiveLot = lotFromTrailingClose(
    lotFromSoftClose(lot, duplicateBid.softClose),
    duplicateBid.trailingClose,
  );

  return {
    ...state,
    acceptedBid: undefined,
    amount: duplicateBid.nextRequiredBidAmount || state.amount,
    bidMode: duplicateBid.bidMode || state.bidMode,
    duplicateBid,
    lot: effectiveLot,
    nextRequiredBidAmount: duplicateBid.nextRequiredBidAmount || state.nextRequiredBidAmount,
    rejectedBid: undefined,
    requestId: duplicateBid.requestId || state.requestId,
    status: 'duplicate',
  };
}

export function rejectedBidderBidFormShellState(
  state: BidderBidFormShellState,
  lot: PublicLot,
  rejectedBid: RejectedBidResult,
): BidderBidFormShellState {
  return {
    ...state,
    acceptedBid: undefined,
    amount: rejectedBid.nextRequiredBidAmount || state.amount,
    bidMode: rejectedBid.bidMode || state.bidMode,
    duplicateBid: undefined,
    lot,
    nextRequiredBidAmount: rejectedBid.nextRequiredBidAmount || state.nextRequiredBidAmount,
    rejectedBid,
    requestId: rejectedBid.requestId || state.requestId,
    status: 'rejected',
  };
}

export function refreshedBidderBidFormShellState(
  state: BidderBidFormShellState,
  lot: PublicLot,
  requestId?: string,
): BidderBidFormShellState {
  if (
    (state.status === 'winning' || state.status === 'accepted') &&
    state.acceptedBid?.isCurrentLeader &&
    lot.currentBidAmount &&
    moneyToMinorUnits(lot.currentBidAmount) > moneyToMinorUnits(state.acceptedBid.currentBidAmount)
  ) {
    return outbidBidderBidFormShellState(state, lot, requestId);
  }

  return {
    ...state,
    amount: state.amount || nextRequiredBidAmountForLot(lot),
    lot,
    nextRequiredBidAmount: nextRequiredBidAmountForLot(lot),
    requestId: requestId || state.requestId,
  };
}

export function bidderReadinessShellStateFromSummary(
  readiness: BidderReadinessSummary,
  requestId?: string,
): BidderReadinessShellState {
  const blockerCodes = new Set(readiness.blockers.map((blocker) => blocker.code));
  const base = { readiness, requestId };

  if (readiness.limit.isUnlimited && readiness.readinessStatus === 'ready') {
    return { ...base, status: 'unlimited' };
  }

  if (blockerCodes.has('limit_zero')) {
    return { ...base, status: 'limit-zero' };
  }

  if (blockerCodes.has('limit_reached') || readiness.readinessStatus === 'limit_reached') {
    return { ...base, status: 'limit-reached' };
  }

  if (
    blockerCodes.has('manual_blocked') ||
    readiness.registrationStatus === 'blocked' ||
    readiness.readinessStatus === 'blocked'
  ) {
    return { ...base, status: 'blocked' };
  }

  if (
    blockerCodes.has('registration_rejected') ||
    readiness.registrationStatus === 'rejected' ||
    readiness.readinessStatus === 'rejected'
  ) {
    return { ...base, status: 'rejected' };
  }

  if (readiness.readinessStatus === 'ready') {
    return { ...base, status: 'ready' };
  }

  return { ...base, status: 'awaiting-review' };
}

export function bidderProofUploadShellStateFromRegistration(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  requestId?: string,
): BidderProofUploadShellState {
  const base = { profile, registration, requestId };

  if (
    registration.proofStatus === 'not_required' ||
    registration.depositStatus === 'not_required'
  ) {
    return { ...base, status: 'no-proof-required' };
  }

  if (registration.proofStatus === 'verified' || registration.depositStatus === 'verified') {
    return { ...base, status: 'verified' };
  }

  if (
    registration.proofStatus === 'pending_review' ||
    registration.depositStatus === 'pending_review' ||
    registration.proofStatus === 'uploaded' ||
    registration.depositStatus === 'proof_uploaded'
  ) {
    return { ...base, status: 'pending-review' };
  }

  if (registration.proofStatus === 'rejected' || registration.depositStatus === 'rejected') {
    return { ...base, status: 'rejected' };
  }

  if (
    registration.proofStatus === 'resubmission_requested' ||
    registration.depositStatus === 'resubmission_requested'
  ) {
    return { ...base, status: 'resubmission-requested' };
  }

  return { ...base, status: 'proof-required' };
}

export function uploadReadyBidderProofUploadShellState(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  uploadRequest: BidderProofUploadRequest,
  requestId?: string,
): BidderProofUploadShellState {
  return { profile, registration, requestId, status: 'upload-ready', uploadRequest };
}

export function uploadInProgressBidderProofUploadShellState(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  requestId?: string,
): BidderProofUploadShellState {
  return { profile, registration, requestId, status: 'upload-in-progress' };
}

export function uploadCompleteBidderProofUploadShellState(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  proofUpload: BidderProofUpload,
  requestId?: string,
): BidderProofUploadShellState {
  return { profile, proofUpload, registration, requestId, status: 'upload-complete' };
}

export function proofMetadataFromFile(
  file: BidderProofFileLike,
  checksumSha256: string,
): BidderProofFileMetadata {
  const input = {
    checksumSha256,
    fileSizeBytes: file.size,
    mimeType: file.type,
    originalFilename: file.name,
  };
  const validationError = validateProofFileMetadata(input);

  if (validationError) {
    throw new Error(validationError);
  }

  return input;
}

export function validateProofFileMetadata(input: BidderProofFileMetadata): string | null {
  if (!input.originalFilename.trim() || hasUnsafeProofFilenameCharacter(input.originalFilename)) {
    return 'invalid_proof_filename';
  }

  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(input.mimeType)) {
    return 'invalid_proof_mime_type';
  }

  if (!Number.isInteger(input.fileSizeBytes) || input.fileSizeBytes < 1) {
    return 'invalid_proof_file_size';
  }

  if (input.fileSizeBytes > 10 * 1024 * 1024) {
    return 'proof_file_too_large';
  }

  if (!/^[a-f0-9]{64}$/.test(input.checksumSha256)) {
    return 'invalid_proof_checksum';
  }

  return null;
}

function hasUnsafeProofFilenameCharacter(value: string): boolean {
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

export async function loadPublicTenant(
  config: BidderWebConfig,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<PublicTenantBranding> {
  const response = await getJson(config, '/public/tenant', fetchImpl);

  return parseTenantResponse(response).tenant;
}

export async function loadPublicAuctions(
  config: BidderWebConfig,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ auctions: PublicAuction[]; requestId?: string }> {
  const response = await getJson(config, '/public/auctions', fetchImpl);

  return parseAuctionsResponse(response);
}

export async function loadPublicAuction(
  config: BidderWebConfig,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ auction: PublicAuction; requestId?: string }> {
  const response = await getJson(
    config,
    `/public/auctions/${encodeURIComponent(auctionId)}`,
    fetchImpl,
  );

  return parseAuctionResponse(response);
}

export async function loadPublicLots(
  config: BidderWebConfig,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ lots: PublicLot[]; requestId?: string }> {
  const response = await getJson(
    config,
    `/public/auctions/${encodeURIComponent(auctionId)}/lots`,
    fetchImpl,
  );

  return parseLotsResponse(response);
}

export async function loadPublicLot(
  config: BidderWebConfig,
  auctionId: string,
  lotId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ lot: PublicLot; requestId?: string }> {
  const response = await getJson(
    config,
    `/public/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}`,
    fetchImpl,
  );

  return parseLotResponse(response);
}

export async function loadPublicCatalogueState(
  config: BidderWebConfig,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<PublicCatalogueState> {
  try {
    const tenant = await loadPublicTenant(config, fetchImpl);
    const { auctions, requestId } = await loadPublicAuctions(config, fetchImpl);

    return readyPublicCatalogueState(tenant, auctions, requestId);
  } catch (error) {
    return stateFromPublicError(error, errorPublicCatalogueState, notFoundPublicCatalogueState);
  }
}

export async function loadPublicAuctionDetailState(
  config: BidderWebConfig,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<PublicAuctionDetailState> {
  try {
    const tenant = await loadPublicTenant(config, fetchImpl);
    const { auction } = await loadPublicAuction(config, auctionId, fetchImpl);
    const { lots, requestId } = await loadPublicLots(config, auctionId, fetchImpl);

    return readyPublicAuctionDetailState(tenant, auction, lots, requestId);
  } catch (error) {
    return stateFromPublicError(
      error,
      errorPublicAuctionDetailState,
      notFoundPublicAuctionDetailState,
    );
  }
}

export async function loadPublicLotDetailState(
  config: BidderWebConfig,
  auctionId: string,
  lotId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<PublicLotDetailState> {
  try {
    const tenant = await loadPublicTenant(config, fetchImpl);
    const { auction } = await loadPublicAuction(config, auctionId, fetchImpl);
    const { lot, requestId } = await loadPublicLot(config, auctionId, lotId, fetchImpl);

    return readyPublicLotDetailState(tenant, auction, lot, requestId);
  } catch (error) {
    return stateFromPublicError(error, errorPublicLotDetailState, notFoundPublicLotDetailState);
  }
}

export async function loadBidderProfile(
  config: BidderWebConfig,
  bearerToken: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ profile: BidderProfile; requestId?: string }> {
  const response = await bidderJson(config, '/bidder/profile', bearerToken, fetchImpl, 'GET');

  return parseBidderProfileResponse(response);
}

export async function createBidderProfile(
  config: BidderWebConfig,
  bearerToken: string,
  input: BidderProfileCreateInput,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ profile: BidderProfile; requestId?: string }> {
  const response = await bidderJson(config, '/bidder/profile', bearerToken, fetchImpl, 'POST', {
    address: input.address ?? null,
    country: input.country ?? null,
    first_name: input.firstName,
    last_name: input.lastName,
    phone: input.phone ?? null,
  });

  return parseBidderProfileResponse(response);
}

export async function loadBidderAuctionRegistration(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ registration: BidderAuctionRegistration; requestId?: string }> {
  const response = await bidderJson(
    config,
    `/auctions/${encodeURIComponent(auctionId)}/registration`,
    bearerToken,
    fetchImpl,
    'GET',
  );

  return parseBidderAuctionRegistrationResponse(response);
}

export async function createBidderAuctionRegistration(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ registration: BidderAuctionRegistration; requestId?: string }> {
  const response = await bidderJson(
    config,
    `/auctions/${encodeURIComponent(auctionId)}/registration`,
    bearerToken,
    fetchImpl,
    'POST',
  );

  return parseBidderAuctionRegistrationResponse(response);
}

export async function acceptBidderAuctionRegistrationTerms(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ registration: BidderAuctionRegistration; requestId?: string }> {
  const response = await bidderJson(
    config,
    `/auctions/${encodeURIComponent(auctionId)}/registration/accept-terms`,
    bearerToken,
    fetchImpl,
    'POST',
  );

  return parseBidderAuctionRegistrationResponse(response);
}

export async function requestBidderProofUploadUrl(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  metadata: BidderProofFileMetadata,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ requestId?: string; upload: BidderProofUploadRequest }> {
  const validationError = validateProofFileMetadata(metadata);

  if (validationError) {
    throw new Error(validationError);
  }

  const response = await bidderJson(
    config,
    `/auctions/${encodeURIComponent(auctionId)}/registration/proof-upload-url`,
    bearerToken,
    fetchImpl,
    'POST',
    proofMetadataRequestBody(metadata),
  );

  return parseProofUploadRequestResponse(response);
}

export async function uploadProofFileBytes(
  uploadRequest: BidderProofUploadRequest,
  fileBytes: ArrayBuffer | Uint8Array | string,
  mimeType: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
  checksumSha256?: string,
): Promise<void> {
  if (uploadRequest.method !== 'PUT') {
    throw new Error('invalid_proof_upload_method');
  }

  if (!checksumSha256 || !/^[a-f0-9]{64}$/.test(checksumSha256)) {
    throw new Error('invalid_proof_checksum');
  }

  const response = await fetchImpl(uploadRequest.uploadUrl, {
    body: fileBytes,
    headers: {
      'content-type': mimeType,
      'x-amz-checksum-sha256': checksumSha256HexToBase64(checksumSha256),
    },
    method: 'PUT',
  });

  if (!response.ok) {
    throw new Error('proof_upload_failed');
  }
}

export async function completeBidderProofUpload(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  metadata: BidderProofFileMetadata,
  proofUploadReference: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ proofUpload: BidderProofUpload; requestId?: string }> {
  const validationError = validateProofFileMetadata(metadata);

  if (validationError) {
    throw new Error(validationError);
  }

  const response = await bidderJson(
    config,
    `/auctions/${encodeURIComponent(auctionId)}/registration/proof-upload-complete`,
    bearerToken,
    fetchImpl,
    'POST',
    {
      proof_upload_reference: proofUploadReference,
    },
  );

  return parseProofUploadCompletionResponse(response);
}

function checksumSha256HexToBase64(checksumSha256: string): string {
  let binary = '';

  for (let index = 0; index < checksumSha256.length; index += 2) {
    binary += String.fromCharCode(Number.parseInt(checksumSha256.slice(index, index + 2), 16));
  }

  return btoa(binary);
}

export async function loadBidderReadiness(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ readiness: BidderReadinessSummary; requestId?: string }> {
  const response = await bidderJson(
    config,
    `/auctions/${encodeURIComponent(auctionId)}/registration/readiness`,
    bearerToken,
    fetchImpl,
    'GET',
  );

  return parseBidderReadinessResponse(response);
}

export async function loadBidderReadinessShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderReadinessShellState> {
  if (!bearerToken.trim()) {
    return notAuthorizedBidderReadinessShellState();
  }

  try {
    const { readiness, requestId } = await loadBidderReadiness(
      config,
      bearerToken,
      auctionId,
      fetchImpl,
    );

    return bidderReadinessShellStateFromSummary(readiness, requestId);
  } catch (error) {
    return stateFromReadinessError(error);
  }
}

export async function loadBidderBidFormShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  lotId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderBidFormShellState> {
  if (!bearerToken.trim()) {
    return notAuthenticatedBidderBidFormShellState();
  }

  try {
    const tenant = await loadPublicTenant(config, fetchImpl);
    const { auction } = await loadPublicAuction(config, auctionId, fetchImpl);
    const { lot } = await loadPublicLot(config, auctionId, lotId, fetchImpl);

    try {
      const { readiness, requestId } = await loadBidderReadiness(
        config,
        bearerToken,
        auctionId,
        fetchImpl,
      );

      if (readiness.readinessStatus === 'ready') {
        return readyBidderBidFormShellState(tenant, auction, lot, readiness, requestId);
      }

      return notReadyBidderBidFormShellState(tenant, auction, lot, readiness, requestId);
    } catch (error) {
      if (error instanceof BidderApiError && error.message === 'auction_registration_not_found') {
        return notRegisteredBidderBidFormShellState(
          tenant,
          auction,
          lot,
          error.message,
          error.requestId,
        );
      }

      throw error;
    }
  } catch (error) {
    return stateFromBidFormError(error);
  }
}

export async function submitBidderBidFormShellState(
  config: BidderWebConfig,
  bearerToken: string,
  state: BidderBidFormShellState,
  amount: string,
  idempotencyKey: string = randomUUID(),
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderBidFormShellState> {
  if (!bearerToken.trim()) {
    return notAuthenticatedBidderBidFormShellState();
  }

  if (isBidSubmitDisabled(state)) {
    return state;
  }

  const auction = requireAuction(state.auction);
  const lot = requireLot(state.lot);

  try {
    const result = await placeBidFromBidderWeb(
      config,
      bearerToken,
      auction.auctionId,
      lot.lotId,
      amount,
      state.bidMode,
      idempotencyKey,
      fetchImpl,
    );

    if (result.status === 'duplicate') {
      const refreshed = await loadPublicLot(config, auction.auctionId, lot.lotId, fetchImpl);

      return duplicateBidderBidFormShellState(
        state,
        lotFromBidResult(refreshed.lot, result),
        result,
      );
    }

    if (result.status === 'rejected') {
      if (result.reason === 'BIDDER_NOT_LOGGED_IN') {
        return notAuthenticatedBidderBidFormShellState();
      }

      if (result.reason === 'BIDDER_NOT_REGISTERED') {
        return state.tenant
          ? notRegisteredBidderBidFormShellState(
              state.tenant,
              auction,
              lot,
              result.reason,
              result.requestId,
            )
          : rejectedBidderBidFormShellState(state, lotFromBidResult(lot, result), result);
      }

      const refreshed = await loadPublicLot(config, auction.auctionId, lot.lotId, fetchImpl);
      const readiness = isLimitBidRejection(result)
        ? await loadBidderReadiness(config, bearerToken, auction.auctionId, fetchImpl)
        : undefined;

      return rejectedBidderBidFormShellState(
        readiness ? { ...state, readiness: readiness.readiness } : state,
        lotFromBidResult(refreshed.lot, result),
        result,
      );
    }

    const refreshed = await loadPublicLot(config, auction.auctionId, lot.lotId, fetchImpl);
    const readiness = await loadBidderReadiness(config, bearerToken, auction.auctionId, fetchImpl);

    return acceptedBidderBidFormShellState(
      { ...state, readiness: readiness.readiness },
      refreshed.lot,
      result,
    );
  } catch (error) {
    return stateFromBidFormError(error, state);
  }
}

export async function refreshBidderBidFormShellState(
  config: BidderWebConfig,
  state: BidderBidFormShellState,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
  bearerToken = '',
): Promise<BidderBidFormShellState> {
  const auction = requireAuction(state.auction);
  const lot = requireLot(state.lot);

  try {
    const refreshed = await loadPublicLot(config, auction.auctionId, lot.lotId, fetchImpl);
    const readiness = bearerToken.trim()
      ? await loadBidderReadiness(config, bearerToken, auction.auctionId, fetchImpl)
      : undefined;

    return refreshedBidderBidFormShellState(
      readiness ? { ...state, readiness: readiness.readiness } : state,
      refreshed.lot,
      readiness?.requestId || refreshed.requestId,
    );
  } catch (error) {
    return stateFromBidFormError(error, state);
  }
}

export async function loadBidderLotState(
  config: BidderWebConfig,
  auctionId: string,
  lotId: string,
  bearerToken = '',
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ lotState: BidderLotState; requestId?: string }> {
  const path = `/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/state`;
  const response = bearerToken.trim()
    ? await bidderJson(config, path, bearerToken, fetchImpl, 'GET')
    : await getJson(config, path, fetchImpl);

  return parseLotStateResponse(response);
}

export function createBidderLotStatePoller(
  options: BidderLotStatePollerOptions,
): BidderLotStatePoller {
  const fetchImpl = options.fetchImpl || (fetch as unknown as BidderWebFetch);
  const now = options.now || (() => new Date());
  const visibleIntervalMs =
    options.visibleIntervalMs ?? defaultBidderLotStatePollingConfig.visibleIntervalMs;
  const hiddenIntervalMs =
    options.hiddenIntervalMs ?? defaultBidderLotStatePollingConfig.hiddenIntervalMs;
  const controller: PollingController<
    BidderLotStatePollingShellState,
    | 'bid-accepted'
    | 'manual'
    | 'poll'
    | 'start'
    | 'visibility'
    | 'websocket-connect'
    | 'websocket-hint'
  > = createPollingController({
    clearTimeoutImpl: options.clearTimeoutImpl,
    hiddenIntervalMs,
    initialState: loadingBidderLotStatePollingShellState(),
    isErrorState: (state) => state.status === 'error' || state.status === 'retrying',
    isFinalState: (state) => !!state.lotState && isFinalLotState(state.lotState),
    async load() {
      try {
        const { lotState, requestId } = await loadBidderLotState(
          options.config,
          options.auctionId,
          options.lotId,
          options.bearerToken || '',
          fetchImpl,
        );

        return readyBidderLotStatePollingShellState(lotState, requestId, now());
      } catch (error) {
        const requestId =
          error instanceof PublicApiError || error instanceof BidderApiError
            ? error.requestId
            : undefined;
        const message = error instanceof Error ? error.message : 'lot_state_polling_error';
        const state = controller.getState();

        return state.lotState
          ? retryingBidderLotStatePollingShellState(state, message, requestId)
          : errorBidderLotStatePollingShellState(message, requestId);
      }
    },
    onState: options.onState,
    setTimeoutImpl: options.setTimeoutImpl,
    visibilitySource: options.visibilitySource,
    visibleIntervalMs,
  });

  return controller;
}

/**
 * Progressive WebSocket refresh hints for an authenticated bidder lot view.
 * The socket never changes local auction state: every connect, reconnect, and valid hint refreshes
 * the canonical HTTP endpoint through the existing poller.
 */
export function createBidderLotStateWebSocketClient(
  options: BidderWebSocketClientOptions,
): BidderWebSocketClient {
  const setTimer = options.setTimeoutImpl || ((callback, delayMs) => setTimeout(callback, delayMs));
  const clearTimer =
    options.clearTimeoutImpl || ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const random = options.random || Math.random;
  const factory = options.webSocketFactory || browserWebSocketFactory();
  let socket: BidderWebSocket | undefined;
  let reconnectTimer: unknown;
  let hintTimer: unknown;
  let reconnectAttempt = 0;
  let stopped = true;
  let status: ReturnType<BidderWebSocketClient['getStatus']> = 'stopped';

  const useFallbackPolling = () => {
    options.poller.setIntervals(defaultBidderLotStatePollingConfig);
  };

  const clearReconnect = () => {
    if (reconnectTimer !== undefined) {
      clearTimer(reconnectTimer);
      reconnectTimer = undefined;
    }
  };

  const scheduleReconnect = () => {
    if (stopped || !factory || !options.config.webSocketUrl) return;
    clearReconnect();
    const cappedAttempt = Math.min(reconnectAttempt++, 6);
    const baseDelayMs = Math.min(30_000, 1_000 * 2 ** cappedAttempt);
    const delayMs = Math.round(baseDelayMs * (0.5 + random()));
    reconnectTimer = setTimer(() => {
      reconnectTimer = undefined;
      void connect();
    }, delayMs);
  };

  const failSocket = () => {
    if (stopped || status === 'fallback') return;
    status = 'fallback';
    socket = undefined;
    useFallbackPolling();
    scheduleReconnect();
  };

  const scheduleHintRefresh = () => {
    if (hintTimer !== undefined || stopped) return;
    hintTimer = setTimer(() => {
      hintTimer = undefined;
      void options.poller.refreshNow('websocket-hint');
    }, 2_000);
  };

  const isRefreshHintForActiveLot = (data: unknown): boolean => {
    if (typeof data !== 'string') return false;
    try {
      const event = JSON.parse(data) as Record<string, unknown>;
      return (
        typeof event.event_id === 'string' &&
        typeof event.type === 'string' &&
        event.auction_id === options.auctionId &&
        event.lot_id === options.lotId
      );
    } catch {
      return false;
    }
  };

  const connect = async (): Promise<void> => {
    if (stopped || !factory || !options.config.webSocketUrl || !options.bearerToken.trim()) return;
    status = 'connecting';
    try {
      const ticket = await requestBidderWebSocketTicket(
        options.config,
        options.auctionId,
        options.bearerToken,
        options.fetchImpl || (fetch as unknown as BidderWebFetch),
      );
      if (stopped) return;
      // A browser can set Sec-WebSocket-Protocol but cannot set arbitrary request headers.
      // The opaque ticket is short lived and is never placed in a URL or application message.
      const nextSocket = factory(options.config.webSocketUrl, [ticket.ticket]);
      socket = nextSocket;
      nextSocket.onopen = () => {
        if (stopped || socket !== nextSocket) return;
        reconnectAttempt = 0;
        status = 'healthy';
        options.poller.setIntervals(healthyBidderLotStatePollingConfig);
        nextSocket.send(
          JSON.stringify({
            action: 'subscribe',
            auction_id: options.auctionId,
            channel: 'lot',
            lot_id: options.lotId,
          }),
        );
        void options.poller.refreshNow('websocket-connect');
      };
      nextSocket.onmessage = (event) => {
        if (socket === nextSocket && isRefreshHintForActiveLot(event.data)) scheduleHintRefresh();
      };
      nextSocket.onerror = () => failSocket();
      nextSocket.onclose = () => failSocket();
    } catch {
      failSocket();
    }
  };

  return {
    getStatus() {
      return status;
    },
    async start() {
      if (!stopped) return;
      stopped = false;
      useFallbackPolling();
      await options.poller.start();
      if (
        isLocalOrTestEnvironment(options.config.appEnv) ||
        !factory ||
        !options.config.webSocketUrl ||
        !options.bearerToken.trim()
      ) {
        status = 'disabled';
        return;
      }
      await connect();
    },
    stop() {
      stopped = true;
      status = 'stopped';
      clearReconnect();
      if (hintTimer !== undefined) clearTimer(hintTimer);
      hintTimer = undefined;
      const activeSocket = socket;
      socket = undefined;
      activeSocket?.close();
      options.poller.stop();
    },
  };
}

export async function requestBidderWebSocketTicket(
  config: BidderWebConfig,
  auctionId: string,
  bearerToken: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<{ expiresAt: string; requestId?: string; ticket: string }> {
  const body = await bidderJson(
    config,
    `/auctions/${encodeURIComponent(auctionId)}/websocket-ticket`,
    bearerToken,
    fetchImpl,
    'POST',
    {},
  );
  if (!isRecord(body) || typeof body.ticket !== 'string' || typeof body.expires_at !== 'string') {
    throw new Error('Invalid WebSocket ticket response.');
  }
  return {
    expiresAt: body.expires_at,
    requestId: typeof body.request_id === 'string' ? body.request_id : undefined,
    ticket: body.ticket,
  };
}

function browserWebSocketFactory():
  ((url: string, protocols: string[]) => BidderWebSocket) | undefined {
  const WebSocketConstructor = (
    globalThis as unknown as {
      WebSocket?: new (url: string, protocols: string[]) => BidderWebSocket;
    }
  ).WebSocket;
  return WebSocketConstructor
    ? (url, protocols) => new WebSocketConstructor(url, protocols)
    : undefined;
}

function isLimitBidRejection(result: RejectedBidResult): boolean {
  return result.reason === 'LIMIT_REACHED' || result.reason === 'LIMIT_ZERO';
}

export function isBidSubmitDisabled(state: BidderBidFormShellState): boolean {
  if (state.lotState && !state.lotState.canAcceptBids) {
    return true;
  }

  return (
    state.status !== 'ready' &&
    state.status !== 'accepted' &&
    state.status !== 'winning' &&
    state.status !== 'outbid' &&
    state.status !== 'rejected'
  );
}

export function nextRequiredBidAmountForLot(lot: PublicLot): string {
  return lot.nextRequiredBid;
}

export function bidderBidLimitStatusFromWinningLotCount(
  winningLotCount: BidderWinningLotCount,
  outcome: 'accepted' | 'duplicate' | 'rejected' | 'ready' = 'ready',
): BidderBidLimitStatus {
  if (winningLotCount.isLimitUnlimited) {
    return 'unlimited';
  }

  if (winningLotCount.maxWinningLotLimit === 0) {
    return 'limit-zero';
  }

  if (winningLotCount.isLimitReached) {
    return outcome === 'accepted' ? 'limit-reached-after-bid' : 'limit-reached';
  }

  if (
    winningLotCount.maxWinningLotLimit !== null &&
    winningLotCount.totalWinningLotCount >= winningLotCount.maxWinningLotLimit
  ) {
    return 'at-limit';
  }

  return 'below-limit';
}

export function bidderBidLimitStatusFromReadiness(
  readiness: BidderReadinessSummary,
): BidderBidLimitStatus {
  if (readiness.limit.isUnlimited) {
    return 'unlimited';
  }

  if (readiness.limit.maxWinningLotLimit === 0) {
    return 'limit-zero';
  }

  if (
    readiness.readinessStatus === 'limit_reached' ||
    readiness.blockers.some((blocker) => blocker.code === 'limit_reached')
  ) {
    return 'at-limit';
  }

  if (
    readiness.limit.maxWinningLotLimit !== null &&
    readiness.counts.totalWinningLotCount >= readiness.limit.maxWinningLotLimit
  ) {
    return 'at-limit';
  }

  return 'below-limit';
}

export function bidderBidFormLimitStatus(state: BidderBidFormShellState): BidderBidLimitStatus {
  if (state.rejectedBid?.winningLotCount) {
    return bidderBidLimitStatusFromWinningLotCount(state.rejectedBid.winningLotCount, 'rejected');
  }

  if (state.acceptedBid?.winningLotCount) {
    return bidderBidLimitStatusFromWinningLotCount(state.acceptedBid.winningLotCount, 'accepted');
  }

  if (state.duplicateBid?.winningLotCount) {
    return bidderBidLimitStatusFromWinningLotCount(state.duplicateBid.winningLotCount, 'duplicate');
  }

  if (state.readiness) {
    return bidderBidLimitStatusFromReadiness(state.readiness);
  }

  return 'unknown';
}

export function bidderBidFormSoftCloseResult(
  state: BidderBidFormShellState,
): BidderSoftCloseResult | undefined {
  return state.acceptedBid?.softClose || state.duplicateBid?.softClose;
}

export function bidderBidFormTrailingCloseResult(
  state: BidderBidFormShellState,
): BidderTrailingCloseResult | undefined {
  return state.acceptedBid?.trailingClose || state.duplicateBid?.trailingClose;
}

export function bidderBidFormSoftCloseDisplayStatus(
  state: BidderBidFormShellState,
): 'extended' | 'max-reached' | 'not-extended' | 'none' {
  const softClose = bidderBidFormSoftCloseResult(state);

  if (!softClose) {
    return 'none';
  }

  if (softClose.extended) {
    return 'extended';
  }

  return softClose.extensionCount > 0 ? 'max-reached' : 'not-extended';
}

export function bidderSafeBidRejectionMessage(reason: string, fallback?: string): string {
  switch (reason) {
    case 'BIDDER_NOT_LOGGED_IN':
      return 'Please log in before bidding.';
    case 'BIDDER_ACCOUNT_NOT_ACTIVE':
      return 'Your account is not currently eligible to bid.';
    case 'BIDDER_NOT_REGISTERED':
      return 'You must register for this auction before bidding.';
    case 'TERMS_NOT_ACCEPTED':
      return 'Please accept the auction terms before bidding.';
    case 'REGISTRATION_PENDING':
      return 'Your registration is still awaiting approval.';
    case 'REGISTRATION_REJECTED':
      return 'Your registration was not approved for this auction.';
    case 'BIDDER_BLOCKED':
      return 'Your bidding access is currently blocked. Please contact the auction team.';
    case 'DEPOSIT_REQUIRED':
      return 'A deposit is required before you can bid.';
    case 'DEPOSIT_NOT_VERIFIED':
      return 'Your deposit has not been verified yet.';
    case 'PROOF_PENDING_REVIEW':
      return 'Your proof of payment is still under review.';
    case 'PROOF_REJECTED':
      return 'Your proof of payment was not approved.';
    case 'LIMIT_ZERO':
      return 'Your bidding limit has not been approved yet.';
    case 'LIMIT_REACHED':
      return 'You have reached your approved winning-lot limit for this auction.';
    case 'AUCTION_NOT_OPEN':
      return 'This auction is not open for bidding.';
    case 'LOT_NOT_OPEN':
      return 'This lot is not open for bidding.';
    case 'LOT_CLOSED':
      return 'This lot has closed.';
    case 'LOT_WITHDRAWN':
      return 'This lot has been withdrawn.';
    case 'BID_TOO_LOW':
      return 'Your bid must be at least the next required bid.';
    case 'DUPLICATE_BID_REQUEST':
      return 'This bid request was already processed.';
    case 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST':
      return 'This bid request key was already used for a different bid. Please refresh and try again.';
    case 'INVALID_AMOUNT':
    case 'INVALID_CURRENCY_PRECISION':
      return 'Enter a valid bid amount.';
    case 'MISSING_IDEMPOTENCY_KEY':
    case 'INVALID_IDEMPOTENCY_KEY':
      return 'Please refresh and try again.';
    case 'SYSTEM_ERROR':
      return 'We could not safely place your bid. Please refresh and try again.';
    default:
      return fallback || 'Your bid was not accepted.';
  }
}

export async function loadBidderRegistrationShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderRegistrationShellState> {
  if (!bearerToken.trim()) {
    return notAuthenticatedBidderRegistrationShellState();
  }

  try {
    const { profile } = await loadBidderProfile(config, bearerToken, fetchImpl);

    try {
      const { registration, requestId } = await loadBidderAuctionRegistration(
        config,
        bearerToken,
        auctionId,
        fetchImpl,
      );

      return bidderRegistrationStateFromRecords(profile, registration, requestId);
    } catch (error) {
      if (error instanceof BidderApiError && error.message === 'auction_registration_not_found') {
        return registrationMissingBidderRegistrationShellState(profile, error.requestId);
      }

      throw error;
    }
  } catch (error) {
    if (error instanceof BidderApiError && error.statusCode === 401) {
      return notAuthenticatedBidderRegistrationShellState();
    }

    if (error instanceof BidderApiError && error.message === 'bidder_profile_not_found') {
      return profileNeededBidderRegistrationShellState(error.requestId);
    }

    return stateFromBidderError(error);
  }
}

export async function loadBidderProofUploadShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderProofUploadShellState> {
  if (!bearerToken.trim()) {
    return notAuthorizedBidderProofUploadShellState();
  }

  try {
    const { profile } = await loadBidderProfile(config, bearerToken, fetchImpl);
    const { registration, requestId } = await loadBidderAuctionRegistration(
      config,
      bearerToken,
      auctionId,
      fetchImpl,
    );

    return bidderProofUploadShellStateFromRegistration(profile, registration, requestId);
  } catch (error) {
    return stateFromProofUploadError(error);
  }
}

export async function requestBidderProofUploadShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  metadata: BidderProofFileMetadata,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderProofUploadShellState> {
  if (!bearerToken.trim()) {
    return notAuthorizedBidderProofUploadShellState();
  }

  try {
    const { profile } = await loadBidderProfile(config, bearerToken, fetchImpl);
    const { registration } = await loadBidderAuctionRegistration(
      config,
      bearerToken,
      auctionId,
      fetchImpl,
    );
    const { requestId, upload } = await requestBidderProofUploadUrl(
      config,
      bearerToken,
      auctionId,
      metadata,
      fetchImpl,
    );

    return uploadReadyBidderProofUploadShellState(profile, registration, upload, requestId);
  } catch (error) {
    return stateFromProofUploadError(error);
  }
}

export async function completeBidderProofUploadShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  metadata: BidderProofFileMetadata,
  proofUploadReference: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderProofUploadShellState> {
  if (!bearerToken.trim()) {
    return notAuthorizedBidderProofUploadShellState();
  }

  try {
    const { profile } = await loadBidderProfile(config, bearerToken, fetchImpl);
    const { registration } = await loadBidderAuctionRegistration(
      config,
      bearerToken,
      auctionId,
      fetchImpl,
    );
    const { proofUpload, requestId } = await completeBidderProofUpload(
      config,
      bearerToken,
      auctionId,
      metadata,
      proofUploadReference,
      fetchImpl,
    );

    return uploadCompleteBidderProofUploadShellState(profile, registration, proofUpload, requestId);
  } catch (error) {
    return stateFromProofUploadError(error);
  }
}

export async function createBidderRegistrationShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderRegistrationShellState> {
  if (!bearerToken.trim()) {
    return notAuthenticatedBidderRegistrationShellState();
  }

  try {
    const { profile } = await loadBidderProfile(config, bearerToken, fetchImpl);
    const { registration, requestId } = await createBidderAuctionRegistration(
      config,
      bearerToken,
      auctionId,
      fetchImpl,
    );

    return bidderRegistrationStateFromRecords(profile, registration, requestId);
  } catch (error) {
    return stateFromBidderError(error);
  }
}

export async function acceptBidderTermsShellState(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  fetchImpl: BidderWebFetch = fetch as unknown as BidderWebFetch,
): Promise<BidderRegistrationShellState> {
  if (!bearerToken.trim()) {
    return notAuthenticatedBidderRegistrationShellState();
  }

  try {
    const { profile } = await loadBidderProfile(config, bearerToken, fetchImpl);
    const { registration, requestId } = await acceptBidderAuctionRegistrationTerms(
      config,
      bearerToken,
      auctionId,
      fetchImpl,
    );

    return bidderRegistrationStateFromRecords(profile, registration, requestId);
  } catch (error) {
    return stateFromBidderError(error);
  }
}

export function renderPublicCatalogue(state: PublicCatalogueState): string {
  if (state.status === 'loading') {
    return '<main data-public-catalogue><p>Loading catalogue.</p></main>';
  }

  if (state.status === 'not-found') {
    return '<main data-public-catalogue><h1>Catalogue unavailable</h1></main>';
  }

  if (state.status === 'error') {
    return `<main data-public-catalogue><h1>Catalogue unavailable</h1><p>${escapeHtml(
      state.error || 'public_catalogue_error',
    )}</p></main>`;
  }

  const tenant = requireTenant(state.tenant);
  const style = publicBrandStyle(tenant);

  return [
    `<main data-public-catalogue${style}>`,
    `<header><h1>${escapeHtml(tenant.publicDisplayName)}</h1></header>`,
    state.status === 'empty'
      ? '<section data-public-auctions><p>No published auctions are available.</p></section>'
      : `<section data-public-auctions>${state.auctions.map(renderAuctionSummary).join('')}</section>`,
    '</main>',
  ].join('');
}

export function renderPublicAuctionDetail(state: PublicAuctionDetailState): string {
  if (state.status === 'loading') {
    return '<main data-public-auction-detail><p>Loading auction.</p></main>';
  }

  if (state.status === 'not-found') {
    return '<main data-public-auction-detail><h1>Auction unavailable</h1></main>';
  }

  if (state.status === 'error') {
    return `<main data-public-auction-detail><h1>Auction unavailable</h1><p>${escapeHtml(
      state.error || 'public_auction_error',
    )}</p></main>`;
  }

  const tenant = requireTenant(state.tenant);
  const auction = requireAuction(state.auction);
  const style = publicBrandStyle(tenant);

  return [
    `<main data-public-auction-detail${style}>`,
    `<header><p>${escapeHtml(tenant.publicDisplayName)}</p><h1>${escapeHtml(auction.title)}</h1></header>`,
    state.status === 'empty'
      ? '<section data-public-lots><p>No published lots are available.</p></section>'
      : `<section data-public-lots>${state.lots.map(renderLotSummary).join('')}</section>`,
    '</main>',
  ].join('');
}

export function renderPublicLotDetail(state: PublicLotDetailState): string {
  if (state.status === 'loading') {
    return '<main data-public-lot-detail><p>Loading lot.</p></main>';
  }

  if (state.status === 'not-found') {
    return '<main data-public-lot-detail><h1>Lot unavailable</h1></main>';
  }

  if (state.status === 'error') {
    return `<main data-public-lot-detail><h1>Lot unavailable</h1><p>${escapeHtml(
      state.error || 'public_lot_error',
    )}</p></main>`;
  }

  const tenant = requireTenant(state.tenant);
  const auction = requireAuction(state.auction);
  const lot = requireLot(state.lot);
  const style = publicBrandStyle(tenant);

  return [
    `<main data-public-lot-detail${style}>`,
    `<header><p>${escapeHtml(tenant.publicDisplayName)} / ${escapeHtml(auction.title)}</p>`,
    `<h1>${escapeHtml(lot.lotNumber)} ${escapeHtml(lot.title)}</h1></header>`,
    '<dl>',
    `<dt>Opening bid</dt><dd>${escapeHtml(lot.openingBidAmount)} ${escapeHtml(auction.currency)}</dd>`,
    `<dt>Current increment</dt><dd>${escapeHtml(lot.currentBidIncrement)} ${escapeHtml(
      auction.currency,
    )}</dd>`,
    lot.currentBidAmount
      ? `<dt>Current bid</dt><dd>${escapeHtml(lot.currentBidAmount)} ${escapeHtml(auction.currency)}</dd>`
      : '',
    `<dt>Close time</dt><dd>${escapeHtml(lot.effectiveCloseAt)}</dd>`,
    '</dl>',
    lot.description ? `<p>${escapeHtml(lot.description)}</p>` : '',
    '</main>',
  ].join('');
}

export function renderBidderRegistrationShell(state: BidderRegistrationShellState): string {
  if (state.status === 'loading') {
    return '<main data-bidder-registration><p>Loading registration.</p></main>';
  }

  if (state.status === 'not-authenticated') {
    return '<main data-bidder-registration><h1>Sign in required</h1><p>Please sign in to view your auction registration.</p></main>';
  }

  if (state.status === 'profile-needed') {
    return '<main data-bidder-registration><h1>Profile needed</h1><p>Create your bidder profile before registering for this auction.</p></main>';
  }

  if (state.status === 'not-found') {
    return '<main data-bidder-registration><h1>Auction unavailable</h1></main>';
  }

  if (state.status === 'api-error') {
    return `<main data-bidder-registration><h1>Registration unavailable</h1><p>${escapeHtml(
      state.error || 'bidder_registration_error',
    )}</p></main>`;
  }

  const profile = requireBidderProfile(state.profile);

  if (state.status === 'registration-missing') {
    return [
      '<main data-bidder-registration>',
      '<h1>Registration needed</h1>',
      `<p>${escapeHtml(profile.firstName)} ${escapeHtml(profile.lastName)}</p>`,
      '<p>You are not registered for this auction.</p>',
      '</main>',
    ].join('');
  }

  const registration = requireBidderAuctionRegistration(state.registration);

  return [
    '<main data-bidder-registration>',
    `<h1>${bidderRegistrationHeading(state.status)}</h1>`,
    '<dl>',
    `<dt>Bidder</dt><dd>${escapeHtml(profile.firstName)} ${escapeHtml(profile.lastName)}</dd>`,
    `<dt>Registration status</dt><dd>${escapeHtml(registration.registrationStatus)}</dd>`,
    `<dt>Terms accepted</dt><dd>${registration.acceptedTermsAt ? 'Yes' : 'No'}</dd>`,
    '</dl>',
    '</main>',
  ].join('');
}

export function renderBidderProofUploadShell(state: BidderProofUploadShellState): string {
  if (state.status === 'loading') {
    return '<main data-bidder-proof-upload><p>Loading proof status.</p></main>';
  }

  if (state.status === 'not-authorized') {
    return '<main data-bidder-proof-upload><h1>Sign in required</h1><p>Please sign in to manage proof of payment.</p></main>';
  }

  if (state.status === 'not-found') {
    return '<main data-bidder-proof-upload><h1>Registration unavailable</h1></main>';
  }

  if (state.status === 'api-error') {
    return `<main data-bidder-proof-upload><h1>Proof upload unavailable</h1><p>${escapeHtml(
      state.error || 'proof_upload_error',
    )}</p></main>`;
  }

  const profile = requireBidderProfile(state.profile);
  const registration = requireBidderAuctionRegistration(state.registration);

  return [
    '<main data-bidder-proof-upload>',
    `<h1>${bidderProofUploadHeading(state.status)}</h1>`,
    '<dl>',
    `<dt>Bidder</dt><dd>${escapeHtml(profile.firstName)} ${escapeHtml(profile.lastName)}</dd>`,
    `<dt>Proof status</dt><dd>${escapeHtml(registration.proofStatus)}</dd>`,
    `<dt>Deposit status</dt><dd>${escapeHtml(registration.depositStatus)}</dd>`,
    state.proofUpload
      ? `<dt>Last upload</dt><dd>${escapeHtml(state.proofUpload.originalFilename || 'proof document')}</dd>`
      : '',
    state.status === 'upload-ready'
      ? `<dt>Upload link</dt><dd>Ready for private upload. Expires in ${escapeHtml(
          String(state.uploadRequest?.expiresInSeconds || 0),
        )} seconds.</dd>`
      : '',
    '</dl>',
    `<p>${escapeHtml(bidderProofUploadMessage(state.status))}</p>`,
    '</main>',
  ].join('');
}

export function renderBidderReadinessShell(state: BidderReadinessShellState): string {
  if (state.status === 'loading') {
    return '<main data-bidder-readiness><p>Loading readiness.</p></main>';
  }

  if (state.status === 'not-authorized') {
    return '<main data-bidder-readiness><h1>Sign in required</h1><p>Please sign in to view your auction readiness.</p></main>';
  }

  if (state.status === 'no-registration') {
    return '<main data-bidder-readiness><h1>No registration</h1><p>You are not registered for this auction yet.</p></main>';
  }

  if (state.status === 'not-found') {
    return '<main data-bidder-readiness><h1>Auction unavailable</h1></main>';
  }

  if (state.status === 'api-error') {
    return `<main data-bidder-readiness><h1>Readiness unavailable</h1><p>${escapeHtml(
      state.error || 'bidder_readiness_error',
    )}</p></main>`;
  }

  const readiness = requireBidderReadiness(state.readiness);

  return [
    '<main data-bidder-readiness>',
    `<h1>${bidderReadinessHeading(state.status)}</h1>`,
    `<p>${escapeHtml(bidderReadinessMessage(state.status))}</p>`,
    readiness.blockers.length > 0
      ? `<ul data-readiness-blockers>${readiness.blockers
          .map((blocker) => `<li>${escapeHtml(blocker.message)}</li>`)
          .join('')}</ul>`
      : '',
    '<dl>',
    `<dt>Registration status</dt><dd>${escapeHtml(readiness.registrationStatus)}</dd>`,
    `<dt>Readiness status</dt><dd>${escapeHtml(readiness.readinessStatus)}</dd>`,
    `<dt>Terms accepted</dt><dd>${readiness.terms.accepted ? 'Yes' : 'No'}</dd>`,
    `<dt>Proof status</dt><dd>${escapeHtml(readiness.proof.status)}</dd>`,
    `<dt>Deposit status</dt><dd>${escapeHtml(readiness.deposit.status)}</dd>`,
    readiness.deposit.verifiedAmount !== null
      ? `<dt>Verified deposit</dt><dd>${escapeHtml(
          `${readiness.deposit.verifiedAmount} ${readiness.deposit.verifiedCurrency || ''}`.trim(),
        )}</dd>`
      : '',
    `<dt>Winning-lot limit</dt><dd>${escapeHtml(bidderReadinessLimitText(readiness))}</dd>`,
    `<dt>Current leading lots</dt><dd>${escapeHtml(
      String(readiness.counts.currentLeadingLotCount),
    )}</dd>`,
    `<dt>Sold lots</dt><dd>${escapeHtml(String(readiness.counts.soldLotCount))}</dd>`,
    `<dt>Total winning lots</dt><dd>${escapeHtml(
      String(readiness.counts.totalWinningLotCount),
    )}</dd>`,
    '</dl>',
    '</main>',
  ].join('');
}

export function renderBidderBidFormShell(state: BidderBidFormShellState): string {
  if (state.status === 'loading') {
    return '<main data-bidder-bid-form><p>Loading bid form.</p></main>';
  }

  if (state.status === 'not-authenticated') {
    return '<main data-bidder-bid-form><h1>Sign in required</h1><p>Please sign in to place a bid.</p></main>';
  }

  if (state.status === 'not-found') {
    return '<main data-bidder-bid-form><h1>Lot unavailable</h1></main>';
  }

  if (state.status === 'api-error') {
    return `<main data-bidder-bid-form><h1>Bid unavailable</h1><p>${escapeHtml(
      state.error || 'bid_form_error',
    )}</p></main>`;
  }

  const auction = requireAuction(state.auction);
  const lot = requireLot(state.lot);
  const lotState = state.lotState;
  const nextRequired =
    state.nextRequiredBidAmount || lotState?.nextRequiredBid || nextRequiredBidAmountForLot(lot);
  const disabled = isBidSubmitDisabled(state) ? ' disabled' : '';
  const lotStateMessage = lotState ? renderBidderBidFormLotStateMessage(lotState) : '';
  const manualChecked = state.bidMode === 'manual' ? ' checked' : '';
  const proxyChecked = state.bidMode === 'proxy' ? ' checked' : '';
  const amountLabel = state.bidMode === 'proxy' ? 'Maximum bid' : 'Bid amount';
  const amountHelp =
    state.bidMode === 'proxy'
      ? 'Your maximum stays private. The visible bid only rises as needed.'
      : 'Manual bids place this exact amount if accepted.';
  const buttonLabel = state.bidMode === 'proxy' ? 'Place maximum bid' : 'Place bid';

  if (lotState && isBidderLotOutcomeState(lotState)) {
    return [
      '<main data-bidder-bid-form>',
      `<header><p>${state.tenant ? escapeHtml(state.tenant.publicDisplayName) : ''}</p>`,
      `<h1>${escapeHtml(lot.lotNumber)} ${escapeHtml(lot.title)}</h1></header>`,
      lotStateMessage,
      '</main>',
    ].join('');
  }

  return [
    '<main data-bidder-bid-form>',
    `<header><p>${state.tenant ? escapeHtml(state.tenant.publicDisplayName) : ''}</p>`,
    `<h1>${escapeHtml(lot.lotNumber)} ${escapeHtml(lot.title)}</h1></header>`,
    '<dl>',
    lot.currentBidAmount
      ? `<dt>Current bid</dt><dd>${escapeHtml(lot.currentBidAmount)} ${escapeHtml(auction.currency)}</dd>`
      : `<dt>Current bid</dt><dd>No bids yet</dd>`,
    `<dt>Current increment</dt><dd>${escapeHtml(lotState?.currentBidIncrement || lot.currentBidIncrement)} ${escapeHtml(auction.currency)}</dd>`,
    `<dt>Next required bid</dt><dd>${escapeHtml(nextRequired)} ${escapeHtml(auction.currency)}</dd>`,
    `<dt>Close time</dt><dd>${escapeHtml(lot.effectiveCloseAt)}</dd>`,
    '</dl>',
    lotStateMessage,
    renderBidFormLimitStatus(state),
    renderBidFormStatusMessage(state),
    renderBidFormSoftCloseStatus(state),
    renderBidFormTrailingCloseStatus(state),
    state.status === 'not-ready' && state.readiness
      ? `<ul data-bid-readiness-blockers>${state.readiness.blockers
          .map((blocker) => `<li>${escapeHtml(blocker.message)}</li>`)
          .join('')}</ul>`
      : '',
    `<form data-bid-form data-bid-mode="${escapeHtml(
      state.bidMode,
    )}" data-auction-id="${escapeHtml(auction.auctionId)}" data-lot-id="${escapeHtml(lot.lotId)}">`,
    `<fieldset data-bid-mode-selector><legend>Bid type</legend><label><input type="radio" name="bidMode" value="manual"${manualChecked}${disabled}> Manual bid</label><label><input type="radio" name="bidMode" value="proxy"${proxyChecked}${disabled}> Maximum bid</label></fieldset>`,
    `<p data-bid-mode-help="${escapeHtml(state.bidMode)}">${escapeHtml(amountHelp)}</p>`,
    `<label>${amountLabel} <input name="amount" inputmode="decimal" value="${escapeHtml(
      state.amount || nextRequired,
    )}"${disabled}></label>`,
    `<button type="submit"${disabled}>${buttonLabel}</button>`,
    '</form>',
    '</main>',
  ].join('');
}

export function renderBidderLotStatePollingShell(state: BidderLotStatePollingShellState): string {
  if (state.status === 'loading') {
    return '<section data-bidder-lot-state-polling><p>Loading lot state.</p></section>';
  }

  if (state.status === 'error' || !state.lotState) {
    return [
      '<section data-bidder-lot-state-polling data-polling-status="error">',
      '<h2>Lot state unavailable</h2>',
      '<p>Unable to refresh lot state.</p>',
      '</section>',
    ].join('');
  }

  const lotState = state.lotState;
  const lotStateAttrs = ` data-display-status="${escapeHtml(
    lotState.displayStatus,
  )}" data-can-accept-bids="${String(lotState.canAcceptBids)}"`;
  const staleAttrs = state.isStale
    ? ` data-state-stale="true" data-polling-status="retrying"${lotStateAttrs}`
    : ` data-state-stale="false" data-polling-status="${escapeHtml(state.status)}"${lotStateAttrs}`;

  return [
    `<section data-bidder-lot-state-polling${staleAttrs}>`,
    state.isStale
      ? '<p data-polling-stale>Showing last update while reconnecting.</p>'
      : '<p data-polling-fresh>Live state refreshed.</p>',
    '<dl>',
    lotState.currentBidAmount
      ? `<dt>Current bid</dt><dd>${escapeHtml(lotState.currentBidAmount)}</dd>`
      : '<dt>Current bid</dt><dd>No bids yet</dd>',
    `<dt>Current increment</dt><dd>${escapeHtml(lotState.currentBidIncrement)}</dd>`,
    `<dt>Next required bid</dt><dd>${escapeHtml(lotState.nextRequiredBid)}</dd>`,
    `<dt>Status</dt><dd>${escapeHtml(lotState.displayStatus)}</dd>`,
    `<dt>Close time</dt><dd>${escapeHtml(lotState.effectiveCloseAt)}</dd>`,
    lotState.trailingClose.enabled
      ? `<dt>Global trailing close</dt><dd>${escapeHtml(
          lotState.trailingClose.reason === 'accepted_bid_in_trailing_window'
            ? `Extended ${lotState.trailingClose.extensionCount} time(s) after accepted trailing-window bids.`
            : 'Enabled; no accepted trailing-window bid has extended the close time.',
        )}</dd>`
      : '',
    `<dt>Server time</dt><dd>${escapeHtml(lotState.serverTime)}</dd>`,
    '</dl>',
    `<p data-lot-state-message>${escapeHtml(lotState.message)}</p>`,
    lotState.bidderState
      ? `<p data-bidder-lot-state="${escapeHtml(lotState.bidderState.status)}">${escapeHtml(
          bidderLotStateMessage(lotState.bidderState.status),
        )}</p>`
      : '',
    '</section>',
  ].join('');
}

async function getJson(
  config: BidderWebConfig,
  path: string,
  fetchImpl: BidderWebFetch,
): Promise<unknown> {
  const response = await fetchImpl(`${config.apiBaseUrl.replace(/\/$/, '')}${path}`, {
    headers: publicHeaders(config),
    method: 'GET',
  });
  const body = await response.json();

  if (!response.ok) {
    throw publicApiError(response.status, body);
  }

  return body;
}

async function placeBidFromBidderWeb(
  config: BidderWebConfig,
  bearerToken: string,
  auctionId: string,
  lotId: string,
  amount: string,
  bidMode: BidderBidMode,
  idempotencyKey: string,
  fetchImpl: BidderWebFetch,
): Promise<AcceptedBidResult | DuplicateBidResult | RejectedBidResult> {
  if (!bearerToken.trim()) {
    throw new BidderApiError(401, 'missing_bidder_token');
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/auctions/${encodeURIComponent(
      auctionId,
    )}/lots/${encodeURIComponent(lotId)}/bids`,
    {
      body: JSON.stringify({ amount, bidMode, idempotencyKey }),
      headers: bidderHeaders(config, bearerToken, true),
      method: 'POST',
    },
  );
  const body = await response.json();

  if (response.ok) {
    return parseBidPlacementResponse(body);
  }

  const bidResult = parseMaybeBidPlacementResponse(body);

  if (bidResult) {
    return bidResult;
  }

  throw bidderApiError(response.status, body);
}

function publicHeaders(config: BidderWebConfig): Record<string, string> {
  const headers: Record<string, string> = {
    accept: 'application/json',
  };

  if (config.publicHost && isLocalOrTestEnvironment(config.appEnv)) {
    headers['x-auctionpro-public-host'] = config.publicHost;
  }

  return headers;
}

async function bidderJson(
  config: BidderWebConfig,
  path: string,
  bearerToken: string,
  fetchImpl: BidderWebFetch,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<unknown> {
  if (!bearerToken.trim()) {
    throw new BidderApiError(401, 'missing_bidder_token');
  }

  const init: { body?: string; headers: Record<string, string>; method: 'GET' | 'POST' } = {
    headers: bidderHeaders(config, bearerToken, body !== undefined),
    method,
  };

  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }

  const response = await fetchImpl(`${config.apiBaseUrl.replace(/\/$/, '')}${path}`, init);
  const responseBody = await response.json();

  if (!response.ok) {
    throw bidderApiError(response.status, responseBody);
  }

  return responseBody;
}

export function bidderHeaders(
  config: BidderWebConfig,
  bearerToken: string,
  includeJsonContentType = false,
): Record<string, string> {
  const headers: Record<string, string> = {
    accept: 'application/json',
    authorization: `Bearer ${bearerToken}`,
  };

  if (includeJsonContentType) {
    headers['content-type'] = 'application/json';
  }

  if (config.publicHost && isLocalOrTestEnvironment(config.appEnv)) {
    headers['x-auctionpro-public-host'] = config.publicHost;
  }

  return headers;
}

class PublicApiError extends Error {
  readonly requestId?: string;
  readonly statusCode: number;

  constructor(statusCode: number, error: string, requestId?: string) {
    super(error);
    this.name = 'PublicApiError';
    this.requestId = requestId;
    this.statusCode = statusCode;
  }
}

class BidderApiError extends Error {
  readonly requestId?: string;
  readonly statusCode: number;

  constructor(statusCode: number, error: string, requestId?: string) {
    super(error);
    this.name = 'BidderApiError';
    this.requestId = requestId;
    this.statusCode = statusCode;
  }
}

function publicApiError(statusCode: number, body: unknown): PublicApiError {
  if (isRecord(body) && typeof body.error === 'string') {
    return new PublicApiError(
      statusCode,
      body.error,
      typeof body.request_id === 'string' ? body.request_id : undefined,
    );
  }

  return new PublicApiError(statusCode, 'public_api_error');
}

function bidderApiError(statusCode: number, body: unknown): BidderApiError {
  if (isRecord(body) && typeof body.error === 'string') {
    return new BidderApiError(
      statusCode,
      body.error,
      typeof body.request_id === 'string' ? body.request_id : undefined,
    );
  }

  if (isRecord(body) && typeof body.reason === 'string') {
    return new BidderApiError(statusCode, body.reason, safeResponseRequestId(body));
  }

  return new BidderApiError(statusCode, 'bidder_api_error');
}

function stateFromPublicError<T>(
  error: unknown,
  errorState: (error: string, requestId?: string) => T,
  notFoundState: (error?: string, requestId?: string) => T,
): T {
  if (error instanceof PublicApiError && error.statusCode === 404) {
    return notFoundState(error.message, error.requestId);
  }

  if (error instanceof PublicApiError) {
    return errorState(error.message, error.requestId);
  }

  return errorState('public_api_error');
}

function stateFromBidderError(error: unknown): BidderRegistrationShellState {
  if (error instanceof BidderApiError && error.statusCode === 401) {
    return notAuthenticatedBidderRegistrationShellState();
  }

  if (error instanceof BidderApiError && error.message === 'registrable_auction_not_found') {
    return notFoundBidderRegistrationShellState(error.message, error.requestId);
  }

  if (error instanceof BidderApiError) {
    return apiErrorBidderRegistrationShellState(error.message, error.requestId);
  }

  return apiErrorBidderRegistrationShellState('bidder_registration_error');
}

function stateFromProofUploadError(error: unknown): BidderProofUploadShellState {
  if (error instanceof BidderApiError && error.statusCode === 401) {
    return notAuthorizedBidderProofUploadShellState();
  }

  if (
    error instanceof BidderApiError &&
    (error.message === 'registrable_auction_not_found' ||
      error.message === 'auction_registration_not_found')
  ) {
    return notFoundBidderProofUploadShellState(error.message, error.requestId);
  }

  if (error instanceof BidderApiError) {
    return apiErrorBidderProofUploadShellState(error.message, error.requestId);
  }

  if (error instanceof Error && error.message.startsWith('invalid_proof_')) {
    return apiErrorBidderProofUploadShellState(error.message);
  }

  if (error instanceof Error && error.message === 'proof_file_too_large') {
    return apiErrorBidderProofUploadShellState(error.message);
  }

  return apiErrorBidderProofUploadShellState('proof_upload_error');
}

function stateFromReadinessError(error: unknown): BidderReadinessShellState {
  if (error instanceof BidderApiError && error.statusCode === 401) {
    return notAuthorizedBidderReadinessShellState();
  }

  if (error instanceof BidderApiError && error.message === 'auction_registration_not_found') {
    return noRegistrationBidderReadinessShellState(error.message, error.requestId);
  }

  if (
    error instanceof BidderApiError &&
    (error.message === 'auction_not_found' || error.message === 'registrable_auction_not_found')
  ) {
    return notFoundBidderReadinessShellState(error.message, error.requestId);
  }

  if (error instanceof BidderApiError) {
    return apiErrorBidderReadinessShellState(error.message, error.requestId);
  }

  return apiErrorBidderReadinessShellState('bidder_readiness_error');
}

function stateFromBidFormError(
  error: unknown,
  fallback?: BidderBidFormShellState,
): BidderBidFormShellState {
  if (error instanceof BidderApiError && error.statusCode === 401) {
    return notAuthenticatedBidderBidFormShellState();
  }

  if (
    error instanceof BidderApiError &&
    (error.message === 'auction_registration_not_found' ||
      error.message === 'BIDDER_NOT_REGISTERED')
  ) {
    if (fallback?.tenant && fallback.auction && fallback.lot) {
      return notRegisteredBidderBidFormShellState(
        fallback.tenant,
        fallback.auction,
        fallback.lot,
        error.message,
        error.requestId,
      );
    }

    return apiErrorBidderBidFormShellState(error.message, error.requestId);
  }

  if (
    error instanceof PublicApiError &&
    (error.message === 'auction_not_found' ||
      error.message === 'lot_not_found' ||
      error.message === 'not_found')
  ) {
    return notFoundBidderBidFormShellState(error.message, error.requestId);
  }

  if (
    error instanceof BidderApiError &&
    (error.message === 'auction_not_found' ||
      error.message === 'lot_not_found' ||
      error.message === 'registrable_auction_not_found')
  ) {
    return notFoundBidderBidFormShellState(error.message, error.requestId);
  }

  if (error instanceof PublicApiError) {
    return apiErrorBidderBidFormShellState(error.message, error.requestId);
  }

  if (error instanceof BidderApiError) {
    return apiErrorBidderBidFormShellState(error.message, error.requestId);
  }

  return apiErrorBidderBidFormShellState('bid_form_error');
}

function bidderRegistrationStateFromRecords(
  profile: BidderProfile,
  registration: BidderAuctionRegistration,
  requestId?: string,
): BidderRegistrationShellState {
  if (registration.registrationStatus === 'approved') {
    return registeredBidderRegistrationShellState(profile, registration, requestId);
  }

  if (!registration.acceptedTermsAt) {
    return termsRequiredBidderRegistrationShellState(profile, registration, requestId);
  }

  return registrationPendingBidderRegistrationShellState(profile, registration, requestId);
}

function proofMetadataRequestBody(metadata: BidderProofFileMetadata): Record<string, unknown> {
  return {
    checksum_sha256: metadata.checksumSha256,
    file_size_bytes: metadata.fileSizeBytes,
    mime_type: metadata.mimeType,
    original_filename: metadata.originalFilename,
  };
}

function parseTenantResponse(body: unknown): { requestId?: string; tenant: PublicTenantBranding } {
  if (!isRecord(body) || !isRecord(body.tenant)) {
    throw new Error('Invalid public tenant response.');
  }

  return {
    requestId: typeof body.request_id === 'string' ? body.request_id : undefined,
    tenant: parseTenant(body.tenant),
  };
}

function parseAuctionsResponse(body: unknown): { auctions: PublicAuction[]; requestId?: string } {
  if (!isRecord(body) || !Array.isArray(body.auctions)) {
    throw new Error('Invalid public auctions response.');
  }

  return {
    auctions: body.auctions.map(parseAuction),
    requestId: typeof body.request_id === 'string' ? body.request_id : undefined,
  };
}

function parseAuctionResponse(body: unknown): { auction: PublicAuction; requestId?: string } {
  if (!isRecord(body) || !isRecord(body.auction)) {
    throw new Error('Invalid public auction response.');
  }

  return {
    auction: parseAuction(body.auction),
    requestId: typeof body.request_id === 'string' ? body.request_id : undefined,
  };
}

function parseLotsResponse(body: unknown): { lots: PublicLot[]; requestId?: string } {
  if (!isRecord(body) || !Array.isArray(body.lots)) {
    throw new Error('Invalid public lots response.');
  }

  return {
    lots: body.lots.map(parseLot),
    requestId: typeof body.request_id === 'string' ? body.request_id : undefined,
  };
}

function parseLotResponse(body: unknown): { lot: PublicLot; requestId?: string } {
  if (!isRecord(body) || !isRecord(body.lot)) {
    throw new Error('Invalid public lot response.');
  }

  return {
    lot: parseLot(body.lot),
    requestId: typeof body.request_id === 'string' ? body.request_id : undefined,
  };
}

function parseBidderProfileResponse(body: unknown): { profile: BidderProfile; requestId?: string } {
  if (!isRecord(body) || !isRecord(body.profile)) {
    throw new Error('Invalid bidder profile response.');
  }

  return {
    profile: parseBidderProfile(body.profile),
    requestId: safeResponseRequestId(body),
  };
}

function parseBidderAuctionRegistrationResponse(body: unknown): {
  registration: BidderAuctionRegistration;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.registration)) {
    throw new Error('Invalid bidder auction registration response.');
  }

  return {
    registration: parseBidderAuctionRegistration(body.registration),
    requestId: safeResponseRequestId(body),
  };
}

function parseProofUploadRequestResponse(body: unknown): {
  requestId?: string;
  upload: BidderProofUploadRequest;
} {
  if (!isRecord(body) || !isRecord(body.upload)) {
    throw new Error('Invalid proof upload URL response.');
  }

  return {
    requestId: safeResponseRequestId(body),
    upload: parseProofUploadRequest(body.upload),
  };
}

function parseProofUploadCompletionResponse(body: unknown): {
  proofUpload: BidderProofUpload;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.proofUpload)) {
    throw new Error('Invalid proof upload completion response.');
  }

  return {
    proofUpload: parseProofUpload(body.proofUpload),
    requestId: safeResponseRequestId(body),
  };
}

function parseBidderReadinessResponse(body: unknown): {
  readiness: BidderReadinessSummary;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.readiness)) {
    throw new Error('Invalid bidder readiness response.');
  }

  return {
    readiness: parseBidderReadiness(body.readiness),
    requestId: safeResponseRequestId(body),
  };
}

function parseLotStateResponse(body: unknown): { lotState: BidderLotState; requestId?: string } {
  if (!isRecord(body) || !isRecord(body.lotState)) {
    throw new Error('Invalid bidder lot state response.');
  }

  return {
    lotState: parseLotState(body.lotState),
    requestId: safeResponseRequestId(body),
  };
}

function parseLotState(value: unknown): BidderLotState {
  if (
    !isRecord(value) ||
    typeof value.auctionId !== 'string' ||
    typeof value.lotId !== 'string' ||
    typeof value.storedStatus !== 'string' ||
    typeof value.displayStatus !== 'string' ||
    typeof value.canAcceptBids !== 'boolean' ||
    !nullableString(value.currentBidAmount) ||
    typeof value.currentBidIncrement !== 'string' ||
    !isRecord(value.currentLeader) ||
    typeof value.currentLeader.isPresent !== 'boolean' ||
    typeof value.nextRequiredBid !== 'string' ||
    typeof value.bidCount !== 'number' ||
    typeof value.effectiveCloseAt !== 'string' ||
    !isRecord(value.trailingClose) ||
    typeof value.trailingClose.enabled !== 'boolean' ||
    typeof value.trailingClose.extensionCount !== 'number' ||
    (value.trailingClose.reason !== 'accepted_bid_in_trailing_window' &&
      value.trailingClose.reason !== 'not_extended') ||
    typeof value.message !== 'string' ||
    typeof value.serverTime !== 'string'
  ) {
    throw new Error('Invalid bidder lot state response.');
  }

  return {
    auctionId: value.auctionId,
    bidCount: value.bidCount,
    bidderState:
      value.bidderState === undefined ? undefined : parseLotStateBidderState(value.bidderState),
    canAcceptBids: value.canAcceptBids,
    currentBidAmount: value.currentBidAmount,
    currentBidIncrement: value.currentBidIncrement,
    currentLeader: {
      isAuthenticatedBidder:
        typeof value.currentLeader.isAuthenticatedBidder === 'boolean'
          ? value.currentLeader.isAuthenticatedBidder
          : undefined,
      isPresent: value.currentLeader.isPresent,
    },
    displayStatus: value.displayStatus,
    effectiveCloseAt: value.effectiveCloseAt,
    lotId: value.lotId,
    message: value.message,
    nextRequiredBid: value.nextRequiredBid,
    serverTime: value.serverTime,
    storedStatus: value.storedStatus,
    trailingClose: {
      enabled: value.trailingClose.enabled,
      extensionCount: value.trailingClose.extensionCount,
      reason: value.trailingClose.reason,
    },
  };
}

function parseLotStateBidderState(value: unknown): NonNullable<BidderLotState['bidderState']> {
  if (
    !isRecord(value) ||
    typeof value.isCurrentLeader !== 'boolean' ||
    !isRecord(value.limit) ||
    typeof value.limit.isLimitReached !== 'boolean' ||
    typeof value.limit.isLimitUnlimited !== 'boolean' ||
    !(
      value.limit.maxWinningLotLimit === null || typeof value.limit.maxWinningLotLimit === 'number'
    ) ||
    typeof value.readinessStatus !== 'string' ||
    typeof value.registrationStatus !== 'string' ||
    (value.status !== 'winning' &&
      value.status !== 'outbid' &&
      value.status !== 'not_eligible' &&
      value.status !== 'limit_reached') ||
    !isRecord(value.winningLotCount) ||
    typeof value.winningLotCount.currentLeadingLotCount !== 'number' ||
    typeof value.winningLotCount.soldLotCount !== 'number' ||
    typeof value.winningLotCount.totalWinningLotCount !== 'number'
  ) {
    throw new Error('Invalid bidder lot state response.');
  }

  return {
    isCurrentLeader: value.isCurrentLeader,
    limit: {
      isLimitReached: value.limit.isLimitReached,
      isLimitUnlimited: value.limit.isLimitUnlimited,
      maxWinningLotLimit: value.limit.maxWinningLotLimit,
    },
    readinessStatus: value.readinessStatus,
    registrationStatus: value.registrationStatus,
    status: value.status,
    winningLotCount: {
      currentLeadingLotCount: value.winningLotCount.currentLeadingLotCount,
      soldLotCount: value.winningLotCount.soldLotCount,
      totalWinningLotCount: value.winningLotCount.totalWinningLotCount,
    },
  };
}

function parseMaybeBidPlacementResponse(
  body: unknown,
): AcceptedBidResult | DuplicateBidResult | RejectedBidResult | null {
  try {
    return parseBidPlacementResponse(body);
  } catch {
    return null;
  }
}

function parseBidPlacementResponse(
  body: unknown,
): AcceptedBidResult | DuplicateBidResult | RejectedBidResult {
  if (!isRecord(body) || typeof body.status !== 'string') {
    throw new Error('Invalid bid placement response.');
  }

  if (body.status === 'accepted') {
    if (
      typeof body.bidId !== 'string' ||
      typeof body.lotId !== 'string' ||
      typeof body.auctionId !== 'string' ||
      typeof body.acceptedAmount !== 'string' ||
      typeof body.currency !== 'string' ||
      typeof body.currentBidAmount !== 'string' ||
      typeof body.nextRequiredBidAmount !== 'string' ||
      typeof body.isCurrentLeader !== 'boolean' ||
      typeof body.previousLeadingRegistrationChanged !== 'boolean' ||
      typeof body.message !== 'string'
    ) {
      throw new Error('Invalid bid placement response.');
    }

    const accepted: AcceptedBidResult = {
      acceptedAmount: body.acceptedAmount,
      auctionId: body.auctionId,
      bidId: body.bidId,
      bidMode: parseBidMode(body.bidMode),
      currency: body.currency,
      currentBidAmount: body.currentBidAmount,
      isCurrentLeader: body.isCurrentLeader,
      lotId: body.lotId,
      message: body.message,
      nextRequiredBidAmount: body.nextRequiredBidAmount,
      previousLeadingRegistrationChanged: body.previousLeadingRegistrationChanged,
      requestId: safeResponseRequestId(body),
      status: 'accepted',
      winningLotCount: isRecord(body.winningLotCount)
        ? parseWinningLotCount(body.winningLotCount)
        : undefined,
    };

    if (isRecord(body.softClose)) {
      accepted.softClose = parseSoftCloseResult(body.softClose);
    }

    if (isRecord(body.trailingClose)) {
      accepted.trailingClose = parseTrailingCloseResult(body.trailingClose);
    }

    return accepted;
  }

  if (body.status === 'duplicate') {
    if (
      typeof body.lotId !== 'string' ||
      typeof body.auctionId !== 'string' ||
      (body.originalStatus !== 'accepted' && body.originalStatus !== 'rejected') ||
      typeof body.message !== 'string' ||
      !(typeof body.bidId === 'string' || body.bidId === undefined) ||
      !(typeof body.acceptedAmount === 'string' || body.acceptedAmount === undefined) ||
      !(typeof body.currency === 'string' || body.currency === undefined) ||
      !(typeof body.currentBidAmount === 'string' || body.currentBidAmount === undefined) ||
      !(
        typeof body.nextRequiredBidAmount === 'string' || body.nextRequiredBidAmount === undefined
      ) ||
      !(typeof body.effectiveCloseAt === 'string' || body.effectiveCloseAt === undefined) ||
      !(typeof body.isCurrentLeader === 'boolean' || body.isCurrentLeader === undefined) ||
      !(
        typeof body.previousLeadingRegistrationChanged === 'boolean' ||
        body.previousLeadingRegistrationChanged === undefined
      ) ||
      !(typeof body.reason === 'string' || body.reason === undefined)
    ) {
      throw new Error('Invalid bid placement response.');
    }

    const duplicate: DuplicateBidResult = {
      auctionId: body.auctionId,
      bidMode: parseBidMode(body.bidMode),
      lotId: body.lotId,
      message: 'This bid request was already processed.',
      originalStatus: body.originalStatus,
      requestId: safeResponseRequestId(body),
      status: 'duplicate',
    };

    if (body.acceptedAmount !== undefined) {
      duplicate.acceptedAmount = body.acceptedAmount;
    }

    if (body.bidId !== undefined) {
      duplicate.bidId = body.bidId;
    }

    if (body.currency !== undefined) {
      duplicate.currency = body.currency;
    }

    if (body.currentBidAmount !== undefined) {
      duplicate.currentBidAmount = body.currentBidAmount;
    }

    if (body.effectiveCloseAt !== undefined) {
      duplicate.effectiveCloseAt = body.effectiveCloseAt;
    }

    if (body.isCurrentLeader !== undefined) {
      duplicate.isCurrentLeader = body.isCurrentLeader;
    }

    if (body.nextRequiredBidAmount !== undefined) {
      duplicate.nextRequiredBidAmount = body.nextRequiredBidAmount;
    }

    if (body.previousLeadingRegistrationChanged !== undefined) {
      duplicate.previousLeadingRegistrationChanged = body.previousLeadingRegistrationChanged;
    }

    if (body.reason !== undefined) {
      duplicate.reason = body.reason;
    }

    if (isRecord(body.softClose)) {
      duplicate.softClose = parseSoftCloseResult(body.softClose);
    }

    if (isRecord(body.trailingClose)) {
      duplicate.trailingClose = parseTrailingCloseResult(body.trailingClose);
    }

    if (isRecord(body.winningLotCount)) {
      duplicate.winningLotCount = parseWinningLotCount(body.winningLotCount);
    }

    return duplicate;
  }

  if (body.status === 'rejected') {
    if (
      typeof body.lotId !== 'string' ||
      typeof body.auctionId !== 'string' ||
      typeof body.reason !== 'string' ||
      typeof body.message !== 'string' ||
      !(typeof body.currentBidAmount === 'string' || body.currentBidAmount === undefined) ||
      !(
        typeof body.nextRequiredBidAmount === 'string' || body.nextRequiredBidAmount === undefined
      ) ||
      !(typeof body.effectiveCloseAt === 'string' || body.effectiveCloseAt === undefined)
    ) {
      throw new Error('Invalid bid placement response.');
    }

    return {
      auctionId: body.auctionId,
      bidMode: parseBidMode(body.bidMode),
      currentBidAmount: body.currentBidAmount,
      effectiveCloseAt: body.effectiveCloseAt,
      lotId: body.lotId,
      message: bidderSafeBidRejectionMessage(body.reason, body.message),
      nextRequiredBidAmount: body.nextRequiredBidAmount,
      reason: body.reason,
      requestId: safeResponseRequestId(body),
      status: body.status,
      winningLotCount: isRecord(body.winningLotCount)
        ? parseWinningLotCount(body.winningLotCount)
        : undefined,
    };
  }

  throw new Error('Invalid bid placement response.');
}

function parseSoftCloseResult(value: unknown): BidderSoftCloseResult {
  if (
    !isRecord(value) ||
    typeof value.extended !== 'boolean' ||
    typeof value.previousEffectiveCloseAt !== 'string' ||
    typeof value.effectiveCloseAt !== 'string' ||
    typeof value.extensionCount !== 'number'
  ) {
    throw new Error('Invalid bid placement response.');
  }

  return {
    effectiveCloseAt: value.effectiveCloseAt,
    extended: value.extended,
    extensionCount: value.extensionCount,
    previousEffectiveCloseAt: value.previousEffectiveCloseAt,
  };
}

function parseTrailingCloseResult(value: unknown): BidderTrailingCloseResult {
  if (
    !isRecord(value) ||
    typeof value.enabled !== 'boolean' ||
    typeof value.extended !== 'boolean' ||
    typeof value.previousEffectiveCloseAt !== 'string' ||
    typeof value.effectiveCloseAt !== 'string' ||
    !(value.extensionCount === null || typeof value.extensionCount === 'number')
  ) {
    throw new Error('Invalid bid placement response.');
  }

  return {
    effectiveCloseAt: value.effectiveCloseAt,
    enabled: value.enabled,
    extended: value.extended,
    extensionCount: value.extensionCount,
    previousEffectiveCloseAt: value.previousEffectiveCloseAt,
  };
}

function parseWinningLotCount(value: unknown): BidderWinningLotCount {
  if (
    !isRecord(value) ||
    typeof value.currentLeadingLotCount !== 'number' ||
    typeof value.soldLotCount !== 'number' ||
    typeof value.totalWinningLotCount !== 'number' ||
    !(typeof value.maxWinningLotLimit === 'number' || value.maxWinningLotLimit === null) ||
    typeof value.isLimitReached !== 'boolean' ||
    typeof value.isLimitUnlimited !== 'boolean'
  ) {
    throw new Error('Invalid bid placement response.');
  }

  return {
    currentLeadingLotCount: value.currentLeadingLotCount,
    isLimitReached: value.isLimitReached,
    isLimitUnlimited: value.isLimitUnlimited,
    maxWinningLotLimit: value.maxWinningLotLimit,
    soldLotCount: value.soldLotCount,
    totalWinningLotCount: value.totalWinningLotCount,
  };
}

function parseTenant(value: unknown): PublicTenantBranding {
  if (
    !isRecord(value) ||
    typeof value.tenantId !== 'string' ||
    typeof value.slug !== 'string' ||
    typeof value.companyName !== 'string' ||
    typeof value.publicDisplayName !== 'string' ||
    !nullableString(value.publicBrandColor) ||
    !nullableString(value.publicAccentColor) ||
    typeof value.hostname !== 'string'
  ) {
    throw new Error('Invalid public tenant response.');
  }

  return {
    companyName: value.companyName,
    hostname: value.hostname,
    publicAccentColor: value.publicAccentColor,
    publicBrandColor: value.publicBrandColor,
    publicDisplayName: value.publicDisplayName,
    slug: value.slug,
    tenantId: value.tenantId,
  };
}

function parseAuction(value: unknown): PublicAuction {
  if (
    !isRecord(value) ||
    typeof value.auctionId !== 'string' ||
    typeof value.title !== 'string' ||
    !nullableString(value.description) ||
    typeof value.timezone !== 'string' ||
    typeof value.currency !== 'string' ||
    typeof value.biddingOpensAt !== 'string' ||
    typeof value.biddingClosesAt !== 'string' ||
    value.status !== 'published' ||
    !nullableString(value.publishedAt)
  ) {
    throw new Error('Invalid public auction response.');
  }

  return {
    auctionId: value.auctionId,
    biddingClosesAt: value.biddingClosesAt,
    biddingOpensAt: value.biddingOpensAt,
    currency: value.currency,
    description: value.description,
    publishedAt: value.publishedAt,
    status: value.status,
    timezone: value.timezone,
    title: value.title,
  };
}

function parseLot(value: unknown): PublicLot {
  if (
    !isRecord(value) ||
    typeof value.lotId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.lotNumber !== 'string' ||
    typeof value.title !== 'string' ||
    !nullableString(value.description) ||
    !nullableString(value.category) ||
    typeof value.openingBidAmount !== 'string' ||
    typeof value.minimumBidIncrement !== 'string' ||
    typeof value.currentBidIncrement !== 'string' ||
    typeof value.nextRequiredBid !== 'string' ||
    !nullableString(value.currentBidAmount) ||
    typeof value.scheduledCloseAt !== 'string' ||
    typeof value.effectiveCloseAt !== 'string' ||
    value.status !== 'published'
  ) {
    throw new Error('Invalid public lot response.');
  }

  return {
    auctionId: value.auctionId,
    category: value.category,
    currentBidAmount: value.currentBidAmount,
    currentBidIncrement: value.currentBidIncrement,
    description: value.description,
    effectiveCloseAt: value.effectiveCloseAt,
    lotId: value.lotId,
    lotNumber: value.lotNumber,
    minimumBidIncrement: value.minimumBidIncrement,
    nextRequiredBid: value.nextRequiredBid,
    openingBidAmount: value.openingBidAmount,
    scheduledCloseAt: value.scheduledCloseAt,
    status: value.status,
    title: value.title,
  };
}

function parseBidderProfile(value: unknown): BidderProfile {
  if (
    !isRecord(value) ||
    typeof value.bidderProfileId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.firstName !== 'string' ||
    typeof value.lastName !== 'string' ||
    typeof value.email !== 'string' ||
    !nullableString(value.phone) ||
    !nullableString(value.country) ||
    !nullableBidderAddress(value.address) ||
    !bidderProfileStatus(value.status) ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new Error('Invalid bidder profile response.');
  }

  return {
    address: value.address,
    bidderProfileId: value.bidderProfileId,
    country: value.country,
    createdAt: value.createdAt,
    email: value.email,
    firstName: value.firstName,
    lastName: value.lastName,
    phone: value.phone,
    status: value.status,
    tenantId: value.tenantId,
    updatedAt: value.updatedAt,
  };
}

function parseBidderAuctionRegistration(value: unknown): BidderAuctionRegistration {
  if (
    !isRecord(value) ||
    typeof value.auctionRegistrationId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.bidderProfileId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    !bidderRegistrationStatus(value.registrationStatus) ||
    !nullableString(value.acceptedTermsAt) ||
    typeof value.proofStatus !== 'string' ||
    typeof value.depositStatus !== 'string' ||
    typeof value.readinessStatus !== 'string' ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new Error('Invalid bidder auction registration response.');
  }

  return {
    acceptedTermsAt: value.acceptedTermsAt,
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    bidderProfileId: value.bidderProfileId,
    createdAt: value.createdAt,
    depositStatus: value.depositStatus,
    proofStatus: value.proofStatus,
    readinessStatus: value.readinessStatus,
    registrationStatus: value.registrationStatus,
    tenantId: value.tenantId,
    updatedAt: value.updatedAt,
  };
}

function parseProofUploadRequest(value: unknown): BidderProofUploadRequest {
  if (
    !isRecord(value) ||
    value.method !== 'PUT' ||
    typeof value.uploadUrl !== 'string' ||
    typeof value.expiresInSeconds !== 'number' ||
    typeof value.proofUploadReference !== 'string'
  ) {
    throw new Error('Invalid proof upload URL response.');
  }

  return {
    expiresInSeconds: value.expiresInSeconds,
    method: value.method,
    proofUploadReference: value.proofUploadReference,
    uploadUrl: value.uploadUrl,
  };
}

function parseProofUpload(value: unknown): BidderProofUpload {
  if (
    !isRecord(value) ||
    typeof value.proofUploadId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.auctionRegistrationId !== 'string' ||
    typeof value.bidderProfileId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    !nullableString(value.originalFilename) ||
    !nullableString(value.mimeType) ||
    !(typeof value.fileSizeBytes === 'number' || value.fileSizeBytes === null) ||
    !nullableString(value.checksumSha256) ||
    typeof value.status !== 'string' ||
    typeof value.uploadedAt !== 'string' ||
    typeof value.createdAt !== 'string'
  ) {
    throw new Error('Invalid proof upload response.');
  }

  return {
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    bidderProfileId: value.bidderProfileId,
    checksumSha256: value.checksumSha256,
    createdAt: value.createdAt,
    fileSizeBytes: value.fileSizeBytes,
    mimeType: value.mimeType,
    originalFilename: value.originalFilename,
    proofUploadId: value.proofUploadId,
    status: value.status,
    tenantId: value.tenantId,
    uploadedAt: value.uploadedAt,
  };
}

function parseBidderReadiness(value: unknown): BidderReadinessSummary {
  if (
    !isRecord(value) ||
    typeof value.auctionRegistrationId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.bidderProfileId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.registrationStatus !== 'string' ||
    typeof value.readinessStatus !== 'string' ||
    !Array.isArray(value.blockers) ||
    !isRecord(value.terms) ||
    typeof value.terms.accepted !== 'boolean' ||
    !nullableString(value.terms.acceptedAt) ||
    !isRecord(value.proof) ||
    typeof value.proof.status !== 'string' ||
    !isRecord(value.deposit) ||
    typeof value.deposit.status !== 'string' ||
    !nullableString(value.deposit.verifiedAmount) ||
    !nullableString(value.deposit.verifiedCurrency) ||
    !isRecord(value.limit) ||
    typeof value.limit.isUnlimited !== 'boolean' ||
    !(
      typeof value.limit.maxWinningLotLimit === 'number' || value.limit.maxWinningLotLimit === null
    ) ||
    !isRecord(value.counts) ||
    typeof value.counts.currentLeadingLotCount !== 'number' ||
    typeof value.counts.soldLotCount !== 'number' ||
    typeof value.counts.totalWinningLotCount !== 'number'
  ) {
    throw new Error('Invalid bidder readiness response.');
  }

  return {
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    bidderProfileId: value.bidderProfileId,
    blockers: value.blockers.map(parseBidderReadinessBlocker),
    counts: {
      currentLeadingLotCount: value.counts.currentLeadingLotCount,
      soldLotCount: value.counts.soldLotCount,
      totalWinningLotCount: value.counts.totalWinningLotCount,
    },
    deposit: {
      status: value.deposit.status,
      verifiedAmount: value.deposit.verifiedAmount,
      verifiedCurrency: value.deposit.verifiedCurrency,
    },
    limit: {
      isUnlimited: value.limit.isUnlimited,
      maxWinningLotLimit: value.limit.maxWinningLotLimit,
    },
    proof: {
      status: value.proof.status,
    },
    readinessStatus: value.readinessStatus,
    registrationStatus: value.registrationStatus,
    tenantId: value.tenantId,
    terms: {
      accepted: value.terms.accepted,
      acceptedAt: value.terms.acceptedAt,
    },
  };
}

function parseBidderReadinessBlocker(value: unknown): BidderReadinessBlocker {
  if (!isRecord(value) || typeof value.code !== 'string' || typeof value.message !== 'string') {
    throw new Error('Invalid bidder readiness response.');
  }

  return {
    code: value.code,
    message: value.message,
  };
}

function renderAuctionSummary(auction: PublicAuction): string {
  return [
    '<article data-public-auction>',
    `<h2>${escapeHtml(auction.title)}</h2>`,
    auction.description ? `<p>${escapeHtml(auction.description)}</p>` : '',
    `<p>${escapeHtml(auction.biddingOpensAt)} - ${escapeHtml(auction.biddingClosesAt)}</p>`,
    '</article>',
  ].join('');
}

function renderLotSummary(lot: PublicLot): string {
  return [
    '<article data-public-lot>',
    `<h2>${escapeHtml(lot.lotNumber)} ${escapeHtml(lot.title)}</h2>`,
    lot.description ? `<p>${escapeHtml(lot.description)}</p>` : '',
    `<p>Opening bid: ${escapeHtml(lot.openingBidAmount)}</p>`,
    '</article>',
  ].join('');
}

function bidderRegistrationHeading(status: BidderRegistrationShellStatus): string {
  if (status === 'registered') {
    return 'Registered';
  }

  if (status === 'terms-required') {
    return 'Terms required';
  }

  return 'Registration pending';
}

function bidderProofUploadHeading(status: BidderProofUploadStatus): string {
  switch (status) {
    case 'no-proof-required':
      return 'No proof required';
    case 'proof-required':
      return 'Proof required';
    case 'upload-ready':
      return 'Upload ready';
    case 'upload-in-progress':
      return 'Upload in progress';
    case 'upload-complete':
      return 'Upload complete';
    case 'pending-review':
      return 'Pending review';
    case 'verified':
      return 'Deposit verified';
    case 'rejected':
      return 'Proof rejected';
    case 'resubmission-requested':
      return 'Resubmission requested';
    default:
      return 'Proof upload';
  }
}

function bidderProofUploadMessage(status: BidderProofUploadStatus): string {
  switch (status) {
    case 'no-proof-required':
      return 'This auction registration does not currently require proof of payment.';
    case 'proof-required':
      return 'Choose a PDF, JPEG, or PNG proof document up to 10 MB.';
    case 'upload-ready':
      return 'A private upload link is ready. The raw link is not displayed here.';
    case 'upload-in-progress':
      return 'Your proof document is uploading.';
    case 'upload-complete':
      return 'Your proof document was received and is waiting for review.';
    case 'pending-review':
      return 'Your proof has been uploaded and is waiting for staff review.';
    case 'verified':
      return 'Your deposit has been verified for this registration.';
    case 'rejected':
      return 'Your proof was rejected. Upload a corrected document if requested.';
    case 'resubmission-requested':
      return 'Staff requested a replacement proof document.';
    default:
      return 'Proof upload is unavailable right now.';
  }
}

function bidderReadinessHeading(status: BidderReadinessShellStatus): string {
  switch (status) {
    case 'ready':
      return 'Ready';
    case 'unlimited':
      return 'Ready with unlimited limit';
    case 'awaiting-review':
      return 'Awaiting review';
    case 'blocked':
      return 'Registration blocked';
    case 'rejected':
      return 'Registration rejected';
    case 'limit-zero':
      return 'Limit not approved';
    case 'limit-reached':
      return 'Limit reached';
    default:
      return 'Readiness';
  }
}

function bidderReadinessMessage(status: BidderReadinessShellStatus): string {
  switch (status) {
    case 'ready':
      return 'Your registration is ready for this auction.';
    case 'unlimited':
      return 'Your registration is ready and has an explicit unlimited winning-lot limit.';
    case 'awaiting-review':
      return 'Your registration is waiting for required review or approval.';
    case 'blocked':
      return 'Your registration is blocked pending staff review.';
    case 'rejected':
      return 'Your registration was not approved.';
    case 'limit-zero':
      return 'Your winning-lot limit has not been approved for this auction.';
    case 'limit-reached':
      return 'You have reached your approved winning-lot limit for this auction.';
    default:
      return 'Readiness is unavailable right now.';
  }
}

function bidderReadinessLimitText(readiness: BidderReadinessSummary): string {
  if (readiness.limit.isUnlimited) {
    return 'Unlimited';
  }

  if (readiness.limit.maxWinningLotLimit === null) {
    return 'Not approved';
  }

  return String(readiness.limit.maxWinningLotLimit);
}

function renderBidFormStatusMessage(state: BidderBidFormShellState): string {
  switch (state.status) {
    case 'winning':
      return `<p data-bid-result="winning">${escapeHtml(
        state.acceptedBid?.message || 'You are currently winning this lot.',
      )}</p>`;
    case 'outbid':
      return '<p data-bid-result="outbid">You have been outbid on this lot.</p>';
    case 'accepted':
      return `<p data-bid-result="accepted">${escapeHtml(
        state.acceptedBid?.message || 'Your bid was accepted.',
      )}</p>`;
    case 'duplicate':
      return [
        `<p data-bid-result="duplicate">${escapeHtml(
          state.duplicateBid?.message || 'This bid request was already processed.',
        )}</p>`,
        state.duplicateBid?.originalStatus
          ? `<p data-bid-original-status="${escapeHtml(
              state.duplicateBid.originalStatus,
            )}">Original result: ${escapeHtml(state.duplicateBid.originalStatus)}</p>`
          : '',
        state.duplicateBid?.reason
          ? `<p data-bid-reason="${escapeHtml(state.duplicateBid.reason)}">Reason code: ${escapeHtml(
              state.duplicateBid.reason,
            )}</p>`
          : '',
      ].join('');
    case 'rejected':
      return [
        `<p data-bid-result="rejected">${escapeHtml(
          state.rejectedBid?.message || 'Your bid was not accepted.',
        )}</p>`,
        state.rejectedBid?.reason
          ? `<p data-bid-reason="${escapeHtml(state.rejectedBid.reason)}">Reason code: ${escapeHtml(
              state.rejectedBid.reason,
            )}</p>`
          : '',
      ].join('');
    case 'not-registered':
      return '<p>You are not registered for this auction yet.</p>';
    case 'not-ready':
      return '<p>Your registration is not ready for bidding yet.</p>';
    case 'submitting':
      return '<p>Submitting bid.</p>';
    default:
      return '<p>Your registration is ready for this lot.</p>';
  }
}

function renderBidFormSoftCloseStatus(state: BidderBidFormShellState): string {
  const softClose = bidderBidFormSoftCloseResult(state);
  const status = bidderBidFormSoftCloseDisplayStatus(state);

  if (!softClose || status === 'none') {
    return '';
  }

  return [
    `<section data-bid-soft-close-status="${escapeHtml(status)}">`,
    status === 'extended'
      ? `<p data-bid-soft-close-extended>Lot closing time extended to ${escapeHtml(
          softClose.effectiveCloseAt,
        )}.</p>`
      : '',
    '<dl>',
    `<dt>Soft-close extensions</dt><dd>${escapeHtml(String(softClose.extensionCount))}</dd>`,
    `<dt>Effective close time</dt><dd>${escapeHtml(softClose.effectiveCloseAt)}</dd>`,
    '</dl>',
    '</section>',
  ].join('');
}

function renderBidFormTrailingCloseStatus(state: BidderBidFormShellState): string {
  const trailingClose = bidderBidFormTrailingCloseResult(state);

  if (!trailingClose?.enabled) {
    return '';
  }

  return [
    `<section data-bid-trailing-close-status="${trailingClose.extended ? 'extended' : 'not-extended'}">`,
    trailingClose.extended
      ? `<p data-bid-trailing-close-extended>Auction closing time extended to ${escapeHtml(
          trailingClose.effectiveCloseAt,
        )} after an accepted bid in the trailing-close window.</p>`
      : '<p>This auction uses global trailing close.</p>',
    '<dl>',
    `<dt>Global trailing-close extensions</dt><dd>${escapeHtml(String(trailingClose.extensionCount ?? 0))}</dd>`,
    `<dt>Effective close time</dt><dd>${escapeHtml(trailingClose.effectiveCloseAt)}</dd>`,
    '</dl>',
    '</section>',
  ].join('');
}

function bidderLotStateMessage(
  status: NonNullable<BidderLotState['bidderState']>['status'],
): string {
  switch (status) {
    case 'winning':
      return 'You are currently winning this lot.';
    case 'outbid':
      return 'You are not currently leading this lot.';
    case 'limit_reached':
      return 'You have reached your approved winning-lot limit.';
    case 'not_eligible':
      return 'You are not eligible to bid on this lot right now.';
  }
}

function isFinalLotState(lotState: BidderLotState): boolean {
  return (
    lotState.displayStatus === 'sold' ||
    lotState.displayStatus === 'passed' ||
    lotState.displayStatus === 'withdrawn' ||
    lotState.displayStatus === 'archived'
  );
}

function isBidderLotOutcomeState(lotState: BidderLotState): boolean {
  return lotState.displayStatus === 'sold' || lotState.displayStatus === 'passed';
}

function renderBidderBidFormLotStateMessage(lotState: BidderLotState): string {
  if (lotState.displayStatus === 'finalizing') {
    return `<section data-bid-lot-state="finalizing"><p>${escapeHtml(lotState.message)}</p></section>`;
  }

  if (lotState.displayStatus === 'sold') {
    const winnerMessage =
      lotState.currentLeader.isAuthenticatedBidder || lotState.bidderState?.isCurrentLeader
        ? '<p data-bidder-lot-outcome="won">You won this lot.</p>'
        : '';

    return `<section data-bid-lot-state="sold"><p>${escapeHtml(
      lotState.message,
    )}</p>${winnerMessage}</section>`;
  }

  if (lotState.displayStatus === 'passed') {
    return `<section data-bid-lot-state="passed"><p>${escapeHtml(lotState.message)}</p></section>`;
  }

  if (!lotState.canAcceptBids) {
    return `<section data-bid-lot-state="${escapeHtml(lotState.displayStatus)}"><p>${escapeHtml(
      lotState.message,
    )}</p></section>`;
  }

  return '';
}

function renderBidFormLimitStatus(state: BidderBidFormShellState): string {
  const status = bidderBidFormLimitStatus(state);
  const count =
    state.rejectedBid?.winningLotCount ||
    state.acceptedBid?.winningLotCount ||
    state.duplicateBid?.winningLotCount ||
    (state.readiness ? winningLotCountFromReadiness(state.readiness) : undefined);

  if (status === 'unknown' || !count) {
    return '';
  }

  return [
    `<section data-bid-limit-status="${escapeHtml(status)}">`,
    `<p>${escapeHtml(bidderBidLimitStatusMessage(status))}</p>`,
    '<dl>',
    `<dt>Winning lots</dt><dd>${escapeHtml(String(count.totalWinningLotCount))}</dd>`,
    `<dt>Current leading lots</dt><dd>${escapeHtml(String(count.currentLeadingLotCount))}</dd>`,
    `<dt>Sold lots</dt><dd>${escapeHtml(String(count.soldLotCount))}</dd>`,
    `<dt>Winning-lot limit</dt><dd>${escapeHtml(bidderBidLimitText(count))}</dd>`,
    '</dl>',
    '</section>',
  ].join('');
}

function bidderBidLimitStatusMessage(status: BidderBidLimitStatus): string {
  switch (status) {
    case 'unlimited':
      return 'Your registration has an unlimited winning-lot limit for this auction.';
    case 'limit-zero':
      return 'Your bidding limit has not been approved yet.';
    case 'at-limit':
    case 'limit-reached':
      return 'You have reached your approved winning-lot limit for this auction.';
    case 'limit-reached-after-bid':
      return 'Your bid was accepted and you have reached your approved winning-lot limit.';
    case 'below-limit':
      return 'Your registration is below its approved winning-lot limit.';
    default:
      return 'Winning-lot limit status is unavailable.';
  }
}

function bidderBidLimitText(count: BidderWinningLotCount): string {
  if (count.isLimitUnlimited) {
    return 'Unlimited';
  }

  if (count.maxWinningLotLimit === null) {
    return 'Not approved';
  }

  return String(count.maxWinningLotLimit);
}

function winningLotCountFromReadiness(readiness: BidderReadinessSummary): BidderWinningLotCount {
  return {
    currentLeadingLotCount: readiness.counts.currentLeadingLotCount,
    isLimitReached:
      !readiness.limit.isUnlimited &&
      readiness.limit.maxWinningLotLimit !== null &&
      readiness.limit.maxWinningLotLimit > 0 &&
      readiness.counts.totalWinningLotCount >= readiness.limit.maxWinningLotLimit,
    isLimitUnlimited: readiness.limit.isUnlimited,
    maxWinningLotLimit: readiness.limit.maxWinningLotLimit,
    soldLotCount: readiness.counts.soldLotCount,
    totalWinningLotCount: readiness.counts.totalWinningLotCount,
  };
}

function lotFromBidResult(
  lot: PublicLot,
  result: DuplicateBidResult | RejectedBidResult,
): PublicLot {
  return {
    ...lot,
    currentBidAmount:
      result.currentBidAmount === undefined ? lot.currentBidAmount : result.currentBidAmount,
    effectiveCloseAt: result.effectiveCloseAt || lot.effectiveCloseAt,
  };
}

function lotFromSoftClose(lot: PublicLot, softClose?: BidderSoftCloseResult): PublicLot {
  if (!softClose?.extended) {
    return lot;
  }

  return {
    ...lot,
    effectiveCloseAt: softClose.effectiveCloseAt,
  };
}

function lotFromTrailingClose(
  lot: PublicLot,
  trailingClose?: BidderTrailingCloseResult,
): PublicLot {
  if (!trailingClose?.enabled) {
    return lot;
  }

  return {
    ...lot,
    effectiveCloseAt: trailingClose.effectiveCloseAt,
  };
}

function publicBrandStyle(tenant: PublicTenantBranding): string {
  const declarations = [
    tenant.publicBrandColor ? `--public-brand-color:${cssColor(tenant.publicBrandColor)}` : '',
    tenant.publicAccentColor ? `--public-accent-color:${cssColor(tenant.publicAccentColor)}` : '',
  ].filter(Boolean);

  return declarations.length > 0 ? ` style="${declarations.join(';')}"` : '';
}

function cssColor(value: string): string {
  return /^#[0-9A-Fa-f]{6}$/.test(value) ? value : '#1f6feb';
}

function requireTenant(tenant: PublicTenantBranding | undefined): PublicTenantBranding {
  if (!tenant) {
    throw new Error('Public tenant is required for rendering.');
  }

  return tenant;
}

function requireAuction(auction: PublicAuction | undefined): PublicAuction {
  if (!auction) {
    throw new Error('Public auction is required for rendering.');
  }

  return auction;
}

function requireLot(lot: PublicLot | undefined): PublicLot {
  if (!lot) {
    throw new Error('Public lot is required for rendering.');
  }

  return lot;
}

function requireBidderProfile(profile: BidderProfile | undefined): BidderProfile {
  if (!profile) {
    throw new Error('Bidder profile is required for rendering.');
  }

  return profile;
}

function requireBidderAuctionRegistration(
  registration: BidderAuctionRegistration | undefined,
): BidderAuctionRegistration {
  if (!registration) {
    throw new Error('Bidder auction registration is required for rendering.');
  }

  return registration;
}

function requireBidderReadiness(
  readiness: BidderReadinessSummary | undefined,
): BidderReadinessSummary {
  if (!readiness) {
    throw new Error('Bidder readiness is required for rendering.');
  }

  return readiness;
}

function bidderProfileStatus(value: unknown): value is BidderProfile['status'] {
  return value === 'active' || value === 'closed' || value === 'suspended';
}

function bidderRegistrationStatus(
  value: unknown,
): value is BidderAuctionRegistration['registrationStatus'] {
  return (
    value === 'approved' ||
    value === 'awaiting_deposit' ||
    value === 'awaiting_review' ||
    value === 'blocked' ||
    value === 'pending' ||
    value === 'rejected'
  );
}

function moneyToMinorUnits(value: string): bigint {
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?$/.exec(value);

  if (!match) {
    throw new Error('Invalid money value.');
  }

  return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
}

function safeResponseRequestId(body: Record<string, unknown>): string | undefined {
  return typeof body.request_id === 'string'
    ? body.request_id
    : typeof body.requestId === 'string'
      ? body.requestId
      : undefined;
}

function parseBidMode(value: unknown): BidderBidMode {
  return value === 'proxy' ? 'proxy' : 'manual';
}

function nullableBidderAddress(value: unknown): value is BidderAddress | null {
  if (value === null) {
    return true;
  }

  if (!isRecord(value)) {
    return false;
  }

  const allowedKeys = new Set(['city', 'country', 'line1', 'line2', 'postalCode', 'state']);

  return Object.entries(value).every(
    ([key, field]) => allowedKeys.has(key) && typeof field === 'string',
  );
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
