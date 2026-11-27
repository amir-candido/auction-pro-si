import {
  appEnvironment,
  createPollingController,
  isLocalOrTestEnvironment,
  staffCognitoConfig,
  type AppEnvironment,
  type JsonValue,
  type PollingController,
} from '../../../packages/shared/src/index.ts';

type StaffAuthStatus = 'authenticated' | 'error' | 'loading' | 'unauthenticated';
const moneyPattern = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;
type StaffAuctionSetupStatus =
  'created' | 'empty' | 'error' | 'idle' | 'loading' | 'ready' | 'validation-error';
type StaffLotSetupStatus =
  'created' | 'empty' | 'error' | 'idle' | 'loading' | 'ready' | 'validation-error';
type StaffBulkLotImportStatus =
  | 'api-error'
  | 'empty'
  | 'idle'
  | 'invalid-file'
  | 'loading'
  | 'ready'
  | 'success'
  | 'unauthorized';
type StaffProofReviewQueueStatus =
  | 'empty'
  | 'error'
  | 'loading'
  | 'not-found'
  | 'pending-review'
  | 'rejected-resubmission'
  | 'tenant-missing'
  | 'unauthorized'
  | 'verified';
type StaffProofReviewDetailStatus =
  | 'action-complete'
  | 'error'
  | 'loading'
  | 'not-found'
  | 'ready'
  | 'tenant-missing'
  | 'unauthorized'
  | 'view-url-ready';
type StaffReadinessStatus =
  | 'awaiting-review'
  | 'blocked'
  | 'empty'
  | 'error'
  | 'limit-reached'
  | 'limit-zero'
  | 'loading'
  | 'not-found'
  | 'ready'
  | 'rejected'
  | 'tenant-missing'
  | 'unauthorized'
  | 'unlimited';
type StaffReadinessDetailStatus = StaffReadinessStatus | 'action-complete';
type StaffReadinessLimitIndicatorStatus =
  'at-limit' | 'below-limit' | 'limit-reached' | 'limit-zero' | 'unlimited';
type StaffBidAttemptStatus =
  'empty' | 'error' | 'loading' | 'not-found' | 'ready' | 'tenant-missing' | 'unauthorized';
type StaffAuditViewerStatus = StaffBidAttemptStatus;
type StaffExportType = 'auction-results' | 'bidder-registrations' | 'lot-results';
type StaffExportStatus =
  'downloading' | 'failed' | 'forbidden' | 'idle' | 'preparing' | 'tenant-missing';
type StaffTenantSelectorStatus = 'empty' | 'error' | 'idle' | 'loading' | 'ready';
type StaffAuctionSummaryPollingStatus =
  | 'error'
  | 'final'
  | 'loading'
  | 'not-found'
  | 'ready'
  | 'retrying'
  | 'tenant-missing'
  | 'unauthorized';
type StaffDashboardSummaryPollingStatus = StaffAuctionSummaryPollingStatus;

interface StaffWebFetchResponse {
  json(): Promise<unknown>;
  ok: boolean;
  status: number;
  text?: () => Promise<string>;
}

interface StaffWebFetch {
  (
    url: string,
    init: { body?: string; headers: Record<string, string>; method: 'GET' | 'POST' },
  ): Promise<StaffWebFetchResponse>;
}

class StaffWebApiError extends Error {
  readonly requestId?: string;

  constructor(message: string, requestId?: string) {
    super(message);
    this.name = 'StaffWebApiError';
    this.requestId = requestId;
  }
}

export interface StaffWebConfig {
  allowDevBearerToken: boolean;
  apiBaseUrl: string;
  appEnv: AppEnvironment;
  cognitoAppClientId?: string;
  cognitoHostedUiBaseUrl?: string;
  loginRedirectUri?: string;
  logoutRedirectUri?: string;
  webSocketUrl?: string;
}

export interface StaffWebUser {
  email: string;
  firstName: string | null;
  id: string;
  lastName: string | null;
  status: 'active';
}

export interface StaffWebTenant {
  companyName: string;
  membershipId: string;
  role: 'account_owner' | 'auction_manager' | 'finance_staff' | 'support_operator';
  slug: string;
  tenantId: string;
}

export interface StaffWebAuction {
  auctionId: string;
  biddingClosesAt: string;
  biddingOpensAt: string;
  createdAt: string;
  currency: string;
  description: string | null;
  status: 'draft';
  tenantId: string;
  timezone: string;
  title: string;
  updatedAt: string;
}

export interface StaffWebAuctionCreateInput {
  biddingClosesAt: string;
  biddingOpensAt: string;
  currency: string;
  description?: string | null;
  timezone: string;
  title: string;
}

export interface StaffWebLot {
  auctionId: string;
  category: string | null;
  createdAt: string;
  description: string | null;
  effectiveCloseAt: string;
  lotId: string;
  lotNumber: string;
  minimumBidIncrement: string;
  openingBidAmount: string;
  scheduledCloseAt: string;
  status: 'draft';
  tenantId: string;
  title: string;
  updatedAt: string;
}

export interface StaffWebLotCreateInput {
  category?: string | null;
  description?: string | null;
  effectiveCloseAt: string;
  lotNumber: string;
  minimumBidIncrement: string;
  openingBidAmount: string;
  scheduledCloseAt: string;
  title: string;
}

export interface StaffWebProofUpload {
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

export interface StaffWebProofView {
  expiresInSeconds: number;
  method: 'GET';
  proofUpload: StaffWebProofUpload;
  viewUrl: string;
}

export interface StaffWebDepositReview {
  auctionId: string;
  auctionRegistrationId: string;
  bidderProfileId: string;
  createdAt: string;
  decision: 'rejected' | 'resubmission_requested' | 'verified';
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

export interface StaffWebDepositReviewActionInput {
  decision: 'rejected' | 'resubmission_requested' | 'verified';
  paymentDate?: string | null;
  paymentReference?: string | null;
  reason?: string | null;
  reviewNotes?: string | null;
  verifiedAmount?: string | null;
  verifiedCurrency?: string | null;
}

export interface StaffWebReadinessRegistration {
  auctionId: string;
  auctionRegistrationId: string;
  bidder: {
    bidderProfileId: string;
    email: string;
    firstName: string;
    lastName: string;
    userId: string;
  };
  blockers: string[];
  counts: {
    currentLeadingLotCount: number;
    soldLotCount: number;
    totalWinningLotCount: number;
  };
  deposit: {
    latestDecision: string | null;
    latestReviewedAt: string | null;
    status: string;
    verifiedAmount: string | null;
    verifiedCurrency: string | null;
  };
  limit: {
    isLimitReached: boolean;
    isUnlimited: boolean;
    maxWinningLotLimit: number | null;
  };
  manualBlock: {
    blocked: boolean;
    reason: string | null;
  };
  proof: {
    latestUpload: {
      fileSizeBytes: number | null;
      mimeType: string | null;
      originalFilename: string | null;
      proofUploadId: string | null;
      status: string | null;
      uploadedAt: string | null;
    };
    status: string;
  };
  readinessStatus: string;
  registrationStatus: string;
  review: {
    reviewedAt: string | null;
    reviewedByUserId: string | null;
    staffNotes: string | null;
  };
  tenantId: string;
  terms: {
    accepted: boolean;
    acceptedAt: string | null;
  };
}

export interface StaffWebBidAttempt {
  attemptedAmount: string | null;
  auctionId: string;
  auctionRegistrationId: string | null;
  bidAttemptId: string;
  bidderProfileId: string | null;
  currency: string | null;
  idempotencyKey: string | null;
  lotId: string;
  rejectionReason: string | null;
  status: string;
  submittedAt: string;
  tenantId: string;
}

export interface StaffAuctionSummary {
  auction: {
    auctionId: string;
    biddingClosesAt: string;
    biddingOpensAt: string;
    currency: string;
    effectiveCloseAt: string | null;
    status: string;
    tenantId: string;
    timezone: string;
    title: string;
    trailingClose: {
      enabled: boolean;
      extensionCount: number;
      reason: 'accepted_bid_in_trailing_window' | 'not_extended';
    };
  };
  liveLots: Array<{
    bidCount: number;
    canAcceptBids: boolean;
    currentBidAmount: string | null;
    currentBidIncrement: string;
    currentLeader: {
      isPresent: boolean;
    };
    displayStatus: string;
    effectiveCloseAt: string;
    lotId: string;
    lotNumber: string;
    nextRequiredBid: string;
    softCloseExtensionCount: number;
    softCloseMaxExtensionsReached: boolean;
    storedStatus: string;
    title: string;
  }>;
  lotCounts: Record<string, number>;
  outcomeLots: Array<{
    displayStatus: string;
    effectiveCloseAt: string;
    finalOutcome: {
      finalSaleAmount: string | null;
      finalizedAt: string | null;
      winnerAuctionRegistrationId: string | null;
      winnerBidderProfileId: string | null;
    };
    lotId: string;
    lotNumber: string;
    storedStatus: string;
    title: string;
  }>;
  serverTime: string;
  signals: {
    finalizingLotCount: number;
    liveLotCount: number;
    overdueOpenLotCount: number;
  };
  overdueOpenLots: Array<{
    auctionId: string;
    effectiveCloseAt: string;
    lotId: string;
    message: string;
    secondsSinceDue: number;
    tenantId: string;
  }>;
}

export interface StaffDashboardSummary {
  auctionStatus: StaffAuctionSummary['auction'];
  awaitingReviewQueue: StaffDashboardRegistrationSummary[];
  bidderReadinessCounts: {
    awaitingReview: number;
    blocked: number;
    limitReached: number;
    ready: number;
  };
  blockedBidders: StaffDashboardRegistrationSummary[];
  closeWorkerHealth: {
    checkedAt: string;
    source: string;
    status: 'healthy' | 'degraded' | 'no_signal';
  };
  failedEmailCount: {
    count: number;
    failed: number;
    retrying: number;
    source: string;
    status: 'available' | 'no_signal';
  };
  failedEmailSummary: {
    backlogCount: number;
    failedCount: number;
    recentFailedRows: StaffDashboardFailedEmailRow[];
    retryingCount: number;
    source: string;
    status: 'available' | 'no_signal';
  };
  limitReachedBidders: StaffDashboardRegistrationSummary[];
  lotCounts: Record<string, number>;
  recentAcceptedBids: Array<{
    acceptedAt: string;
    amount: string;
    bidder: StaffDashboardBidActivityBidderSummary;
    lot: StaffDashboardLotSummary;
  }>;
  retainedRejectedBidAttempts: Array<{
    attemptedAt: string;
    bidder: StaffDashboardBidActivityBidderSummary | null;
    lot: StaffDashboardLotSummary;
    rejectionCode: string;
    rejectionMessage: string;
  }>;
  serverTime: string;
  overdueOpenLots: Array<{
    effectiveCloseAt: string;
    lot: StaffDashboardLotSummary;
    secondsSinceDue: number;
  }>;
}

export interface StaffDashboardBidderSummary {
  bidderProfileId: string;
  email: string;
  label: string;
}

export interface StaffDashboardBidActivityBidderSummary {
  label: string;
}

export interface StaffDashboardFailedEmailRow {
  auctionId: string | null;
  auctionRegistrationId: string | null;
  emailOutboxId: string;
  failedAt: string | null;
  lastError: string | null;
  lotId: string | null;
  notificationType: string;
  retryCount: number;
  templateKey: string;
}

export interface StaffDashboardLotSummary {
  lotId: string;
  lotNumber: string;
  title: string;
}

export interface StaffDashboardRegistrationSummary {
  auctionRegistrationId: string;
  bidder: StaffDashboardBidderSummary;
  blockers: string[];
  counts: {
    currentLeadingLotCount: number;
    soldLotCount: number;
    totalWinningLotCount: number;
  };
  limit: {
    isUnlimited: boolean;
    maxWinningLotLimit: number | null;
  };
  manualBlock: {
    blocked: boolean;
    reason: string | null;
  };
  readinessStatus: string;
  registrationStatus: string;
  updatedAt: string;
}

export interface StaffAuctionSummaryPollingState {
  error?: string;
  isStale: boolean;
  lastUpdatedAt?: string;
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffAuctionSummaryPollingStatus;
  summary?: StaffAuctionSummary;
}

export interface StaffDashboardSummaryPollingState {
  dashboardSummary?: StaffDashboardSummary;
  error?: string;
  isStale: boolean;
  lastUpdatedAt?: string;
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffDashboardSummaryPollingStatus;
}

export interface StaffAuctionSummaryPollingConfig {
  hiddenIntervalMs: number;
  visibleIntervalMs: number;
}

interface StaffVisibilitySource {
  addEventListener?: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener?: (type: 'visibilitychange', listener: () => void) => void;
  visibilityState: 'hidden' | 'visible';
}

export interface StaffAuctionSummaryPollerOptions {
  auctionId: string;
  bearerToken: string;
  config: StaffWebConfig;
  fetchImpl?: StaffWebFetch;
  hiddenIntervalMs?: number;
  now?: () => Date;
  onState?: (state: StaffAuctionSummaryPollingState) => void;
  selectedTenant: StaffWebTenant;
  setTimeoutImpl?: (callback: () => void, delayMs: number) => unknown;
  clearTimeoutImpl?: (timer: unknown) => void;
  visibilitySource?: StaffVisibilitySource;
  visibleIntervalMs?: number;
}

export interface StaffDashboardSummaryPollerOptions {
  auctionId: string;
  bearerToken: string;
  config: StaffWebConfig;
  fetchImpl?: StaffWebFetch;
  hiddenIntervalMs?: number;
  now?: () => Date;
  onState?: (state: StaffDashboardSummaryPollingState) => void;
  selectedTenant: StaffWebTenant;
  setTimeoutImpl?: (callback: () => void, delayMs: number) => unknown;
  clearTimeoutImpl?: (timer: unknown) => void;
  visibilitySource?: StaffVisibilitySource;
  visibleIntervalMs?: number;
}

export interface StaffAuctionSummaryPoller {
  getState(): StaffAuctionSummaryPollingState;
  handleVisibilityChange(): void;
  refreshNow(
    reason?: 'manual' | 'poll' | 'start' | 'visibility' | 'websocket-connect' | 'websocket-hint',
  ): Promise<void>;
  setIntervals(intervals: StaffAuctionSummaryPollingConfig): void;
  start(): Promise<void>;
  stop(): void;
}

export interface StaffDashboardSummaryPoller {
  getState(): StaffDashboardSummaryPollingState;
  handleVisibilityChange(): void;
  refreshNow(
    reason?: 'manual' | 'poll' | 'start' | 'visibility' | 'websocket-connect' | 'websocket-hint',
  ): Promise<void>;
  setIntervals(intervals: StaffAuctionSummaryPollingConfig): void;
  start(): Promise<void>;
  stop(): void;
}

export interface StaffBidAttemptFilters {
  auctionId?: string;
  bidderProfileId?: string;
  lotId?: string;
  rejectionReason?: string;
}

export interface StaffAuditFilters {
  action?: string;
  auctionId?: string;
  bidderProfileId?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  lotId?: string;
  offset?: number;
}

export interface StaffAuditEvent {
  action: string;
  actorUserId?: string | null;
  actorLabel: string | null;
  actorType: string;
  afterState: JsonValue | null;
  auctionId: string | null;
  auctionRegistrationId: string | null;
  beforeState: JsonValue | null;
  bidderProfileId: string | null;
  createdAt: string;
  lotId: string | null;
  metadata: JsonValue | null;
  reason: string | null;
  requestId: string | null;
  tenantId: string;
}

export interface StaffAuditPagination {
  limit: number;
  nextOffset: number | null;
  offset: number;
}

export interface StaffExportRequest {
  auctionId?: string;
  exportType: StaffExportType;
}

export interface StaffExportDownloadTarget {
  saveCsv(filename: string, csv: string): void | Promise<void>;
}

export interface StaffWebRegistrationDecisionInput {
  action: 'approve' | 'block' | 'reject' | 'unblock';
  reason?: string | null;
}

export interface StaffWebRegistrationLimitInput {
  isLimitUnlimited?: boolean;
  maxWinningLotLimit?: number | null;
  reason?: string | null;
}

export interface StaffAuthState {
  error?: string;
  requestId?: string;
  status: StaffAuthStatus;
  user?: StaffWebUser;
}

export interface StaffAuctionSetupState {
  auctions: StaffWebAuction[];
  createdAuction?: StaffWebAuction;
  error?: string;
  requestId?: string;
  selectedAuction?: StaffWebAuction;
  selectedTenant?: StaffWebTenant;
  status: StaffAuctionSetupStatus;
}

export interface StaffLotSetupState {
  createdLot?: StaffWebLot;
  error?: string;
  lots: StaffWebLot[];
  requestId?: string;
  selectedAuction?: StaffWebAuction;
  selectedTenant?: StaffWebTenant;
  status: StaffLotSetupStatus;
}

export interface StaffBulkLotImportError {
  code: string;
  fields?: string[];
  line: number;
}

export interface StaffBulkLotImportState {
  errors: StaffBulkLotImportError[];
  error?: string;
  requestId?: string;
  rowCount: number;
  selectedAuction?: StaffWebAuction;
  selectedTenant?: StaffWebTenant;
  status: StaffBulkLotImportStatus;
}

export interface StaffProofReviewQueueState {
  error?: string;
  proofUploads: StaffWebProofUpload[];
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffProofReviewQueueStatus;
}

export interface StaffProofReviewDetailState {
  actionReview?: StaffWebDepositReview;
  error?: string;
  proofUpload?: StaffWebProofUpload;
  proofView?: StaffWebProofView;
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffProofReviewDetailStatus;
}

export interface StaffReadinessListState {
  error?: string;
  registrations: StaffWebReadinessRegistration[];
  requestId?: string;
  selectedAuction?: StaffWebAuction;
  selectedTenant?: StaffWebTenant;
  status: StaffReadinessStatus;
}

export interface StaffReadinessDetailState {
  action?: 'approve' | 'block' | 'limit' | 'reject' | 'unblock';
  error?: string;
  registration?: StaffWebReadinessRegistration;
  requestId?: string;
  selectedAuction?: StaffWebAuction;
  selectedTenant?: StaffWebTenant;
  status: StaffReadinessDetailStatus;
}

export interface StaffBidAttemptListState {
  bidAttempts: StaffWebBidAttempt[];
  error?: string;
  filters?: StaffBidAttemptFilters;
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffBidAttemptStatus;
}

export interface StaffBidAttemptDetailState {
  bidAttempt?: StaffWebBidAttempt;
  error?: string;
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffBidAttemptStatus;
}

export interface StaffAuditViewerState {
  auditEvents: StaffAuditEvent[];
  error?: string;
  filters?: StaffAuditFilters;
  pagination?: StaffAuditPagination;
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffAuditViewerStatus;
}

export interface StaffExportControlsState {
  error?: string;
  exportType?: StaffExportType;
  filename?: string;
  requestId?: string;
  selectedAuction?: StaffWebAuction;
  selectedTenant?: StaffWebTenant;
  status: StaffExportStatus;
}

export interface StaffTenantSelectorState {
  error?: string;
  requestId?: string;
  selectedTenant?: StaffWebTenant;
  status: StaffTenantSelectorStatus;
  tenants: StaffWebTenant[];
}

export interface StaffWebSelectedTenantStorage {
  getItem(key: string): string | null;
  removeItem(key: string): void;
  setItem(key: string, value: string): void;
}

export const defaultStaffAuctionSummaryPollingConfig: StaffAuctionSummaryPollingConfig = {
  hiddenIntervalMs: 20000,
  visibleIntervalMs: 3000,
};
export const defaultStaffDashboardSummaryPollingConfig = defaultStaffAuctionSummaryPollingConfig;
export const healthyStaffAuctionSummaryPollingConfig: StaffAuctionSummaryPollingConfig = {
  hiddenIntervalMs: 60000,
  visibleIntervalMs: 15000,
};

export interface StaffWebSocket {
  close(): void;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onopen: (() => void) | null;
  send(data: string): void;
}

export interface StaffAuctionSummaryWebSocketClientOptions {
  auctionId: string;
  bearerToken: string;
  config: StaffWebConfig;
  createPoller: (selectedTenant: StaffWebTenant) => StaffAuctionSummaryPoller;
  fetchImpl?: StaffWebFetch;
  initialPoller: StaffAuctionSummaryPoller;
  initialSelectedTenant: StaffWebTenant;
  random?: () => number;
  setTimeoutImpl?: (callback: () => void, delayMs: number) => unknown;
  clearTimeoutImpl?: (timer: unknown) => void;
  webSocketFactory?: (url: string, protocols: string[]) => StaffWebSocket;
}

export interface StaffAuctionSummaryWebSocketClient {
  getPoller(): StaffAuctionSummaryPoller;
  getStatus(): 'connecting' | 'disabled' | 'fallback' | 'healthy' | 'stopped';
  getTenant(): StaffWebTenant;
  start(): Promise<void>;
  stop(): void;
  switchTenant(selectedTenant: StaffWebTenant): Promise<void>;
}

export function staffWebConfigFromEnv(env: NodeJS.ProcessEnv = process.env): StaffWebConfig {
  const appEnv = appEnvironment(env);
  const localOrTest = isLocalOrTestEnvironment(appEnv);
  const apiBaseUrl = env.STAFF_WEB_API_BASE_URL || (localOrTest ? 'http://127.0.0.1:3000' : '');

  if (!apiBaseUrl) {
    throw new Error(`STAFF_WEB_API_BASE_URL is required for APP_ENV=${appEnv}.`);
  }

  const config: StaffWebConfig = {
    allowDevBearerToken: localOrTest || env.STAFF_WEB_ALLOW_DEV_BEARER_TOKEN === 'true',
    apiBaseUrl,
    appEnv,
    loginRedirectUri: env.STAFF_WEB_LOGIN_REDIRECT_URI,
    logoutRedirectUri: env.STAFF_WEB_LOGOUT_REDIRECT_URI,
  };

  if (env.STAFF_WEB_WEBSOCKET_URL) {
    config.webSocketUrl = env.STAFF_WEB_WEBSOCKET_URL;
  }

  if (
    env.STAFF_COGNITO_APP_CLIENT_ID &&
    env.STAFF_COGNITO_ISSUER &&
    env.STAFF_COGNITO_USER_POOL_ID
  ) {
    const cognito = staffCognitoConfig(env);

    config.cognitoAppClientId = cognito.appClientId;
    config.cognitoHostedUiBaseUrl = cognito.hostedUiBaseUrl;
  }

  return config;
}

export function initialStaffAuthState(): StaffAuthState {
  return { status: 'unauthenticated' };
}

export function loadingStaffAuthState(): StaffAuthState {
  return { status: 'loading' };
}

export function clearStaffAuthState(): StaffAuthState {
  return { status: 'unauthenticated' };
}

export function initialStaffTenantSelectorState(): StaffTenantSelectorState {
  return { status: 'idle', tenants: [] };
}

export function loadingStaffTenantSelectorState(): StaffTenantSelectorState {
  return { status: 'loading', tenants: [] };
}

export function initialStaffAuctionSetupState(): StaffAuctionSetupState {
  return { auctions: [], status: 'idle' };
}

export function loadingStaffAuctionSetupState(
  selectedTenant?: StaffWebTenant,
): StaffAuctionSetupState {
  return { auctions: [], selectedTenant, status: 'loading' };
}

export function emptyStaffAuctionSetupState(
  selectedTenant: StaffWebTenant,
  requestId?: string,
): StaffAuctionSetupState {
  return { auctions: [], requestId, selectedTenant, status: 'empty' };
}

export function errorStaffAuctionSetupState(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffAuctionSetupState {
  return { auctions: [], error, requestId, selectedTenant, status: 'error' };
}

export function validationErrorStaffAuctionSetupState(
  error: string,
  selectedTenant: StaffWebTenant,
  requestId?: string,
): StaffAuctionSetupState {
  return { auctions: [], error, requestId, selectedTenant, status: 'validation-error' };
}

export function createdStaffAuctionSetupState(
  createdAuction: StaffWebAuction,
  selectedTenant: StaffWebTenant,
  auctions: StaffWebAuction[] = [createdAuction],
  requestId?: string,
): StaffAuctionSetupState {
  return { auctions, createdAuction, requestId, selectedTenant, status: 'created' };
}

export function initialStaffLotSetupState(): StaffLotSetupState {
  return { lots: [], status: 'idle' };
}

export function initialStaffBulkLotImportState(): StaffBulkLotImportState {
  return { errors: [], rowCount: 0, status: 'idle' };
}

function bulkLotImportState(
  status: StaffBulkLotImportStatus,
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  error?: string,
  requestId?: string,
): StaffBulkLotImportState {
  return { errors: [], error, requestId, rowCount: 0, selectedAuction, selectedTenant, status };
}

export function loadingStaffLotSetupState(
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
): StaffLotSetupState {
  return { lots: [], selectedAuction, selectedTenant, status: 'loading' };
}

export function emptyStaffLotSetupState(
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
  requestId?: string,
): StaffLotSetupState {
  return { lots: [], requestId, selectedAuction, selectedTenant, status: 'empty' };
}

export function errorStaffLotSetupState(
  error: string,
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffLotSetupState {
  return { error, lots: [], requestId, selectedAuction, selectedTenant, status: 'error' };
}

export function validationErrorStaffLotSetupState(
  error: string,
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
  requestId?: string,
): StaffLotSetupState {
  return {
    error,
    lots: [],
    requestId,
    selectedAuction,
    selectedTenant,
    status: 'validation-error',
  };
}

export function createdStaffLotSetupState(
  createdLot: StaffWebLot,
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
  lots: StaffWebLot[] = [createdLot],
  requestId?: string,
): StaffLotSetupState {
  return {
    createdLot,
    lots,
    requestId,
    selectedAuction,
    selectedTenant,
    status: 'created',
  };
}

export function loadingStaffProofReviewQueueState(
  selectedTenant?: StaffWebTenant,
): StaffProofReviewQueueState {
  return { proofUploads: [], selectedTenant, status: 'loading' };
}

export function errorStaffProofReviewQueueState(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffProofReviewQueueState {
  return { error, proofUploads: [], requestId, selectedTenant, status: 'error' };
}

export function unauthorizedStaffProofReviewQueueState(
  error = 'staff_proof_review_forbidden',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffProofReviewQueueState {
  return { error, proofUploads: [], requestId, selectedTenant, status: 'unauthorized' };
}

export function notFoundStaffProofReviewQueueState(
  error = 'proof_upload_not_found',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffProofReviewQueueState {
  return { error, proofUploads: [], requestId, selectedTenant, status: 'not-found' };
}

export function staffProofReviewQueueStateFromUploads(
  proofUploads: StaffWebProofUpload[],
  selectedTenant: StaffWebTenant,
  requestId?: string,
): StaffProofReviewQueueState {
  return {
    proofUploads,
    requestId,
    selectedTenant,
    status: staffProofQueueStatus(proofUploads),
  };
}

export function loadingStaffProofReviewDetailState(
  selectedTenant?: StaffWebTenant,
): StaffProofReviewDetailState {
  return { selectedTenant, status: 'loading' };
}

export function errorStaffProofReviewDetailState(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffProofReviewDetailState {
  return { error, requestId, selectedTenant, status: 'error' };
}

export function unauthorizedStaffProofReviewDetailState(
  error = 'staff_proof_review_forbidden',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffProofReviewDetailState {
  return { error, requestId, selectedTenant, status: 'unauthorized' };
}

export function notFoundStaffProofReviewDetailState(
  error = 'proof_upload_not_found',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffProofReviewDetailState {
  return { error, requestId, selectedTenant, status: 'not-found' };
}

export function readyStaffProofReviewDetailState(
  proofUpload: StaffWebProofUpload,
  selectedTenant: StaffWebTenant,
  requestId?: string,
): StaffProofReviewDetailState {
  return { proofUpload, requestId, selectedTenant, status: 'ready' };
}

export function viewUrlReadyStaffProofReviewDetailState(
  proofView: StaffWebProofView,
  selectedTenant: StaffWebTenant,
  requestId?: string,
): StaffProofReviewDetailState {
  return {
    proofUpload: proofView.proofUpload,
    proofView,
    requestId,
    selectedTenant,
    status: 'view-url-ready',
  };
}

export function actionCompleteStaffProofReviewDetailState(
  actionReview: StaffWebDepositReview,
  proofUpload: StaffWebProofUpload,
  selectedTenant: StaffWebTenant,
  requestId?: string,
): StaffProofReviewDetailState {
  return {
    actionReview,
    proofUpload,
    requestId,
    selectedTenant,
    status: 'action-complete',
  };
}

export function loadingStaffReadinessListState(
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
): StaffReadinessListState {
  return { registrations: [], selectedAuction, selectedTenant, status: 'loading' };
}

export function errorStaffReadinessListState(
  error: string,
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffReadinessListState {
  return { error, registrations: [], requestId, selectedAuction, selectedTenant, status: 'error' };
}

export function unauthorizedStaffReadinessListState(
  error = 'staff_readiness_forbidden',
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffReadinessListState {
  return {
    error,
    registrations: [],
    requestId,
    selectedAuction,
    selectedTenant,
    status: 'unauthorized',
  };
}

export function notFoundStaffReadinessListState(
  error = 'auction_not_found',
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffReadinessListState {
  return {
    error,
    registrations: [],
    requestId,
    selectedAuction,
    selectedTenant,
    status: 'not-found',
  };
}

export function staffReadinessListStateFromRegistrations(
  registrations: StaffWebReadinessRegistration[],
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
  requestId?: string,
): StaffReadinessListState {
  return {
    registrations,
    requestId,
    selectedAuction,
    selectedTenant,
    status: staffReadinessStatus(registrations),
  };
}

export function loadingStaffReadinessDetailState(
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
): StaffReadinessDetailState {
  return { selectedAuction, selectedTenant, status: 'loading' };
}

export function errorStaffReadinessDetailState(
  error: string,
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffReadinessDetailState {
  return { error, requestId, selectedAuction, selectedTenant, status: 'error' };
}

export function unauthorizedStaffReadinessDetailState(
  error = 'staff_readiness_forbidden',
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffReadinessDetailState {
  return { error, requestId, selectedAuction, selectedTenant, status: 'unauthorized' };
}

export function notFoundStaffReadinessDetailState(
  error = 'auction_registration_not_found',
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffReadinessDetailState {
  return { error, requestId, selectedAuction, selectedTenant, status: 'not-found' };
}

export function staffReadinessDetailStateFromRegistration(
  registration: StaffWebReadinessRegistration,
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
  requestId?: string,
): StaffReadinessDetailState {
  return {
    registration,
    requestId,
    selectedAuction,
    selectedTenant,
    status: staffReadinessRegistrationStatus(registration),
  };
}

export function actionCompleteStaffReadinessDetailState(
  action: StaffReadinessDetailState['action'],
  registration: StaffWebReadinessRegistration,
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
  requestId?: string,
): StaffReadinessDetailState {
  return {
    action,
    registration,
    requestId,
    selectedAuction,
    selectedTenant,
    status: 'action-complete',
  };
}

export function loadingStaffBidAttemptListState(
  selectedTenant?: StaffWebTenant,
  filters: StaffBidAttemptFilters = {},
): StaffBidAttemptListState {
  return { bidAttempts: [], filters, selectedTenant, status: 'loading' };
}

export function errorStaffBidAttemptListState(
  error: string,
  selectedTenant?: StaffWebTenant,
  filters: StaffBidAttemptFilters = {},
  requestId?: string,
): StaffBidAttemptListState {
  return { bidAttempts: [], error, filters, requestId, selectedTenant, status: 'error' };
}

export function unauthorizedStaffBidAttemptListState(
  error = 'staff_bid_attempt_forbidden',
  selectedTenant?: StaffWebTenant,
  filters: StaffBidAttemptFilters = {},
  requestId?: string,
): StaffBidAttemptListState {
  return { bidAttempts: [], error, filters, requestId, selectedTenant, status: 'unauthorized' };
}

export function notFoundStaffBidAttemptListState(
  error = 'bid_attempt_not_found',
  selectedTenant?: StaffWebTenant,
  filters: StaffBidAttemptFilters = {},
  requestId?: string,
): StaffBidAttemptListState {
  return { bidAttempts: [], error, filters, requestId, selectedTenant, status: 'not-found' };
}

export function staffBidAttemptListStateFromAttempts(
  bidAttempts: StaffWebBidAttempt[],
  selectedTenant: StaffWebTenant,
  filters: StaffBidAttemptFilters = {},
  requestId?: string,
): StaffBidAttemptListState {
  return {
    bidAttempts,
    filters,
    requestId,
    selectedTenant,
    status: bidAttempts.length > 0 ? 'ready' : 'empty',
  };
}

export function loadingStaffAuditViewerState(
  selectedTenant?: StaffWebTenant,
  filters: StaffAuditFilters = {},
): StaffAuditViewerState {
  return { auditEvents: [], filters, selectedTenant, status: 'loading' };
}

export function errorStaffAuditViewerState(
  error: string,
  selectedTenant?: StaffWebTenant,
  filters: StaffAuditFilters = {},
  requestId?: string,
): StaffAuditViewerState {
  return { auditEvents: [], error, filters, requestId, selectedTenant, status: 'error' };
}

export function unauthorizedStaffAuditViewerState(
  error = 'staff_audit_forbidden',
  selectedTenant?: StaffWebTenant,
  filters: StaffAuditFilters = {},
  requestId?: string,
): StaffAuditViewerState {
  return { auditEvents: [], error, filters, requestId, selectedTenant, status: 'unauthorized' };
}

export function notFoundStaffAuditViewerState(
  error = 'staff_audit_not_found',
  selectedTenant?: StaffWebTenant,
  filters: StaffAuditFilters = {},
  requestId?: string,
): StaffAuditViewerState {
  return { auditEvents: [], error, filters, requestId, selectedTenant, status: 'not-found' };
}

export function staffAuditViewerStateFromEvents(
  auditEvents: StaffAuditEvent[],
  pagination: StaffAuditPagination,
  selectedTenant: StaffWebTenant,
  filters: StaffAuditFilters = {},
  requestId?: string,
): StaffAuditViewerState {
  return {
    auditEvents,
    filters,
    pagination,
    requestId,
    selectedTenant,
    status: auditEvents.length > 0 ? 'ready' : 'empty',
  };
}

export function idleStaffExportControlsState(
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
): StaffExportControlsState {
  return { selectedAuction, selectedTenant, status: selectedTenant ? 'idle' : 'tenant-missing' };
}

export function preparingStaffExportControlsState(
  exportType: StaffExportType,
  selectedTenant: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
): StaffExportControlsState {
  return { exportType, selectedAuction, selectedTenant, status: 'preparing' };
}

export function downloadingStaffExportControlsState(
  exportType: StaffExportType,
  filename: string,
  selectedTenant: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
): StaffExportControlsState {
  return {
    exportType,
    filename,
    requestId,
    selectedAuction,
    selectedTenant,
    status: 'downloading',
  };
}

export function failedStaffExportControlsState(
  error: string,
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
  exportType?: StaffExportType,
): StaffExportControlsState {
  return { error, exportType, requestId, selectedAuction, selectedTenant, status: 'failed' };
}

export function forbiddenStaffExportControlsState(
  error = 'staff_export_forbidden',
  selectedTenant?: StaffWebTenant,
  selectedAuction?: StaffWebAuction,
  requestId?: string,
  exportType?: StaffExportType,
): StaffExportControlsState {
  return { error, exportType, requestId, selectedAuction, selectedTenant, status: 'forbidden' };
}

export function canStaffExport(selectedTenant: StaffWebTenant | undefined): boolean {
  return selectedTenant?.role === 'account_owner' || selectedTenant?.role === 'auction_manager';
}

export function loadingStaffBidAttemptDetailState(
  selectedTenant?: StaffWebTenant,
): StaffBidAttemptDetailState {
  return { selectedTenant, status: 'loading' };
}

export function errorStaffBidAttemptDetailState(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffBidAttemptDetailState {
  return { error, requestId, selectedTenant, status: 'error' };
}

export function unauthorizedStaffBidAttemptDetailState(
  error = 'staff_bid_attempt_forbidden',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffBidAttemptDetailState {
  return { error, requestId, selectedTenant, status: 'unauthorized' };
}

export function notFoundStaffBidAttemptDetailState(
  error = 'bid_attempt_not_found',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffBidAttemptDetailState {
  return { error, requestId, selectedTenant, status: 'not-found' };
}

export function staffBidAttemptDetailStateFromAttempt(
  bidAttempt: StaffWebBidAttempt,
  selectedTenant: StaffWebTenant,
  requestId?: string,
): StaffBidAttemptDetailState {
  return { bidAttempt, requestId, selectedTenant, status: 'ready' };
}

export function loadingStaffAuctionSummaryPollingState(
  selectedTenant?: StaffWebTenant,
): StaffAuctionSummaryPollingState {
  return { isStale: false, selectedTenant, status: 'loading' };
}

export function readyStaffAuctionSummaryPollingState(
  summary: StaffAuctionSummary,
  selectedTenant: StaffWebTenant,
  requestId?: string,
  updatedAt: Date = new Date(),
): StaffAuctionSummaryPollingState {
  return {
    isStale: false,
    lastUpdatedAt: updatedAt.toISOString(),
    requestId,
    selectedTenant,
    status: isFinalStaffAuctionSummary(summary) ? 'final' : 'ready',
    summary,
  };
}

export function retryingStaffAuctionSummaryPollingState(
  previous: StaffAuctionSummaryPollingState,
  error: string,
  requestId?: string,
): StaffAuctionSummaryPollingState {
  return {
    ...previous,
    error,
    isStale: !!previous.summary,
    requestId: requestId || previous.requestId,
    status: previous.summary ? 'retrying' : 'error',
  };
}

export function errorStaffAuctionSummaryPollingState(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffAuctionSummaryPollingState {
  return {
    error,
    isStale: false,
    requestId,
    selectedTenant,
    status: 'error',
  };
}

export function tenantMissingStaffAuctionSummaryPollingState(
  requestId?: string,
): StaffAuctionSummaryPollingState {
  return {
    error: 'tenant_missing',
    isStale: false,
    requestId,
    status: 'tenant-missing',
  };
}

export function unauthorizedStaffAuctionSummaryPollingState(
  error = 'staff_forbidden',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffAuctionSummaryPollingState {
  return {
    error,
    isStale: false,
    requestId,
    selectedTenant,
    status: 'unauthorized',
  };
}

export function notFoundStaffAuctionSummaryPollingState(
  error = 'auction_not_found',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffAuctionSummaryPollingState {
  return {
    error,
    isStale: false,
    requestId,
    selectedTenant,
    status: 'not-found',
  };
}

export function staffAuctionSummaryOverdueOpenLots(
  summary: StaffAuctionSummary,
): StaffAuctionSummary['overdueOpenLots'] {
  return summary.overdueOpenLots;
}

export function staffAuctionSummaryOutcomeLots(
  summary: StaffAuctionSummary,
): StaffAuctionSummary['outcomeLots'] {
  return summary.outcomeLots;
}

export function loadingStaffDashboardSummaryPollingState(
  selectedTenant?: StaffWebTenant,
): StaffDashboardSummaryPollingState {
  return { isStale: false, selectedTenant, status: 'loading' };
}

export function readyStaffDashboardSummaryPollingState(
  dashboardSummary: StaffDashboardSummary,
  selectedTenant: StaffWebTenant,
  requestId?: string,
  updatedAt: Date = new Date(),
): StaffDashboardSummaryPollingState {
  return {
    dashboardSummary,
    isStale: false,
    lastUpdatedAt: updatedAt.toISOString(),
    requestId,
    selectedTenant,
    status: isFinalStaffDashboardSummary(dashboardSummary) ? 'final' : 'ready',
  };
}

export function retryingStaffDashboardSummaryPollingState(
  previous: StaffDashboardSummaryPollingState,
  error: string,
  requestId?: string,
): StaffDashboardSummaryPollingState {
  return {
    ...previous,
    error,
    isStale: !!previous.dashboardSummary,
    requestId: requestId || previous.requestId,
    status: previous.dashboardSummary ? 'retrying' : 'error',
  };
}

export function errorStaffDashboardSummaryPollingState(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffDashboardSummaryPollingState {
  return {
    error,
    isStale: false,
    requestId,
    selectedTenant,
    status: 'error',
  };
}

export function tenantMissingStaffDashboardSummaryPollingState(
  requestId?: string,
): StaffDashboardSummaryPollingState {
  return {
    error: 'tenant_missing',
    isStale: false,
    requestId,
    status: 'tenant-missing',
  };
}

export function unauthorizedStaffDashboardSummaryPollingState(
  error = 'staff_dashboard_forbidden',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffDashboardSummaryPollingState {
  return {
    error,
    isStale: false,
    requestId,
    selectedTenant,
    status: 'unauthorized',
  };
}

export function notFoundStaffDashboardSummaryPollingState(
  error = 'auction_not_found',
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffDashboardSummaryPollingState {
  return {
    error,
    isStale: false,
    requestId,
    selectedTenant,
    status: 'not-found',
  };
}

function staffAuctionSummaryPollingStateFromError(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffAuctionSummaryPollingState {
  if (error === 'missing_staff_token' || error === 'staff_forbidden' || error === 'unauthorized') {
    return unauthorizedStaffAuctionSummaryPollingState(error, selectedTenant, requestId);
  }

  if (error === 'tenant_missing' || error === 'staff_tenant_missing') {
    return tenantMissingStaffAuctionSummaryPollingState(requestId);
  }

  if (error === 'auction_not_found' || error === 'not_found') {
    return notFoundStaffAuctionSummaryPollingState(error, selectedTenant, requestId);
  }

  return errorStaffAuctionSummaryPollingState(error, selectedTenant, requestId);
}

function staffDashboardSummaryPollingStateFromError(
  error: string,
  selectedTenant?: StaffWebTenant,
  requestId?: string,
): StaffDashboardSummaryPollingState {
  if (
    error === 'missing_staff_token' ||
    error === 'staff_dashboard_forbidden' ||
    error === 'staff_forbidden' ||
    error === 'unauthorized'
  ) {
    return unauthorizedStaffDashboardSummaryPollingState(error, selectedTenant, requestId);
  }

  if (error === 'tenant_missing' || error === 'staff_tenant_missing') {
    return tenantMissingStaffDashboardSummaryPollingState(requestId);
  }

  if (error === 'auction_not_found' || error === 'not_found') {
    return notFoundStaffDashboardSummaryPollingState(error, selectedTenant, requestId);
  }

  return errorStaffDashboardSummaryPollingState(error, selectedTenant, requestId);
}

export async function loadStaffAuctionSummary(
  config: StaffWebConfig,
  bearerToken: string,
  selectedTenant: StaffWebTenant,
  auctionId: string,
  fetchImpl: StaffWebFetch,
): Promise<{ requestId?: string; summary: StaffAuctionSummary }> {
  if (!bearerToken.trim()) {
    throw new StaffWebApiError('missing_staff_token');
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${encodeURIComponent(auctionId)}/summary`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    throw new StaffWebApiError(safeErrorCode(body), safeRequestId(body));
  }

  return parseStaffAuctionSummaryResponse(body);
}

export async function loadStaffDashboardSummary(
  config: StaffWebConfig,
  bearerToken: string,
  selectedTenant: StaffWebTenant,
  auctionId: string,
  fetchImpl: StaffWebFetch,
): Promise<{ dashboardSummary: StaffDashboardSummary; requestId?: string }> {
  if (!bearerToken.trim()) {
    throw new StaffWebApiError('missing_staff_token');
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${encodeURIComponent(auctionId)}/dashboard-summary`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    throw new StaffWebApiError(safeErrorCode(body), safeRequestId(body));
  }

  return parseStaffDashboardSummaryResponse(body);
}

export function createStaffAuctionSummaryPoller(
  options: StaffAuctionSummaryPollerOptions,
): StaffAuctionSummaryPoller {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || (() => new Date());
  const visibleIntervalMs =
    options.visibleIntervalMs ?? defaultStaffAuctionSummaryPollingConfig.visibleIntervalMs;
  const hiddenIntervalMs =
    options.hiddenIntervalMs ?? defaultStaffAuctionSummaryPollingConfig.hiddenIntervalMs;
  const controller: PollingController<
    StaffAuctionSummaryPollingState,
    'manual' | 'poll' | 'start' | 'visibility' | 'websocket-connect' | 'websocket-hint'
  > = createPollingController({
    clearTimeoutImpl: options.clearTimeoutImpl,
    hiddenIntervalMs,
    initialState: loadingStaffAuctionSummaryPollingState(options.selectedTenant),
    isErrorState: (state) =>
      state.status === 'error' ||
      state.status === 'retrying' ||
      state.status === 'tenant-missing' ||
      state.status === 'unauthorized' ||
      state.status === 'not-found',
    isFinalState: (state) => !!state.summary && isFinalStaffAuctionSummary(state.summary),
    async load() {
      try {
        const { requestId, summary } = await loadStaffAuctionSummary(
          options.config,
          options.bearerToken,
          options.selectedTenant,
          options.auctionId,
          fetchImpl,
        );

        return readyStaffAuctionSummaryPollingState(
          summary,
          options.selectedTenant,
          requestId,
          now(),
        );
      } catch (error) {
        const requestId = error instanceof StaffWebApiError ? error.requestId : undefined;
        const message = error instanceof Error ? error.message : 'staff_auction_summary_error';
        const state = controller.getState();

        return state.summary
          ? retryingStaffAuctionSummaryPollingState(state, message, requestId)
          : staffAuctionSummaryPollingStateFromError(message, options.selectedTenant, requestId);
      }
    },
    onState: options.onState,
    setTimeoutImpl: options.setTimeoutImpl,
    visibilitySource: options.visibilitySource,
    visibleIntervalMs,
  });

  return controller;
}

export function createStaffDashboardSummaryPoller(
  options: StaffDashboardSummaryPollerOptions,
): StaffDashboardSummaryPoller {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || (() => new Date());
  const visibleIntervalMs =
    options.visibleIntervalMs ?? defaultStaffDashboardSummaryPollingConfig.visibleIntervalMs;
  const hiddenIntervalMs =
    options.hiddenIntervalMs ?? defaultStaffDashboardSummaryPollingConfig.hiddenIntervalMs;
  const controller: PollingController<
    StaffDashboardSummaryPollingState,
    'manual' | 'poll' | 'start' | 'visibility' | 'websocket-connect' | 'websocket-hint'
  > = createPollingController({
    clearTimeoutImpl: options.clearTimeoutImpl,
    hiddenIntervalMs,
    initialState: loadingStaffDashboardSummaryPollingState(options.selectedTenant),
    isErrorState: (state) =>
      state.status === 'error' ||
      state.status === 'retrying' ||
      state.status === 'tenant-missing' ||
      state.status === 'unauthorized' ||
      state.status === 'not-found',
    isFinalState: (state) =>
      !!state.dashboardSummary && isFinalStaffDashboardSummary(state.dashboardSummary),
    async load() {
      try {
        const { dashboardSummary, requestId } = await loadStaffDashboardSummary(
          options.config,
          options.bearerToken,
          options.selectedTenant,
          options.auctionId,
          fetchImpl,
        );

        return readyStaffDashboardSummaryPollingState(
          dashboardSummary,
          options.selectedTenant,
          requestId,
          now(),
        );
      } catch (error) {
        const requestId = error instanceof StaffWebApiError ? error.requestId : undefined;
        const message = error instanceof Error ? error.message : 'staff_dashboard_summary_error';
        const state = controller.getState();

        return state.dashboardSummary
          ? retryingStaffDashboardSummaryPollingState(state, message, requestId)
          : staffDashboardSummaryPollingStateFromError(message, options.selectedTenant, requestId);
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
 * Progressive staff refresh hints. Server-authorized HTTP summary reads remain authoritative;
 * WebSocket events only schedule a canonical refresh for the current tenant and auction.
 */
export function createStaffAuctionSummaryWebSocketClient(
  options: StaffAuctionSummaryWebSocketClientOptions,
): StaffAuctionSummaryWebSocketClient {
  const setTimer = options.setTimeoutImpl || ((callback, delayMs) => setTimeout(callback, delayMs));
  const clearTimer =
    options.clearTimeoutImpl || ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const factory = options.webSocketFactory || browserStaffWebSocketFactory();
  const random = options.random || Math.random;
  let currentPoller = options.initialPoller;
  let currentTenant = options.initialSelectedTenant;
  let socket: StaffWebSocket | undefined;
  let reconnectAttempt = 0;
  let reconnectTimer: unknown;
  let hintTimer: unknown;
  let stopped = true;
  let generation = 0;
  let status: ReturnType<StaffAuctionSummaryWebSocketClient['getStatus']> = 'stopped';

  const fallbackPolling = () => currentPoller.setIntervals(defaultStaffAuctionSummaryPollingConfig);
  const clearReconnect = () => {
    if (reconnectTimer !== undefined) {
      clearTimer(reconnectTimer);
      reconnectTimer = undefined;
    }
  };
  const scheduleReconnect = (connectionGeneration: number) => {
    if (stopped || connectionGeneration !== generation || !factory || !options.config.webSocketUrl)
      return;
    clearReconnect();
    const attempt = Math.min(reconnectAttempt++, 6);
    const delayMs = Math.round(Math.min(30_000, 1_000 * 2 ** attempt) * (0.5 + random()));
    reconnectTimer = setTimer(() => {
      reconnectTimer = undefined;
      void connect(generation);
    }, delayMs);
  };
  const failSocket = (connectionGeneration: number) => {
    if (stopped || connectionGeneration !== generation || status === 'fallback') return;
    status = 'fallback';
    socket = undefined;
    fallbackPolling();
    scheduleReconnect(connectionGeneration);
  };
  const scheduleHintRefresh = () => {
    if (hintTimer !== undefined || stopped) return;
    hintTimer = setTimer(() => {
      hintTimer = undefined;
      void currentPoller.refreshNow('websocket-hint');
    }, 3_000);
  };
  const isCurrentRefreshHint = (data: unknown): boolean => {
    if (typeof data !== 'string') return false;
    try {
      const event = JSON.parse(data) as Record<string, unknown>;
      return (
        typeof event.event_id === 'string' &&
        typeof event.type === 'string' &&
        event.auction_id === options.auctionId &&
        event.tenant_id === currentTenant.tenantId
      );
    } catch {
      return false;
    }
  };
  const connect = async (connectionGeneration: number): Promise<void> => {
    if (
      stopped ||
      connectionGeneration !== generation ||
      !factory ||
      !options.config.webSocketUrl ||
      !options.bearerToken.trim()
    ) {
      return;
    }
    status = 'connecting';
    try {
      const ticket = await requestStaffWebSocketTicket(
        options.config,
        options.bearerToken,
        currentTenant,
        options.auctionId,
        options.fetchImpl || fetch,
      );
      if (stopped || connectionGeneration !== generation) return;
      const nextSocket = factory(options.config.webSocketUrl, [ticket.ticket]);
      socket = nextSocket;
      nextSocket.onopen = () => {
        if (stopped || connectionGeneration !== generation || socket !== nextSocket) return;
        reconnectAttempt = 0;
        status = 'healthy';
        currentPoller.setIntervals(healthyStaffAuctionSummaryPollingConfig);
        nextSocket.send(
          JSON.stringify({
            action: 'subscribe',
            auction_id: options.auctionId,
            channel: 'auction',
          }),
        );
        void currentPoller.refreshNow('websocket-connect');
      };
      nextSocket.onmessage = (event) => {
        if (
          connectionGeneration === generation &&
          socket === nextSocket &&
          isCurrentRefreshHint(event.data)
        ) {
          scheduleHintRefresh();
        }
      };
      nextSocket.onerror = () => failSocket(connectionGeneration);
      nextSocket.onclose = () => failSocket(connectionGeneration);
    } catch {
      failSocket(connectionGeneration);
    }
  };
  const disableOrConnect = async (): Promise<void> => {
    fallbackPolling();
    await currentPoller.start();
    if (
      isLocalOrTestEnvironment(options.config.appEnv) ||
      !factory ||
      !options.config.webSocketUrl ||
      !options.bearerToken.trim()
    ) {
      status = 'disabled';
      return;
    }
    await connect(generation);
  };

  return {
    getPoller() {
      return currentPoller;
    },
    getStatus() {
      return status;
    },
    getTenant() {
      return currentTenant;
    },
    async start() {
      if (!stopped) return;
      stopped = false;
      await disableOrConnect();
    },
    stop() {
      stopped = true;
      generation += 1;
      status = 'stopped';
      clearReconnect();
      if (hintTimer !== undefined) clearTimer(hintTimer);
      hintTimer = undefined;
      const activeSocket = socket;
      socket = undefined;
      activeSocket?.close();
      currentPoller.stop();
    },
    async switchTenant(selectedTenant) {
      if (currentTenant.tenantId === selectedTenant.tenantId) return;
      generation += 1;
      clearReconnect();
      if (hintTimer !== undefined) clearTimer(hintTimer);
      hintTimer = undefined;
      const activeSocket = socket;
      socket = undefined;
      activeSocket?.close();
      currentPoller.stop();
      currentTenant = selectedTenant;
      currentPoller = options.createPoller(selectedTenant);
      reconnectAttempt = 0;
      if (!stopped) await disableOrConnect();
    },
  };
}

export async function requestStaffWebSocketTicket(
  config: StaffWebConfig,
  bearerToken: string,
  selectedTenant: StaffWebTenant,
  auctionId: string,
  fetchImpl: StaffWebFetch = fetch,
): Promise<{ expiresAt: string; requestId?: string; ticket: string }> {
  if (!bearerToken.trim()) throw new StaffWebApiError('missing_staff_token');
  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${encodeURIComponent(selectedTenant.tenantId)}/auctions/${encodeURIComponent(auctionId)}/websocket-ticket`,
    {
      body: '{}',
      headers: { authorization: `Bearer ${bearerToken}`, 'content-type': 'application/json' },
      method: 'POST',
    },
  );
  const body = await response.json();
  if (!response.ok) throw new StaffWebApiError(safeErrorCode(body), safeRequestId(body));
  if (!isRecord(body) || typeof body.ticket !== 'string' || typeof body.expires_at !== 'string') {
    throw new StaffWebApiError('websocket_ticket_invalid', safeRequestId(body));
  }
  return {
    expiresAt: body.expires_at,
    requestId: safeRequestId(body),
    ticket: body.ticket,
  };
}

function browserStaffWebSocketFactory():
  ((url: string, protocols: string[]) => StaffWebSocket) | undefined {
  const WebSocketConstructor = (
    globalThis as unknown as {
      WebSocket?: new (url: string, protocols: string[]) => StaffWebSocket;
    }
  ).WebSocket;
  return WebSocketConstructor
    ? (url, protocols) => new WebSocketConstructor(url, protocols)
    : undefined;
}

export async function loadStaffTenants(
  config: StaffWebConfig,
  bearerToken: string,
  fetchImpl: StaffWebFetch,
): Promise<StaffTenantSelectorState> {
  if (!bearerToken.trim()) {
    return {
      error: 'missing_staff_token',
      status: 'error',
      tenants: [],
    };
  }

  const response = await fetchImpl(`${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants`, {
    headers: {
      authorization: `Bearer ${bearerToken}`,
    },
    method: 'GET',
  });
  const body = await response.json();

  if (!response.ok) {
    return {
      error: safeErrorCode(body),
      requestId: safeRequestId(body),
      status: 'error',
      tenants: [],
    };
  }

  const parsed = parseStaffTenantsResponse(body);

  return {
    requestId: parsed.requestId,
    status: parsed.tenants.length > 0 ? 'ready' : 'empty',
    tenants: parsed.tenants,
  };
}

export async function loadStaffAuctions(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  fetchImpl: StaffWebFetch,
): Promise<StaffAuctionSetupState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return errorStaffAuctionSetupState('staff_tenant_not_selected');
  }

  if (!bearerToken.trim()) {
    return errorStaffAuctionSetupState('missing_staff_token', selectedTenant);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return errorStaffAuctionSetupState(safeErrorCode(body), selectedTenant, safeRequestId(body));
  }

  const parsed = parseStaffAuctionsResponse(body);

  return {
    auctions: parsed.auctions,
    requestId: parsed.requestId,
    selectedTenant,
    status: parsed.auctions.length > 0 ? 'ready' : 'empty',
  };
}

export async function createStaffAuctionDraft(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  input: StaffWebAuctionCreateInput,
  fetchImpl: StaffWebFetch,
): Promise<StaffAuctionSetupState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return errorStaffAuctionSetupState('staff_tenant_not_selected');
  }

  if (!bearerToken.trim()) {
    return errorStaffAuctionSetupState('missing_staff_token', selectedTenant);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions`,
    {
      body: JSON.stringify({
        bidding_closes_at: input.biddingClosesAt,
        bidding_opens_at: input.biddingOpensAt,
        currency: input.currency,
        description: input.description ?? null,
        timezone: input.timezone,
        title: input.title,
      }),
      headers: {
        authorization: `Bearer ${bearerToken}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    const error = safeErrorCode(body);

    if (response.status === 400 && error === 'invalid_auction_input') {
      return validationErrorStaffAuctionSetupState(error, selectedTenant, safeRequestId(body));
    }

    return errorStaffAuctionSetupState(error, selectedTenant, safeRequestId(body));
  }

  const parsed = parseStaffAuctionCreateResponse(body);

  return createdStaffAuctionSetupState(
    parsed.auction,
    selectedTenant,
    [parsed.auction],
    parsed.requestId,
  );
}

export async function loadStaffLots(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  fetchImpl: StaffWebFetch,
): Promise<StaffLotSetupState> {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant) {
    return errorStaffLotSetupState('staff_tenant_not_selected');
  }

  if (!selectedAuction) {
    return errorStaffLotSetupState('staff_auction_not_selected', selectedTenant);
  }

  if (!bearerToken.trim()) {
    return errorStaffLotSetupState('missing_staff_token', selectedTenant, selectedAuction);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${selectedAuction.auctionId}/lots`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return errorStaffLotSetupState(
      safeErrorCode(body),
      selectedTenant,
      selectedAuction,
      safeRequestId(body),
    );
  }

  const parsed = parseStaffLotsResponse(body);

  return {
    lots: parsed.lots,
    requestId: parsed.requestId,
    selectedAuction,
    selectedTenant,
    status: parsed.lots.length > 0 ? 'ready' : 'empty',
  };
}

export async function createStaffLotDraft(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  input: StaffWebLotCreateInput,
  fetchImpl: StaffWebFetch,
): Promise<StaffLotSetupState> {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant) {
    return errorStaffLotSetupState('staff_tenant_not_selected');
  }

  if (!selectedAuction) {
    return errorStaffLotSetupState('staff_auction_not_selected', selectedTenant);
  }

  if (!bearerToken.trim()) {
    return errorStaffLotSetupState('missing_staff_token', selectedTenant, selectedAuction);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${selectedAuction.auctionId}/lots`,
    {
      body: JSON.stringify({
        category: input.category ?? null,
        description: input.description ?? null,
        effective_close_at: input.effectiveCloseAt,
        lot_number: input.lotNumber,
        minimum_bid_increment: input.minimumBidIncrement,
        opening_bid_amount: input.openingBidAmount,
        scheduled_close_at: input.scheduledCloseAt,
        title: input.title,
      }),
      headers: {
        authorization: `Bearer ${bearerToken}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    const error = safeErrorCode(body);

    if (response.status === 400 && error === 'invalid_lot_input') {
      return validationErrorStaffLotSetupState(
        error,
        selectedTenant,
        selectedAuction,
        safeRequestId(body),
      );
    }

    return errorStaffLotSetupState(error, selectedTenant, selectedAuction, safeRequestId(body));
  }

  const parsed = parseStaffLotCreateResponse(body);

  return createdStaffLotSetupState(
    parsed.lot,
    selectedTenant,
    selectedAuction,
    [parsed.lot],
    parsed.requestId,
  );
}

export async function submitStaffBulkLotImport(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  csv: string,
  mode: 'import' | 'validate',
  fetchImpl: StaffWebFetch,
): Promise<StaffBulkLotImportState> {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant) {
    return bulkLotImportState('unauthorized', undefined, undefined, 'staff_tenant_not_selected');
  }
  if (!selectedAuction) {
    return bulkLotImportState('empty', selectedTenant, undefined, 'staff_auction_not_selected');
  }
  if (!bearerToken.trim()) {
    return bulkLotImportState(
      'unauthorized',
      selectedTenant,
      selectedAuction,
      'missing_staff_token',
    );
  }
  if (!csv.trim()) {
    return bulkLotImportState(
      'invalid-file',
      selectedTenant,
      selectedAuction,
      'bulk_lot_import_empty',
    );
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${selectedAuction.auctionId}/lots/bulk-import`,
    {
      body: JSON.stringify({ csv, mode }),
      headers: { authorization: `Bearer ${bearerToken}`, 'content-type': 'application/json' },
      method: 'POST',
    },
  );
  const body = await response.json();

  if (!response.ok && response.status !== 422) {
    const error = safeErrorCode(body);
    return bulkLotImportState(
      response.status === 401 || response.status === 403 ? 'unauthorized' : 'api-error',
      selectedTenant,
      selectedAuction,
      error,
      safeRequestId(body),
    );
  }

  const parsed = parseStaffBulkLotImportResponse(body);
  return {
    errors: parsed.errors,
    requestId: parsed.requestId,
    rowCount: parsed.rowCount,
    selectedAuction,
    selectedTenant,
    status: parsed.errors.length > 0 ? 'invalid-file' : mode === 'import' ? 'success' : 'ready',
  };
}

export async function loadStaffProofReviewQueue(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  fetchImpl: StaffWebFetch,
): Promise<StaffProofReviewQueueState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { proofUploads: [], status: 'tenant-missing' };
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffProofReviewQueueState('missing_staff_token', selectedTenant);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/proof-uploads`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return proofQueueErrorState(response.status, body, selectedTenant);
  }

  const parsed = parseStaffProofUploadsResponse(body);

  return staffProofReviewQueueStateFromUploads(
    parsed.proofUploads,
    selectedTenant,
    parsed.requestId,
  );
}

export async function loadStaffProofReviewDetail(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  proofUploadId: string,
  fetchImpl: StaffWebFetch,
): Promise<StaffProofReviewDetailState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { status: 'tenant-missing' };
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffProofReviewDetailState('missing_staff_token', selectedTenant);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/proof-uploads/${encodeURIComponent(proofUploadId)}`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return proofDetailErrorState(response.status, body, selectedTenant);
  }

  const parsed = parseStaffProofUploadResponse(body);

  return readyStaffProofReviewDetailState(parsed.proofUpload, selectedTenant, parsed.requestId);
}

export async function requestStaffProofViewUrl(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  proofUploadId: string,
  fetchImpl: StaffWebFetch,
): Promise<StaffProofReviewDetailState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { status: 'tenant-missing' };
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffProofReviewDetailState('missing_staff_token', selectedTenant);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/proof-uploads/${encodeURIComponent(proofUploadId)}/view-url`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'POST',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return proofDetailErrorState(response.status, body, selectedTenant);
  }

  const parsed = parseStaffProofViewResponse(body);

  return viewUrlReadyStaffProofReviewDetailState(
    parsed.proofView,
    selectedTenant,
    parsed.requestId,
  );
}

export async function submitStaffDepositReviewAction(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  proofUploadId: string,
  input: StaffWebDepositReviewActionInput,
  fetchImpl: StaffWebFetch,
): Promise<StaffProofReviewDetailState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { status: 'tenant-missing' };
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffProofReviewDetailState('missing_staff_token', selectedTenant);
  }

  let payload;

  try {
    payload = staffDepositReviewActionPayload(input);
  } catch (error) {
    return errorStaffProofReviewDetailState(
      error instanceof Error ? error.message : 'invalid_deposit_review_input',
      selectedTenant,
    );
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/proof-uploads/${encodeURIComponent(proofUploadId)}/deposit-review`,
    {
      body: JSON.stringify(payload),
      headers: {
        authorization: `Bearer ${bearerToken}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return proofDetailErrorState(response.status, body, selectedTenant);
  }

  const parsed = parseStaffDepositReviewActionResponse(body);

  return actionCompleteStaffProofReviewDetailState(
    parsed.review.depositReview,
    parsed.review.proofUpload,
    selectedTenant,
    parsed.requestId,
  );
}

export async function loadStaffReadinessList(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  fetchImpl: StaffWebFetch,
): Promise<StaffReadinessListState> {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant) {
    return { registrations: [], status: 'tenant-missing' };
  }

  if (!selectedAuction) {
    return errorStaffReadinessListState('staff_auction_not_selected', selectedTenant);
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffReadinessListState(
      'missing_staff_token',
      selectedTenant,
      selectedAuction,
    );
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${selectedAuction.auctionId}/registrations/readiness`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return readinessListErrorState(response.status, body, selectedTenant, selectedAuction);
  }

  const parsed = parseStaffReadinessListResponse(body);

  return staffReadinessListStateFromRegistrations(
    parsed.registrations,
    selectedTenant,
    selectedAuction,
    parsed.requestId,
  );
}

export async function loadStaffReadinessDetail(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  auctionRegistrationId: string,
  fetchImpl: StaffWebFetch,
): Promise<StaffReadinessDetailState> {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant) {
    return { status: 'tenant-missing' };
  }

  if (!selectedAuction) {
    return errorStaffReadinessDetailState('staff_auction_not_selected', selectedTenant);
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffReadinessDetailState(
      'missing_staff_token',
      selectedTenant,
      selectedAuction,
    );
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${selectedAuction.auctionId}/registrations/${encodeURIComponent(auctionRegistrationId)}/readiness`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return readinessDetailErrorState(response.status, body, selectedTenant, selectedAuction);
  }

  const parsed = parseStaffReadinessDetailResponse(body);

  return staffReadinessDetailStateFromRegistration(
    parsed.registration,
    selectedTenant,
    selectedAuction,
    parsed.requestId,
  );
}

export async function loadStaffBidAttemptList(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  fetchImpl: StaffWebFetch,
  filters: StaffBidAttemptFilters = {},
): Promise<StaffBidAttemptListState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { bidAttempts: [], filters, status: 'tenant-missing' };
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffBidAttemptListState('missing_staff_token', selectedTenant, filters);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/bid-attempts${staffBidAttemptFilterQuery(filters)}`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return bidAttemptListErrorState(response.status, body, selectedTenant, filters);
  }

  const parsed = parseStaffBidAttemptListResponse(body);

  return staffBidAttemptListStateFromAttempts(
    parsed.bidAttempts,
    selectedTenant,
    filters,
    parsed.requestId,
  );
}

export async function loadStaffAuditEvents(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  fetchImpl: StaffWebFetch,
  filters: StaffAuditFilters = {},
): Promise<StaffAuditViewerState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { auditEvents: [], filters, status: 'tenant-missing' };
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffAuditViewerState('missing_staff_token', selectedTenant, filters);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/audit-events${staffAuditFilterQuery(filters)}`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return auditViewerErrorState(response.status, body, selectedTenant, filters);
  }

  const parsed = parseStaffAuditEventListResponse(body);

  return staffAuditViewerStateFromEvents(
    parsed.auditEvents,
    parsed.pagination,
    selectedTenant,
    filters,
    parsed.requestId,
  );
}

export async function downloadStaffCsvExport(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  request: StaffExportRequest,
  fetchImpl: StaffWebFetch,
  downloadTarget: StaffExportDownloadTarget,
  selectedAuction?: StaffWebAuction,
): Promise<StaffExportControlsState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { selectedAuction, status: 'tenant-missing' };
  }

  if (!canStaffExport(selectedTenant)) {
    return forbiddenStaffExportControlsState(
      'staff_export_forbidden',
      selectedTenant,
      selectedAuction,
      undefined,
      request.exportType,
    );
  }

  if (!bearerToken.trim()) {
    return forbiddenStaffExportControlsState(
      'missing_staff_token',
      selectedTenant,
      selectedAuction,
      undefined,
      request.exportType,
    );
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/exports/${request.exportType}${staffExportFilterQuery(request)}`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );

  if (!response.ok) {
    const body = await response.json();

    return exportControlsErrorState(
      response.status,
      body,
      selectedTenant,
      selectedAuction,
      request.exportType,
    );
  }

  if (!response.text) {
    return failedStaffExportControlsState(
      'staff_export_download_unavailable',
      selectedTenant,
      selectedAuction,
      undefined,
      request.exportType,
    );
  }

  const csv = await response.text();
  const filename = staffExportFilename(request.exportType);

  await downloadTarget.saveCsv(filename, csv);

  return downloadingStaffExportControlsState(
    request.exportType,
    filename,
    selectedTenant,
    selectedAuction,
  );
}

export async function loadStaffBidAttemptDetail(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  bidAttemptId: string,
  fetchImpl: StaffWebFetch,
): Promise<StaffBidAttemptDetailState> {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return { status: 'tenant-missing' };
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffBidAttemptDetailState('missing_staff_token', selectedTenant);
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/bid-attempts/${encodeURIComponent(bidAttemptId)}`,
    {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      method: 'GET',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return bidAttemptDetailErrorState(response.status, body, selectedTenant);
  }

  const parsed = parseStaffBidAttemptDetailResponse(body);

  return staffBidAttemptDetailStateFromAttempt(parsed.bidAttempt, selectedTenant, parsed.requestId);
}

export async function submitStaffRegistrationDecisionAction(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  auctionRegistrationId: string,
  input: StaffWebRegistrationDecisionInput,
  fetchImpl: StaffWebFetch,
): Promise<StaffReadinessDetailState> {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant) {
    return { status: 'tenant-missing' };
  }

  if (!selectedAuction) {
    return errorStaffReadinessDetailState('staff_auction_not_selected', selectedTenant);
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffReadinessDetailState(
      'missing_staff_token',
      selectedTenant,
      selectedAuction,
    );
  }

  let payload;

  try {
    payload = staffRegistrationDecisionPayload(input);
  } catch (error) {
    return errorStaffReadinessDetailState(
      error instanceof Error ? error.message : 'invalid_registration_decision_input',
      selectedTenant,
      selectedAuction,
    );
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${selectedAuction.auctionId}/registrations/${encodeURIComponent(auctionRegistrationId)}/decision`,
    {
      body: JSON.stringify(payload),
      headers: {
        authorization: `Bearer ${bearerToken}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return readinessDetailErrorState(response.status, body, selectedTenant, selectedAuction);
  }

  const parsed = parseStaffReadinessActionResponse(body, 'decision');

  return actionCompleteStaffReadinessDetailState(
    input.action,
    parsed.registration,
    selectedTenant,
    selectedAuction,
    parsed.requestId,
  );
}

export async function submitStaffRegistrationLimitAction(
  config: StaffWebConfig,
  bearerToken: string,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  auctionRegistrationId: string,
  input: StaffWebRegistrationLimitInput,
  fetchImpl: StaffWebFetch,
): Promise<StaffReadinessDetailState> {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant) {
    return { status: 'tenant-missing' };
  }

  if (!selectedAuction) {
    return errorStaffReadinessDetailState('staff_auction_not_selected', selectedTenant);
  }

  if (!bearerToken.trim()) {
    return unauthorizedStaffReadinessDetailState(
      'missing_staff_token',
      selectedTenant,
      selectedAuction,
    );
  }

  let payload;

  try {
    payload = staffRegistrationLimitPayload(input);
  } catch (error) {
    return errorStaffReadinessDetailState(
      error instanceof Error ? error.message : 'invalid_registration_limit_input',
      selectedTenant,
      selectedAuction,
    );
  }

  const response = await fetchImpl(
    `${config.apiBaseUrl.replace(/\/$/, '')}/staff/tenants/${selectedTenant.tenantId}/auctions/${selectedAuction.auctionId}/registrations/${encodeURIComponent(auctionRegistrationId)}/winning-lot-limit`,
    {
      body: JSON.stringify(payload),
      headers: {
        authorization: `Bearer ${bearerToken}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    },
  );
  const body = await response.json();

  if (!response.ok) {
    return readinessDetailErrorState(response.status, body, selectedTenant, selectedAuction);
  }

  const parsed = parseStaffReadinessActionResponse(body, 'limit');

  return actionCompleteStaffReadinessDetailState(
    'limit',
    parsed.registration,
    selectedTenant,
    selectedAuction,
    parsed.requestId,
  );
}

export function selectStaffAuction(
  state: StaffAuctionSetupState,
  auctionId: string,
): StaffAuctionSetupState {
  const selectedAuction = state.auctions.find((auction) => auction.auctionId === auctionId);

  if (!selectedAuction) {
    return {
      ...state,
      error: 'staff_auction_not_found',
      selectedAuction: undefined,
      status: 'error',
    };
  }

  return {
    ...state,
    error: undefined,
    selectedAuction,
    status: 'ready',
  };
}

export function selectStaffTenant(
  state: StaffTenantSelectorState,
  tenantId: string,
): StaffTenantSelectorState {
  const selectedTenant = state.tenants.find((tenant) => tenant.tenantId === tenantId);

  if (!selectedTenant) {
    return {
      ...state,
      error: 'staff_tenant_not_authorized',
      selectedTenant: undefined,
      status: 'error',
    };
  }

  return {
    ...state,
    error: undefined,
    selectedTenant,
    status: 'ready',
  };
}

export function persistSelectedStaffTenant(
  config: StaffWebConfig,
  user: StaffWebUser,
  selectedTenant: StaffWebTenant,
  storage: StaffWebSelectedTenantStorage,
): void {
  storage.setItem(selectedStaffTenantStorageKey(config, user), selectedTenant.tenantId);
}

export function restoreSelectedStaffTenant(
  config: StaffWebConfig,
  user: StaffWebUser,
  state: StaffTenantSelectorState,
  storage: StaffWebSelectedTenantStorage,
): StaffTenantSelectorState {
  const storedTenantId = storage.getItem(selectedStaffTenantStorageKey(config, user));

  if (!storedTenantId) {
    return state;
  }

  const restored = selectStaffTenant(state, storedTenantId);

  if (restored.status === 'error') {
    storage.removeItem(selectedStaffTenantStorageKey(config, user));
    return state;
  }

  return restored;
}

export function clearSelectedStaffTenant(
  config: StaffWebConfig,
  user: StaffWebUser,
  storage: StaffWebSelectedTenantStorage,
): void {
  storage.removeItem(selectedStaffTenantStorageKey(config, user));
}

export function buildHostedUiLoginUrl(config: StaffWebConfig, state = 'staff-login'): string {
  if (!config.cognitoHostedUiBaseUrl || !config.cognitoAppClientId || !config.loginRedirectUri) {
    throw new Error('Hosted UI login requires Cognito Hosted UI, app client, and redirect URI.');
  }

  const url = new URL('login', normalizedBaseUrl(config.cognitoHostedUiBaseUrl));

  url.searchParams.set('client_id', config.cognitoAppClientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('redirect_uri', config.loginRedirectUri);
  url.searchParams.set('state', state);

  return url.toString();
}

export function buildHostedUiLogoutUrl(config: StaffWebConfig): string {
  if (!config.cognitoHostedUiBaseUrl || !config.cognitoAppClientId || !config.logoutRedirectUri) {
    throw new Error('Hosted UI logout requires Cognito Hosted UI, app client, and logout URI.');
  }

  const url = new URL('logout', normalizedBaseUrl(config.cognitoHostedUiBaseUrl));

  url.searchParams.set('client_id', config.cognitoAppClientId);
  url.searchParams.set('logout_uri', config.logoutRedirectUri);

  return url.toString();
}

export async function loadCurrentStaffUser(
  config: StaffWebConfig,
  bearerToken: string,
  fetchImpl: StaffWebFetch,
): Promise<StaffAuthState> {
  if (!bearerToken.trim()) {
    return {
      error: 'missing_staff_token',
      status: 'error',
    };
  }

  const response = await fetchImpl(`${config.apiBaseUrl.replace(/\/$/, '')}/staff/me`, {
    headers: {
      authorization: `Bearer ${bearerToken}`,
    },
    method: 'GET',
  });
  const body = await response.json();

  if (!response.ok) {
    return {
      error: safeErrorCode(body),
      requestId: safeRequestId(body),
      status: 'error',
    };
  }

  const parsed = parseStaffMeResponse(body);

  return {
    requestId: parsed.requestId,
    status: 'authenticated',
    user: parsed.user,
  };
}

export function renderStaffAuthShell(
  config: StaffWebConfig,
  state: StaffAuthState,
  tenantState: StaffTenantSelectorState = initialStaffTenantSelectorState(),
  auctionState: StaffAuctionSetupState = initialStaffAuctionSetupState(),
  lotState: StaffLotSetupState = initialStaffLotSetupState(),
): string {
  const loginLink =
    config.cognitoHostedUiBaseUrl && config.cognitoAppClientId && config.loginRedirectUri
      ? `<a class="button primary" href="${escapeHtml(buildHostedUiLoginUrl(config))}">Sign in with Cognito</a>`
      : '<button class="button" disabled>Sign in unavailable</button>';
  const logoutLink =
    config.cognitoHostedUiBaseUrl && config.cognitoAppClientId && config.logoutRedirectUri
      ? `<a class="button" href="${escapeHtml(buildHostedUiLogoutUrl(config))}">Sign out</a>`
      : '<button class="button" data-action="logout">Sign out</button>';
  const devTokenForm = config.allowDevBearerToken
    ? [
        '<form data-auth-mode="dev-bearer">',
        '<label for="staff-dev-token">Local staff bearer token</label>',
        '<input id="staff-dev-token" name="staff-dev-token" type="password" autocomplete="off" />',
        '<button class="button" type="submit">Load staff user</button>',
        '</form>',
      ].join('')
    : '';

  return [
    '<main class="staff-auth-shell">',
    '<header>',
    '<strong>AuctionPro Staff</strong>',
    `<span>Environment: ${escapeHtml(config.appEnv)}</span>`,
    '</header>',
    renderStatePanel(
      config,
      state,
      tenantState,
      auctionState,
      lotState,
      loginLink,
      logoutLink,
      devTokenForm,
    ),
    '</main>',
  ].join('');
}

function renderStatePanel(
  config: StaffWebConfig,
  state: StaffAuthState,
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  lotState: StaffLotSetupState,
  loginLink: string,
  logoutLink: string,
  devTokenForm: string,
): string {
  if (state.status === 'loading') {
    return '<section><h1>Signing in</h1><p>Loading staff profile.</p></section>';
  }

  if (state.status === 'authenticated' && state.user) {
    return [
      '<section>',
      '<h1>Staff signed in</h1>',
      `<p>${escapeHtml(state.user.email)}</p>`,
      `<p>Status: ${escapeHtml(state.user.status)}</p>`,
      renderTenantSelector(config, tenantState),
      renderStaffAuctionSetup(tenantState, auctionState, lotState),
      logoutLink,
      '</section>',
    ].join('');
  }

  if (state.status === 'error') {
    return [
      '<section>',
      '<h1>Staff sign-in needs attention</h1>',
      `<p>${escapeHtml(state.error || 'staff_auth_error')}</p>`,
      loginLink,
      devTokenForm,
      '</section>',
    ].join('');
  }

  return [
    '<section>',
    '<h1>Staff sign in</h1>',
    '<p>Use the staff identity provider to continue.</p>',
    loginLink,
    devTokenForm,
    '</section>',
  ].join('');
}

export function renderStaffAuctionSetup(
  tenantState: StaffTenantSelectorState,
  state: StaffAuctionSetupState = initialStaffAuctionSetupState(),
  lotState: StaffLotSetupState = initialStaffLotSetupState(),
): string {
  const selectedTenant = currentSelectedTenant(tenantState);

  if (!selectedTenant) {
    return '';
  }

  const selectedTenantContext = [
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    `<p>Tenant role: ${escapeHtml(selectedTenant.role)}</p>`,
  ].join('');

  if (state.status === 'loading') {
    return [
      '<section data-staff-auction-setup>',
      '<h2>Auctions</h2>',
      selectedTenantContext,
      '<p>Loading auctions.</p>',
      '</section>',
    ].join('');
  }

  if (state.status === 'error' || state.status === 'validation-error') {
    return [
      '<section data-staff-auction-setup>',
      '<h2>Auctions</h2>',
      selectedTenantContext,
      `<p>${escapeHtml(state.error || 'staff_auction_error')}</p>`,
      renderAuctionCreateForm(selectedTenant),
      '</section>',
    ].join('');
  }

  if (state.status === 'created' && state.createdAuction) {
    return [
      '<section data-staff-auction-setup>',
      '<h2>Auctions</h2>',
      selectedTenantContext,
      `<p>Created: ${escapeHtml(state.createdAuction.title)}</p>`,
      renderAuctionList(state.auctions),
      renderAuctionSelector(state),
      renderStaffLotSetup(tenantState, state, lotState),
      renderAuctionCreateForm(selectedTenant),
      '</section>',
    ].join('');
  }

  if (state.status === 'ready') {
    return [
      '<section data-staff-auction-setup>',
      '<h2>Auctions</h2>',
      selectedTenantContext,
      renderAuctionList(state.auctions),
      renderAuctionSelector(state),
      renderStaffLotSetup(tenantState, state, lotState),
      renderAuctionCreateForm(selectedTenant),
      '</section>',
    ].join('');
  }

  if (state.status === 'empty') {
    return [
      '<section data-staff-auction-setup>',
      '<h2>Auctions</h2>',
      selectedTenantContext,
      '<p>No draft auctions have been created.</p>',
      renderAuctionCreateForm(selectedTenant),
      '</section>',
    ].join('');
  }

  return [
    '<section data-staff-auction-setup>',
    '<h2>Auctions</h2>',
    selectedTenantContext,
    renderAuctionCreateForm(selectedTenant),
    '</section>',
  ].join('');
}

export function renderStaffLotSetup(
  tenantState: StaffTenantSelectorState,
  auctionState: StaffAuctionSetupState,
  state: StaffLotSetupState = initialStaffLotSetupState(),
  bulkImportState: StaffBulkLotImportState = initialStaffBulkLotImportState(),
): string {
  const selectedTenant = currentSelectedTenant(tenantState);
  const selectedAuction = currentSelectedAuction(auctionState, selectedTenant);

  if (!selectedTenant || !selectedAuction) {
    return '';
  }

  const selectedContext = [
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    `<p>Selected auction: ${escapeHtml(selectedAuction.title)}</p>`,
  ].join('');

  if (state.status === 'loading') {
    return [
      '<section data-staff-lot-setup>',
      '<h3>Lots</h3>',
      selectedContext,
      '<p>Loading lots.</p>',
      '</section>',
    ].join('');
  }

  if (state.status === 'error' || state.status === 'validation-error') {
    return [
      '<section data-staff-lot-setup>',
      '<h3>Lots</h3>',
      selectedContext,
      `<p>${escapeHtml(state.error || 'staff_lot_error')}</p>`,
      renderLotCreateForm(selectedTenant, selectedAuction),
      renderBulkLotImport(selectedTenant, selectedAuction, bulkImportState),
      '</section>',
    ].join('');
  }

  if (state.status === 'created' && state.createdLot) {
    return [
      '<section data-staff-lot-setup>',
      '<h3>Lots</h3>',
      selectedContext,
      `<p>Created lot: ${escapeHtml(state.createdLot.lotNumber)} ${escapeHtml(state.createdLot.title)}</p>`,
      renderLotList(state.lots),
      renderLotCreateForm(selectedTenant, selectedAuction),
      renderBulkLotImport(selectedTenant, selectedAuction, bulkImportState),
      '</section>',
    ].join('');
  }

  if (state.status === 'ready') {
    return [
      '<section data-staff-lot-setup>',
      '<h3>Lots</h3>',
      selectedContext,
      renderLotList(state.lots),
      renderLotCreateForm(selectedTenant, selectedAuction),
      renderBulkLotImport(selectedTenant, selectedAuction, bulkImportState),
      '</section>',
    ].join('');
  }

  if (state.status === 'empty') {
    return [
      '<section data-staff-lot-setup>',
      '<h3>Lots</h3>',
      selectedContext,
      '<p>No draft lots have been created.</p>',
      renderLotCreateForm(selectedTenant, selectedAuction),
      renderBulkLotImport(selectedTenant, selectedAuction, bulkImportState),
      '</section>',
    ].join('');
  }

  return [
    '<section data-staff-lot-setup>',
    '<h3>Lots</h3>',
    selectedContext,
    renderLotCreateForm(selectedTenant, selectedAuction),
    renderBulkLotImport(selectedTenant, selectedAuction, bulkImportState),
    '</section>',
  ].join('');
}

export function renderStaffProofReviewQueue(state: StaffProofReviewQueueState): string {
  if (state.status === 'loading') {
    return '<section data-staff-proof-review-queue><h2>Proof review</h2><p>Loading proof queue.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-proof-review-queue><h2>Proof review</h2><p>Select a tenant to review proof uploads.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-proof-review-queue><h2>Proof review unavailable</h2><p>Staff proof review access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-proof-review-queue><h2>Proof review unavailable</h2><p>Proof upload was not found.</p></section>';
  }

  if (state.status === 'error') {
    return `<section data-staff-proof-review-queue><h2>Proof review unavailable</h2><p>${escapeHtml(
      state.error || 'staff_proof_review_error',
    )}</p></section>`;
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);

  return [
    '<section data-staff-proof-review-queue>',
    '<h2>Proof review</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    `<p>${escapeHtml(staffProofQueueMessage(state.status))}</p>`,
    state.proofUploads.length === 0
      ? '<p>No proof uploads need review.</p>'
      : renderStaffProofUploadList(state.proofUploads),
    '</section>',
  ].join('');
}

export function renderStaffProofReviewDetail(state: StaffProofReviewDetailState): string {
  if (state.status === 'loading') {
    return '<section data-staff-proof-review-detail><h2>Proof detail</h2><p>Loading proof detail.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-proof-review-detail><h2>Proof detail</h2><p>Select a tenant to review proof.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-proof-review-detail><h2>Proof detail unavailable</h2><p>Staff proof review access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-proof-review-detail><h2>Proof detail unavailable</h2><p>Proof upload was not found.</p></section>';
  }

  if (state.status === 'error') {
    return `<section data-staff-proof-review-detail><h2>Proof detail unavailable</h2><p>${escapeHtml(
      state.error || 'staff_proof_review_error',
    )}</p></section>`;
  }

  const proofUpload = requireStaffProofUpload(state.proofUpload);
  const selectedTenant = requireStaffTenant(state.selectedTenant);

  return [
    '<section data-staff-proof-review-detail>',
    '<h2>Proof detail</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    renderStaffProofUploadSummary(proofUpload),
    state.status === 'view-url-ready'
      ? `<p>Private document link ready for ${escapeHtml(String(state.proofView?.expiresInSeconds || 0))} seconds.</p>`
      : '',
    state.status === 'action-complete' && state.actionReview
      ? `<p>Review recorded: ${escapeHtml(state.actionReview.decision)}</p>`
      : '',
    renderStaffProofReviewControls(proofUpload),
    '</section>',
  ].join('');
}

export function renderStaffReadinessList(state: StaffReadinessListState): string {
  if (state.status === 'loading') {
    return '<section data-staff-readiness-list><h2>Readiness</h2><p>Loading readiness.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-readiness-list><h2>Readiness</h2><p>Select a tenant to review registrations.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-readiness-list><h2>Readiness unavailable</h2><p>Staff readiness access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-readiness-list><h2>Readiness unavailable</h2><p>Auction registrations were not found.</p></section>';
  }

  if (state.status === 'error') {
    return `<section data-staff-readiness-list><h2>Readiness unavailable</h2><p>${escapeHtml(
      state.error || 'staff_readiness_error',
    )}</p></section>`;
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);
  const selectedAuction = requireStaffAuction(state.selectedAuction);

  return [
    '<section data-staff-readiness-list>',
    '<h2>Readiness</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    `<p>Selected auction: ${escapeHtml(selectedAuction.title)}</p>`,
    `<p>${escapeHtml(staffReadinessMessage(state.status))}</p>`,
    state.registrations.length === 0
      ? '<p>No registrations are available for this auction.</p>'
      : renderStaffReadinessRegistrationList(state.registrations),
    '</section>',
  ].join('');
}

export function renderStaffReadinessDetail(state: StaffReadinessDetailState): string {
  if (state.status === 'loading') {
    return '<section data-staff-readiness-detail><h2>Readiness detail</h2><p>Loading readiness detail.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-readiness-detail><h2>Readiness detail</h2><p>Select a tenant to review readiness.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-readiness-detail><h2>Readiness detail unavailable</h2><p>Staff readiness access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-readiness-detail><h2>Readiness detail unavailable</h2><p>Registration was not found.</p></section>';
  }

  if (state.status === 'error') {
    return `<section data-staff-readiness-detail><h2>Readiness detail unavailable</h2><p>${escapeHtml(
      state.error || 'staff_readiness_error',
    )}</p></section>`;
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);
  const selectedAuction = requireStaffAuction(state.selectedAuction);
  const registration = requireStaffReadinessRegistration(state.registration);

  return [
    '<section data-staff-readiness-detail>',
    '<h2>Readiness detail</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    `<p>Selected auction: ${escapeHtml(selectedAuction.title)}</p>`,
    state.status === 'action-complete' && state.action
      ? `<p>Action recorded: ${escapeHtml(state.action)}</p>`
      : '',
    renderStaffReadinessRegistrationSummary(registration),
    renderStaffReadinessControls(registration),
    '</section>',
  ].join('');
}

export function renderStaffBidAttemptList(state: StaffBidAttemptListState): string {
  if (state.status === 'loading') {
    return '<section data-staff-bid-attempt-list><h2>Bid attempts</h2><p>Loading retained bid attempts.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-bid-attempt-list><h2>Bid attempts</h2><p>Select a tenant to inspect bid attempts.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-bid-attempt-list><h2>Bid attempts unavailable</h2><p>Staff bid-attempt access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-bid-attempt-list><h2>Bid attempts unavailable</h2><p>Bid attempts were not found.</p></section>';
  }

  if (state.status === 'error') {
    return `<section data-staff-bid-attempt-list><h2>Bid attempts unavailable</h2><p>${escapeHtml(
      state.error || 'staff_bid_attempt_error',
    )}</p></section>`;
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);

  return [
    '<section data-staff-bid-attempt-list>',
    '<h2>Bid attempts</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    renderStaffBidAttemptFilters(state.filters || {}),
    state.bidAttempts.length === 0
      ? '<p>No retained bid attempts match these filters.</p>'
      : renderStaffBidAttemptItems(state.bidAttempts),
    '</section>',
  ].join('');
}

export function renderStaffAuditViewer(state: StaffAuditViewerState): string {
  if (state.status === 'loading') {
    return '<section data-staff-audit-viewer><h2>Audit history</h2><p>Loading audit history.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-audit-viewer><h2>Audit history</h2><p>Select a tenant to review audit history.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-audit-viewer><h2>Audit history unavailable</h2><p>Staff audit access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-audit-viewer><h2>Audit history unavailable</h2><p>Audit events were not found.</p></section>';
  }

  if (state.status === 'error') {
    return `<section data-staff-audit-viewer><h2>Audit history unavailable</h2><p>${escapeHtml(
      state.error || 'staff_audit_error',
    )}</p></section>`;
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);

  return [
    '<section data-staff-audit-viewer>',
    '<h2>Audit history</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    renderStaffAuditFilters(state.filters || {}),
    renderStaffAuditActionBadges(),
    state.auditEvents.length === 0
      ? '<p>No audit events match these filters.</p>'
      : renderStaffAuditTable(state.auditEvents),
    renderStaffAuditPagination(state.pagination),
    '</section>',
  ].join('');
}

export function renderStaffExportControls(state: StaffExportControlsState): string {
  if (state.status === 'tenant-missing') {
    return '<section data-staff-export-controls><h2>Exports</h2><p>Select a tenant to export auction data.</p></section>';
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);

  if (!canStaffExport(selectedTenant)) {
    return '<section data-staff-export-controls><h2>Exports unavailable</h2><p>You do not have permission to export.</p></section>';
  }

  const statusMessage = staffExportStatusMessage(state);

  return [
    '<section data-staff-export-controls>',
    '<h2>Exports</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    state.selectedAuction
      ? `<p>Selected auction: ${escapeHtml(state.selectedAuction.title)}</p>`
      : '<p>No auction filter selected.</p>',
    renderStaffExportButtons(state),
    statusMessage
      ? `<p data-staff-export-status="${escapeHtml(state.status)}">${statusMessage}</p>`
      : '',
    '</section>',
  ].join('');
}

export function renderStaffBidAttemptDetail(state: StaffBidAttemptDetailState): string {
  if (state.status === 'loading') {
    return '<section data-staff-bid-attempt-detail><h2>Bid attempt detail</h2><p>Loading bid attempt.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-bid-attempt-detail><h2>Bid attempt detail</h2><p>Select a tenant to inspect bid attempts.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-bid-attempt-detail><h2>Bid attempt unavailable</h2><p>Staff bid-attempt access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-bid-attempt-detail><h2>Bid attempt unavailable</h2><p>Bid attempt was not found.</p></section>';
  }

  if (state.status === 'error') {
    return `<section data-staff-bid-attempt-detail><h2>Bid attempt unavailable</h2><p>${escapeHtml(
      state.error || 'staff_bid_attempt_error',
    )}</p></section>`;
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);
  const bidAttempt = requireStaffBidAttempt(state.bidAttempt);

  return [
    '<section data-staff-bid-attempt-detail>',
    '<h2>Bid attempt detail</h2>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    renderStaffBidAttemptSummary(bidAttempt),
    '</section>',
  ].join('');
}

export function renderStaffAuctionSummaryPolling(state: StaffAuctionSummaryPollingState): string {
  if (state.status === 'loading') {
    return '<section data-staff-auction-summary-polling><h2>Auction summary</h2><p>Loading auction summary.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-auction-summary-polling data-polling-status="tenant-missing"><h2>Auction summary</h2><p>Select a tenant to review lot closing status.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-auction-summary-polling data-polling-status="unauthorized"><h2>Auction summary unavailable</h2><p>Staff auction summary access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-auction-summary-polling data-polling-status="not-found"><h2>Auction summary unavailable</h2><p>Auction summary was not found.</p></section>';
  }

  if (state.status === 'error' || !state.summary) {
    return [
      '<section data-staff-auction-summary-polling data-polling-status="error">',
      '<h2>Auction summary unavailable</h2>',
      '<p>Unable to refresh auction summary.</p>',
      '</section>',
    ].join('');
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);
  const summary = state.summary;
  const staleAttrs = state.isStale
    ? ' data-state-stale="true" data-polling-status="retrying"'
    : ` data-state-stale="false" data-polling-status="${escapeHtml(state.status)}"`;

  return [
    `<section data-staff-auction-summary-polling${staleAttrs}>`,
    '<h2>Auction summary</h2>',
    state.isStale
      ? '<p data-polling-stale>Showing last update while reconnecting.</p>'
      : '<p data-polling-fresh>Live summary refreshed.</p>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    `<p>Auction: ${escapeHtml(summary.auction.title)}</p>`,
    `<p>Status: ${escapeHtml(summary.auction.status)}</p>`,
    renderStaffAuctionSummaryTrailingClose(summary.auction),
    '<dl>',
    `<dt>Live lots</dt><dd>${escapeHtml(String(summary.signals.liveLotCount))}</dd>`,
    `<dt>Finalizing lots</dt><dd>${escapeHtml(String(summary.signals.finalizingLotCount))}</dd>`,
    `<dt>Overdue open lots</dt><dd>${escapeHtml(String(summary.signals.overdueOpenLotCount))}</dd>`,
    `<dt>Server time</dt><dd>${escapeHtml(summary.serverTime)}</dd>`,
    '</dl>',
    renderStaffAuctionSummaryLotCounts(summary.lotCounts),
    renderStaffAuctionSummaryOverdueOpenLots(summary.overdueOpenLots),
    summary.liveLots.length === 0
      ? '<p>No live or finalizing lots are available.</p>'
      : renderStaffAuctionSummaryLiveLots(summary.liveLots),
    renderStaffAuctionSummaryOutcomeLots(summary.outcomeLots),
    '</section>',
  ].join('');
}

export function renderStaffDashboardSummaryPolling(
  state: StaffDashboardSummaryPollingState,
): string {
  if (state.status === 'loading') {
    return '<section data-staff-dashboard-summary><h2>Operational dashboard</h2><p>Loading dashboard.</p></section>';
  }

  if (state.status === 'tenant-missing') {
    return '<section data-staff-dashboard-summary data-polling-status="tenant-missing"><h2>Operational dashboard</h2><p>Select a tenant to review auction operations.</p></section>';
  }

  if (state.status === 'unauthorized') {
    return '<section data-staff-dashboard-summary data-polling-status="unauthorized"><h2>Operational dashboard unavailable</h2><p>Dashboard access is not available for this tenant.</p></section>';
  }

  if (state.status === 'not-found') {
    return '<section data-staff-dashboard-summary data-polling-status="not-found"><h2>Operational dashboard unavailable</h2><p>Auction dashboard was not found.</p></section>';
  }

  if (state.status === 'error' || !state.dashboardSummary) {
    return [
      '<section data-staff-dashboard-summary data-polling-status="error">',
      '<h2>Operational dashboard unavailable</h2>',
      '<p>Unable to refresh dashboard.</p>',
      '</section>',
    ].join('');
  }

  const selectedTenant = requireStaffTenant(state.selectedTenant);
  const summary = state.dashboardSummary;
  const staleAttrs = state.isStale
    ? ' data-state-stale="true" data-polling-status="retrying"'
    : ` data-state-stale="false" data-polling-status="${escapeHtml(state.status)}"`;

  return [
    `<section data-staff-dashboard-summary${staleAttrs}>`,
    '<h2>Operational dashboard</h2>',
    state.isStale
      ? '<p data-polling-stale>Showing last dashboard update while reconnecting.</p>'
      : '<p data-polling-fresh>Dashboard refreshed.</p>',
    '<header data-staff-dashboard-auction-status>',
    `<p>Selected tenant: ${escapeHtml(selectedTenant.companyName)}</p>`,
    `<h3>${escapeHtml(summary.auctionStatus.title)}</h3>`,
    `<p>Status: ${escapeHtml(summary.auctionStatus.status)}</p>`,
    `<p>Server time: ${escapeHtml(summary.serverTime)}</p>`,
    renderStaffDashboardSlice17Links(),
    '</header>',
    renderStaffDashboardLotStatus(summary),
    renderStaffDashboardReadiness(summary),
    renderStaffDashboardRegistrationQueue('Awaiting review', summary.awaitingReviewQueue),
    renderStaffDashboardRegistrationQueue('Blocked bidders', summary.blockedBidders),
    renderStaffDashboardRegistrationQueue('Limit reached bidders', summary.limitReachedBidders),
    renderStaffDashboardAcceptedBids(summary.recentAcceptedBids),
    renderStaffDashboardRejectedAttempts(summary.retainedRejectedBidAttempts),
    renderStaffDashboardFailedEmails(summary.failedEmailSummary),
    renderStaffDashboardWarnings(summary),
    '</section>',
  ].join('');
}

function renderStaffDashboardSlice17Links(): string {
  return [
    '<nav data-staff-dashboard-audit-export-links>',
    '<a href="#staff-audit">Audit history</a>',
    '<a href="#staff-exports">Exports</a>',
    '</nav>',
  ].join('');
}

export function staffAuctionSummaryLotSoftCloseDisplayStatus(
  lot: StaffAuctionSummary['liveLots'][number],
): 'extended' | 'max-reached' | 'not-extended' {
  if (lot.softCloseMaxExtensionsReached) {
    return 'max-reached';
  }

  return lot.softCloseExtensionCount > 0 ? 'extended' : 'not-extended';
}

function renderTenantSelector(config: StaffWebConfig, state: StaffTenantSelectorState): string {
  if (state.status === 'loading') {
    return '<section data-staff-tenant-selector><h2>Tenant access</h2><p>Loading tenant access.</p></section>';
  }

  if (state.status === 'empty') {
    return [
      '<section data-staff-tenant-selector>',
      '<h2>Tenant access</h2>',
      `<p>Environment: ${escapeHtml(config.appEnv)}</p>`,
      '<p>No active tenant access is available for this staff user.</p>',
      '</section>',
    ].join('');
  }

  if (state.status === 'error') {
    return [
      '<section data-staff-tenant-selector>',
      '<h2>Tenant access needs attention</h2>',
      `<p>${escapeHtml(state.error || 'staff_tenants_error')}</p>`,
      '</section>',
    ].join('');
  }

  if (state.status === 'ready') {
    const selectedTenantDisplay = state.selectedTenant
      ? [
          `<p>Selected tenant: ${escapeHtml(state.selectedTenant.companyName)}</p>`,
          `<p>Tenant role: ${escapeHtml(state.selectedTenant.role)}</p>`,
          `<p>Environment: ${escapeHtml(config.appEnv)}</p>`,
        ].join('')
      : '<p>Select a tenant to continue.</p>';

    return [
      '<section data-staff-tenant-selector>',
      '<h2>Tenant access</h2>',
      selectedTenantDisplay,
      '<label for="staff-tenant-select">Tenant</label>',
      '<select id="staff-tenant-select" name="staff-tenant-select">',
      '<option value="">Choose tenant</option>',
      state.tenants.map((tenant) => renderTenantOption(tenant, state.selectedTenant)).join(''),
      '</select>',
      '</section>',
    ].join('');
  }

  return [
    '<section data-staff-tenant-selector>',
    '<h2>Tenant access</h2>',
    '<p>Tenant access has not been loaded.</p>',
    '</section>',
  ].join('');
}

function renderTenantOption(tenant: StaffWebTenant, selectedTenant?: StaffWebTenant): string {
  const selected = selectedTenant && selectedTenant.tenantId === tenant.tenantId ? ' selected' : '';

  return [
    `<option value="${escapeHtml(tenant.tenantId)}"${selected}>`,
    escapeHtml(`${tenant.companyName} (${tenant.slug})`),
    '</option>',
  ].join('');
}

function renderAuctionList(auctions: StaffWebAuction[]): string {
  if (auctions.length === 0) {
    return '<p>No draft auctions have been created.</p>';
  }

  return [
    '<ul data-staff-auction-list>',
    auctions
      .map((auction) =>
        [
          '<li>',
          `<strong>${escapeHtml(auction.title)}</strong>`,
          `<span>${escapeHtml(auction.status)}</span>`,
          `<span>${escapeHtml(auction.currency)}</span>`,
          '</li>',
        ].join(''),
      )
      .join(''),
    '</ul>',
  ].join('');
}

function renderAuctionSelector(state: StaffAuctionSetupState): string {
  if (state.auctions.length === 0) {
    return '';
  }

  return [
    '<label for="staff-auction-select">Auction</label>',
    '<select id="staff-auction-select" name="staff-auction-select">',
    '<option value="">Choose auction</option>',
    state.auctions.map((auction) => renderAuctionOption(auction, state.selectedAuction)).join(''),
    '</select>',
  ].join('');
}

function renderAuctionOption(auction: StaffWebAuction, selectedAuction?: StaffWebAuction): string {
  const selected =
    selectedAuction && selectedAuction.auctionId === auction.auctionId ? ' selected' : '';

  return [
    `<option value="${escapeHtml(auction.auctionId)}"${selected}>`,
    escapeHtml(auction.title),
    '</option>',
  ].join('');
}

function renderAuctionCreateForm(selectedTenant: StaffWebTenant): string {
  return [
    '<form data-staff-auction-create>',
    `<input type="hidden" name="tenantId" value="${escapeHtml(selectedTenant.tenantId)}" />`,
    '<label for="auction-title">Title</label>',
    '<input id="auction-title" name="title" type="text" />',
    '<label for="auction-timezone">Timezone</label>',
    '<input id="auction-timezone" name="timezone" type="text" />',
    '<label for="auction-currency">Currency</label>',
    '<input id="auction-currency" name="currency" type="text" maxlength="3" />',
    '<label for="auction-opens">Opens</label>',
    '<input id="auction-opens" name="biddingOpensAt" type="datetime-local" />',
    '<label for="auction-closes">Closes</label>',
    '<input id="auction-closes" name="biddingClosesAt" type="datetime-local" />',
    '<button class="button" type="submit">Create draft auction</button>',
    '</form>',
  ].join('');
}

function renderLotList(lots: StaffWebLot[]): string {
  if (lots.length === 0) {
    return '<p>No draft lots have been created.</p>';
  }

  return [
    '<ul data-staff-lot-list>',
    lots
      .map((lot) =>
        [
          '<li>',
          `<strong>${escapeHtml(lot.lotNumber)}</strong>`,
          `<span>${escapeHtml(lot.title)}</span>`,
          `<span>${escapeHtml(lot.openingBidAmount)}</span>`,
          '</li>',
        ].join(''),
      )
      .join(''),
    '</ul>',
  ].join('');
}

function renderStaffAuctionSummaryTrailingClose(auction: StaffAuctionSummary['auction']): string {
  if (!auction.trailingClose.enabled) {
    return '';
  }

  const reason =
    auction.trailingClose.reason === 'accepted_bid_in_trailing_window'
      ? 'The auction close was extended after accepted bid activity in the trailing-close window.'
      : 'Global trailing close is enabled; no accepted trailing-window bid has extended it yet.';

  return [
    '<section data-staff-global-trailing-close>',
    '<h3>Global trailing close</h3>',
    `<p>${escapeHtml(reason)}</p>`,
    '<dl>',
    `<dt>Effective close</dt><dd>${escapeHtml(auction.effectiveCloseAt || 'Not available')}</dd>`,
    `<dt>Extensions</dt><dd>${escapeHtml(String(auction.trailingClose.extensionCount))}</dd>`,
    `<dt>Audit reason</dt><dd>${escapeHtml(auction.trailingClose.reason)}</dd>`,
    '</dl>',
    '</section>',
  ].join('');
}

function renderStaffAuctionSummaryLotCounts(lotCounts: Record<string, number>): string {
  const entries = Object.entries(lotCounts).sort(([left], [right]) => left.localeCompare(right));

  if (entries.length === 0) {
    return '<p>No lot counts are available.</p>';
  }

  return [
    '<ul data-staff-auction-summary-counts>',
    entries
      .map(
        ([status, count]) =>
          `<li><span>${escapeHtml(status)}</span><span>${escapeHtml(String(count))}</span></li>`,
      )
      .join(''),
    '</ul>',
  ].join('');
}

function renderStaffDashboardLotStatus(summary: StaffDashboardSummary): string {
  const counts = summary.lotCounts;
  const statuses = [
    'published',
    'open',
    'closing',
    'finalizing',
    'sold',
    'passed',
    'withdrawn',
    'archived',
  ];

  return [
    '<section data-staff-dashboard-lot-status>',
    '<h3>Lot status</h3>',
    '<dl>',
    statuses
      .map(
        (status) =>
          `<dt>${escapeHtml(status)}</dt><dd>${escapeHtml(String(counts[status] || 0))}</dd>`,
      )
      .join(''),
    '</dl>',
    '</section>',
  ].join('');
}

function renderStaffDashboardReadiness(summary: StaffDashboardSummary): string {
  return [
    '<section data-staff-dashboard-readiness>',
    '<h3>Bidder readiness</h3>',
    '<dl>',
    `<dt>Ready</dt><dd>${escapeHtml(String(summary.bidderReadinessCounts.ready))}</dd>`,
    `<dt>Awaiting review</dt><dd>${escapeHtml(
      String(summary.bidderReadinessCounts.awaitingReview),
    )}</dd>`,
    `<dt>Blocked</dt><dd>${escapeHtml(String(summary.bidderReadinessCounts.blocked))}</dd>`,
    `<dt>Limit reached</dt><dd>${escapeHtml(
      String(summary.bidderReadinessCounts.limitReached),
    )}</dd>`,
    '</dl>',
    '</section>',
  ].join('');
}

function renderStaffDashboardRegistrationQueue(
  heading: string,
  registrations: StaffDashboardRegistrationSummary[],
): string {
  const dataName = heading.toLowerCase().replaceAll(' ', '-');

  if (registrations.length === 0) {
    return `<section data-staff-dashboard-${escapeHtml(dataName)}><h3>${escapeHtml(heading)}</h3><p>No bidders in this queue.</p></section>`;
  }

  return [
    `<section data-staff-dashboard-${escapeHtml(dataName)}>`,
    `<h3>${escapeHtml(heading)}</h3>`,
    '<ul>',
    registrations
      .map((registration) => `<li>${renderStaffDashboardRegistration(registration)}</li>`)
      .join(''),
    '</ul>',
    '</section>',
  ].join('');
}

function renderStaffDashboardRegistration(registration: StaffDashboardRegistrationSummary): string {
  return [
    `<a href="${escapeHtml(staffReadinessDetailHref(registration.auctionRegistrationId))}">${escapeHtml(
      registration.bidder.label,
    )}</a>`,
    `<span>${escapeHtml(registration.bidder.email)}</span>`,
    `<span>${escapeHtml(registration.readinessStatus)}</span>`,
    `<span>${escapeHtml(registration.registrationStatus)}</span>`,
    `<span>Winning lots: ${escapeHtml(String(registration.counts.totalWinningLotCount))}</span>`,
    `<span>Limit: ${escapeHtml(
      registration.limit.isUnlimited
        ? 'unlimited'
        : String(registration.limit.maxWinningLotLimit ?? 'not approved'),
    )}</span>`,
    registration.manualBlock.blocked && registration.manualBlock.reason
      ? `<span>Manual block: ${escapeHtml(registration.manualBlock.reason)}</span>`
      : '',
    registration.blockers.length > 0
      ? `<span>Blockers: ${escapeHtml(registration.blockers.join(', '))}</span>`
      : '',
    `<a href="${escapeHtml(staffProofReviewHref(registration.auctionRegistrationId))}">Proof review</a>`,
  ].join('');
}

function renderStaffDashboardAcceptedBids(
  bids: StaffDashboardSummary['recentAcceptedBids'],
): string {
  if (bids.length === 0) {
    return '<section data-staff-dashboard-accepted-bids><h3>Recent accepted bids</h3><p>No accepted bids yet.</p></section>';
  }

  return [
    '<section data-staff-dashboard-accepted-bids>',
    '<h3>Recent accepted bids</h3>',
    '<ul>',
    bids
      .map(
        (bid) =>
          `<li><a href="${escapeHtml(staffLotDetailHref(bid.lot.lotId))}">${escapeHtml(
            `${bid.lot.lotNumber} ${bid.lot.title}`,
          )}</a><span>${escapeHtml(bid.bidder.label)}</span><span>${escapeHtml(
            bid.amount,
          )}</span><span>${escapeHtml(bid.acceptedAt)}</span></li>`,
      )
      .join(''),
    '</ul>',
    '</section>',
  ].join('');
}

function renderStaffDashboardRejectedAttempts(
  attempts: StaffDashboardSummary['retainedRejectedBidAttempts'],
): string {
  if (attempts.length === 0) {
    return '<section data-staff-dashboard-rejected-attempts><h3>Retained rejected bid attempts</h3><p>No retained rejected bid attempts.</p></section>';
  }

  return [
    '<section data-staff-dashboard-rejected-attempts>',
    '<h3>Retained rejected bid attempts</h3>',
    '<ul>',
    attempts
      .map(
        (attempt) =>
          `<li><a href="${escapeHtml(staffLotDetailHref(attempt.lot.lotId))}">${escapeHtml(
            `${attempt.lot.lotNumber} ${attempt.lot.title}`,
          )}</a><span>${escapeHtml(attempt.bidder?.label || 'Unknown bidder')}</span><span data-bid-attempt-reason="${escapeHtml(
            attempt.rejectionCode,
          )}">${escapeHtml(attempt.rejectionMessage)}</span><span>${escapeHtml(
            attempt.attemptedAt,
          )}</span></li>`,
      )
      .join(''),
    '</ul>',
    '</section>',
  ].join('');
}

function renderStaffDashboardFailedEmails(
  emailSummary: StaffDashboardSummary['failedEmailSummary'],
): string {
  if (emailSummary.status !== 'available') {
    return [
      '<section data-staff-dashboard-failed-emails data-email-signal="no_signal">',
      '<h3>Failed emails</h3>',
      '<p>Email failure visibility is not yet available.</p>',
      '</section>',
    ].join('');
  }

  const total = emailSummary.failedCount + emailSummary.retryingCount;

  if (total === 0) {
    return [
      '<section data-staff-dashboard-failed-emails data-email-signal="available">',
      '<h3>Failed emails</h3>',
      '<dl>',
      '<dt>Failed</dt><dd>0</dd>',
      '<dt>Retrying</dt><dd>0</dd>',
      '<dt>Retry backlog</dt><dd>0</dd>',
      '</dl>',
      '<p>No failed or retrying emails.</p>',
      '</section>',
    ].join('');
  }

  return [
    '<section data-staff-dashboard-failed-emails data-email-signal="available">',
    '<h3>Failed emails</h3>',
    '<dl>',
    `<dt>Failed</dt><dd>${escapeHtml(String(emailSummary.failedCount))}</dd>`,
    `<dt>Retrying</dt><dd>${escapeHtml(String(emailSummary.retryingCount))}</dd>`,
    `<dt>Retry backlog</dt><dd>${escapeHtml(String(emailSummary.backlogCount))}</dd>`,
    '</dl>',
    emailSummary.recentFailedRows.length === 0
      ? '<p>No recent failed emails.</p>'
      : `<ul>${emailSummary.recentFailedRows.map(renderStaffDashboardFailedEmailRow).join('')}</ul>`,
    '</section>',
  ].join('');
}

function renderStaffDashboardFailedEmailRow(row: StaffDashboardFailedEmailRow): string {
  return [
    '<li>',
    `<a href="${escapeHtml(staffEmailOutboxDetailHref(row.emailOutboxId))}">${escapeHtml(
      row.notificationType,
    )}</a>`,
    `<span>${escapeHtml(row.templateKey)}</span>`,
    row.lotId ? `<a href="${escapeHtml(staffLotDetailHref(row.lotId))}">Lot</a>` : '',
    row.auctionRegistrationId
      ? `<a href="${escapeHtml(staffReadinessDetailHref(row.auctionRegistrationId))}">Registration</a>`
      : '',
    `<span>${escapeHtml(row.failedAt || 'not recorded')}</span>`,
    `<span>Retries: ${escapeHtml(String(row.retryCount))}</span>`,
    row.lastError ? `<span>${escapeHtml(row.lastError)}</span>` : '',
    '</li>',
  ].join('');
}

function renderStaffDashboardWarnings(summary: StaffDashboardSummary): string {
  return [
    '<section data-staff-dashboard-warnings>',
    '<h3>Operational warnings</h3>',
    '<dl>',
    `<dt>Failed email count</dt><dd data-email-signal="${escapeHtml(
      summary.failedEmailCount.status,
    )}">${escapeHtml(staffDashboardEmailSignalText(summary.failedEmailCount))}</dd>`,
    `<dt>Close-worker health</dt><dd data-close-worker-health="${escapeHtml(
      summary.closeWorkerHealth.status,
    )}">${escapeHtml(staffDashboardCloseWorkerText(summary.closeWorkerHealth))}</dd>`,
    `<dt>Overdue open lots</dt><dd>${escapeHtml(String(summary.overdueOpenLots.length))}</dd>`,
    '</dl>',
    summary.overdueOpenLots.length === 0
      ? '<p>No overdue open lots.</p>'
      : `<ul>${summary.overdueOpenLots
          .map(
            (lot) =>
              `<li><a href="${escapeHtml(staffLotDetailHref(lot.lot.lotId))}">${escapeHtml(
                `${lot.lot.lotNumber} ${lot.lot.title}`,
              )}</a><span>${escapeHtml(lot.effectiveCloseAt)}</span><span>${escapeHtml(
                String(lot.secondsSinceDue),
              )} seconds since due</span></li>`,
          )
          .join('')}</ul>`,
    '</section>',
  ].join('');
}

function staffDashboardEmailSignalText(
  failedEmailCount: StaffDashboardSummary['failedEmailCount'],
): string {
  if (failedEmailCount.status !== 'available') {
    return 'Email signal not yet enabled.';
  }

  return `${failedEmailCount.count} failed or retrying emails (${failedEmailCount.failed} failed, ${failedEmailCount.retrying} retrying)`;
}

function staffDashboardCloseWorkerText(health: StaffDashboardSummary['closeWorkerHealth']): string {
  if (health.status === 'no_signal') {
    return 'No close-worker signal.';
  }

  return `${health.status} from ${health.source}`;
}

function staffReadinessDetailHref(auctionRegistrationId: string): string {
  return `#staff-readiness/${encodeURIComponent(auctionRegistrationId)}`;
}

function staffProofReviewHref(auctionRegistrationId: string): string {
  return `#staff-proof-review/${encodeURIComponent(auctionRegistrationId)}`;
}

function staffEmailOutboxDetailHref(emailOutboxId: string): string {
  return `#staff-email-outbox/${encodeURIComponent(emailOutboxId)}`;
}

function staffLotDetailHref(lotId: string): string {
  return `#staff-lots/${encodeURIComponent(lotId)}`;
}

function renderStaffAuctionSummaryLiveLots(liveLots: StaffAuctionSummary['liveLots']): string {
  return [
    '<ul data-staff-auction-summary-live-lots>',
    liveLots
      .map((lot) =>
        [
          '<li>',
          `<strong>${escapeHtml(lot.lotNumber)} ${escapeHtml(lot.title)}</strong>`,
          `<span>${escapeHtml(lot.displayStatus)}</span>`,
          lot.currentBidAmount
            ? `<span>Current bid: ${escapeHtml(lot.currentBidAmount)}</span>`
            : '<span>Current bid: No bids yet</span>',
          `<span>Current increment: ${escapeHtml(lot.currentBidIncrement)}</span>`,
          `<span>Next required: ${escapeHtml(lot.nextRequiredBid)}</span>`,
          `<span>Leader present: ${escapeHtml(lot.currentLeader.isPresent ? 'yes' : 'no')}</span>`,
          `<span>Closes: ${escapeHtml(lot.effectiveCloseAt)}</span>`,
          renderStaffAuctionSummarySoftClose(lot),
          '</li>',
        ].join(''),
      )
      .join(''),
    '</ul>',
  ].join('');
}

function renderStaffAuctionSummaryOverdueOpenLots(
  overdueLots: StaffAuctionSummary['overdueOpenLots'],
): string {
  if (overdueLots.length === 0) {
    return '<section data-staff-overdue-open><h3>Overdue open lots</h3><p>No overdue open lots.</p></section>';
  }

  return [
    '<section data-staff-overdue-open>',
    '<h3>Overdue open lots</h3>',
    '<ul>',
    overdueLots
      .map((lot) =>
        [
          '<li>',
          `<p>${escapeHtml(lot.message)}</p>`,
          '<dl>',
          `<dt>Tenant</dt><dd>${escapeHtml(lot.tenantId)}</dd>`,
          `<dt>Auction</dt><dd>${escapeHtml(lot.auctionId)}</dd>`,
          `<dt>Lot</dt><dd>${escapeHtml(lot.lotId)}</dd>`,
          `<dt>Effective close</dt><dd>${escapeHtml(lot.effectiveCloseAt)}</dd>`,
          `<dt>Seconds since due</dt><dd>${escapeHtml(String(lot.secondsSinceDue))}</dd>`,
          '</dl>',
          '</li>',
        ].join(''),
      )
      .join(''),
    '</ul>',
    '</section>',
  ].join('');
}

function renderStaffAuctionSummaryOutcomeLots(
  outcomeLots: StaffAuctionSummary['outcomeLots'],
): string {
  if (outcomeLots.length === 0) {
    return '<section data-staff-lot-outcomes><h3>Lot outcomes</h3><p>No sold or passed lots are available.</p></section>';
  }

  return [
    '<section data-staff-lot-outcomes>',
    '<h3>Lot outcomes</h3>',
    '<ul>',
    outcomeLots.map((lot) => `<li>${renderStaffAuctionSummaryOutcomeLot(lot)}</li>`).join(''),
    '</ul>',
    '</section>',
  ].join('');
}

function renderStaffAuctionSummaryOutcomeLot(
  lot: StaffAuctionSummary['outcomeLots'][number],
): string {
  return [
    `<strong>${escapeHtml(lot.lotNumber)} ${escapeHtml(lot.title)}</strong>`,
    `<span data-staff-lot-outcome="${escapeHtml(lot.displayStatus)}">${escapeHtml(
      lot.displayStatus,
    )}</span>`,
    '<dl>',
    `<dt>Lot</dt><dd>${escapeHtml(lot.lotId)}</dd>`,
    `<dt>Stored status</dt><dd>${escapeHtml(lot.storedStatus)}</dd>`,
    `<dt>Effective close</dt><dd>${escapeHtml(lot.effectiveCloseAt)}</dd>`,
    `<dt>Finalized at</dt><dd>${escapeHtml(lot.finalOutcome.finalizedAt || 'Not finalized')}</dd>`,
    `<dt>Final sale amount</dt><dd>${escapeHtml(lot.finalOutcome.finalSaleAmount || 'None')}</dd>`,
    `<dt>Winner bidder profile</dt><dd>${escapeHtml(
      lot.finalOutcome.winnerBidderProfileId || 'None',
    )}</dd>`,
    `<dt>Winner auction registration</dt><dd>${escapeHtml(
      lot.finalOutcome.winnerAuctionRegistrationId || 'None',
    )}</dd>`,
    '</dl>',
  ].join('');
}

function renderStaffAuctionSummarySoftClose(lot: StaffAuctionSummary['liveLots'][number]): string {
  const status = staffAuctionSummaryLotSoftCloseDisplayStatus(lot);

  return [
    `<span data-staff-soft-close-status="${escapeHtml(status)}">`,
    `Soft-close extensions: ${escapeHtml(String(lot.softCloseExtensionCount))}`,
    '</span>',
    status !== 'not-extended'
      ? `<span data-staff-soft-close-indicator>Soft close ${escapeHtml(status)}</span>`
      : '',
  ].join('');
}

function renderLotCreateForm(
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
): string {
  return [
    '<form data-staff-lot-create>',
    `<input type="hidden" name="tenantId" value="${escapeHtml(selectedTenant.tenantId)}" />`,
    `<input type="hidden" name="auctionId" value="${escapeHtml(selectedAuction.auctionId)}" />`,
    '<label for="lot-number">Lot number</label>',
    '<input id="lot-number" name="lotNumber" type="text" />',
    '<label for="lot-title">Title</label>',
    '<input id="lot-title" name="title" type="text" />',
    '<label for="lot-opening-bid">Opening bid</label>',
    '<input id="lot-opening-bid" name="openingBidAmount" type="number" min="0" step="0.01" />',
    '<label for="lot-minimum-increment">Minimum increment</label>',
    '<input id="lot-minimum-increment" name="minimumBidIncrement" type="number" min="0.01" step="0.01" />',
    '<label for="lot-scheduled-close">Scheduled close</label>',
    '<input id="lot-scheduled-close" name="scheduledCloseAt" type="datetime-local" />',
    '<label for="lot-effective-close">Effective close</label>',
    '<input id="lot-effective-close" name="effectiveCloseAt" type="datetime-local" />',
    '<button class="button" type="submit">Create draft lot</button>',
    '</form>',
  ].join('');
}

function renderBulkLotImport(
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
  state: StaffBulkLotImportState,
): string {
  const result =
    state.status === 'loading'
      ? '<p>Validating CSV.</p>'
      : state.status === 'success'
        ? `<p>Imported ${escapeHtml(String(state.rowCount))} draft lots.</p>`
        : state.status === 'ready'
          ? `<p>${escapeHtml(String(state.rowCount))} rows are ready to import.</p>`
          : state.errors.length > 0
            ? `<ul data-staff-bulk-lot-errors>${state.errors.map((error) => `<li>Line ${escapeHtml(String(error.line))}: ${escapeHtml(error.code)}${error.fields ? ` (${escapeHtml(error.fields.join(', '))})` : ''}</li>`).join('')}</ul>`
            : state.error
              ? `<p>${escapeHtml(state.error)}</p>`
              : '';

  return [
    '<section data-staff-bulk-lot-import>',
    '<h4>Bulk import draft lots</h4>',
    '<p>CSV columns: lot_number, title, opening_bid_amount, minimum_bid_increment, scheduled_close_at, effective_close_at. Optional: description, category.</p>',
    `<form data-staff-bulk-lot-import data-tenant-id="${escapeHtml(selectedTenant.tenantId)}" data-auction-id="${escapeHtml(selectedAuction.auctionId)}">`,
    '<label for="bulk-lot-csv">CSV file</label>',
    '<input id="bulk-lot-csv" name="csv" type="file" accept=".csv,text/csv" />',
    '<button class="button" type="submit">Validate CSV</button>',
    '<button class="button" type="submit" name="mode" value="import">Import draft lots</button>',
    '</form>',
    result,
    '</section>',
  ].join('');
}

function renderStaffProofUploadList(proofUploads: StaffWebProofUpload[]): string {
  return [
    '<ul data-staff-proof-upload-list>',
    proofUploads
      .map((proofUpload) => `<li>${renderStaffProofUploadSummary(proofUpload)}</li>`)
      .join(''),
    '</ul>',
  ].join('');
}

function renderStaffProofUploadSummary(proofUpload: StaffWebProofUpload): string {
  return [
    '<article data-staff-proof-upload>',
    `<h3>${escapeHtml(proofUpload.bidderFirstName)} ${escapeHtml(proofUpload.bidderLastName)}</h3>`,
    '<dl>',
    `<dt>Auction</dt><dd>${escapeHtml(proofUpload.auctionTitle)}</dd>`,
    `<dt>Bidder email</dt><dd>${escapeHtml(proofUpload.bidderEmail)}</dd>`,
    `<dt>Proof status</dt><dd>${escapeHtml(proofUpload.proofStatus)}</dd>`,
    `<dt>Deposit status</dt><dd>${escapeHtml(proofUpload.depositStatus)}</dd>`,
    `<dt>File</dt><dd>${escapeHtml(proofUpload.originalFilename || 'proof document')}</dd>`,
    `<dt>MIME type</dt><dd>${escapeHtml(proofUpload.mimeType || 'unknown')}</dd>`,
    `<dt>File size</dt><dd>${escapeHtml(String(proofUpload.fileSizeBytes ?? 'unknown'))}</dd>`,
    '</dl>',
    '</article>',
  ].join('');
}

function renderStaffProofReviewControls(proofUpload: StaffWebProofUpload): string {
  return [
    '<div data-staff-proof-review-actions>',
    `<form data-staff-proof-view-url><input type="hidden" name="proofUploadId" value="${escapeHtml(
      proofUpload.proofUploadId,
    )}" /><button class="button" type="submit">Open private document</button></form>`,
    '<form data-staff-proof-verify>',
    `<input type="hidden" name="proofUploadId" value="${escapeHtml(proofUpload.proofUploadId)}" />`,
    '<label for="verified-amount">Verified amount</label>',
    '<input id="verified-amount" name="verifiedAmount" type="number" min="0" step="0.01" />',
    '<label for="verified-currency">Currency</label>',
    '<input id="verified-currency" name="verifiedCurrency" type="text" maxlength="3" />',
    '<label for="payment-reference">Payment reference</label>',
    '<input id="payment-reference" name="paymentReference" type="text" />',
    '<label for="payment-date">Payment date</label>',
    '<input id="payment-date" name="paymentDate" type="date" />',
    '<button class="button" type="submit">Verify deposit</button>',
    '</form>',
    '<form data-staff-proof-reject>',
    `<input type="hidden" name="proofUploadId" value="${escapeHtml(proofUpload.proofUploadId)}" />`,
    '<label for="reject-reason">Reason</label>',
    '<textarea id="reject-reason" name="reason"></textarea>',
    '<button class="button" type="submit">Reject proof</button>',
    '</form>',
    '<form data-staff-proof-resubmission>',
    `<input type="hidden" name="proofUploadId" value="${escapeHtml(proofUpload.proofUploadId)}" />`,
    '<label for="resubmission-reason">Reason</label>',
    '<textarea id="resubmission-reason" name="reason"></textarea>',
    '<button class="button" type="submit">Request resubmission</button>',
    '</form>',
    '</div>',
  ].join('');
}

function renderStaffReadinessRegistrationList(
  registrations: StaffWebReadinessRegistration[],
): string {
  return [
    '<ul data-staff-readiness-registration-list>',
    registrations
      .map((registration) => `<li>${renderStaffReadinessRegistrationSummary(registration)}</li>`)
      .join(''),
    '</ul>',
  ].join('');
}

function renderStaffReadinessRegistrationSummary(
  registration: StaffWebReadinessRegistration,
): string {
  return [
    '<article data-staff-readiness-registration>',
    `<h3>${escapeHtml(registration.bidder.firstName)} ${escapeHtml(
      registration.bidder.lastName,
    )}</h3>`,
    '<dl>',
    `<dt>Bidder email</dt><dd>${escapeHtml(registration.bidder.email)}</dd>`,
    `<dt>Registration status</dt><dd>${escapeHtml(registration.registrationStatus)}</dd>`,
    `<dt>Readiness status</dt><dd>${escapeHtml(registration.readinessStatus)}</dd>`,
    `<dt>Terms accepted</dt><dd>${registration.terms.accepted ? 'Yes' : 'No'}</dd>`,
    `<dt>Proof status</dt><dd>${escapeHtml(registration.proof.status)}</dd>`,
    `<dt>Deposit status</dt><dd>${escapeHtml(registration.deposit.status)}</dd>`,
    registration.deposit.verifiedAmount !== null
      ? `<dt>Verified deposit</dt><dd>${escapeHtml(
          `${registration.deposit.verifiedAmount} ${
            registration.deposit.verifiedCurrency || ''
          }`.trim(),
        )}</dd>`
      : '',
    `<dt>Winning-lot limit</dt><dd>${escapeHtml(staffReadinessLimitText(registration))}</dd>`,
    `<dt>Limit indicator</dt><dd data-staff-readiness-limit-indicator="${escapeHtml(
      staffReadinessLimitIndicatorStatus(registration),
    )}">${escapeHtml(staffReadinessLimitIndicatorText(registration))}</dd>`,
    `<dt>Current leading lots</dt><dd>${escapeHtml(
      String(registration.counts.currentLeadingLotCount),
    )}</dd>`,
    `<dt>Sold lots</dt><dd>${escapeHtml(String(registration.counts.soldLotCount))}</dd>`,
    `<dt>Total winning lots</dt><dd>${escapeHtml(
      String(registration.counts.totalWinningLotCount),
    )}</dd>`,
    `<dt>Manual block</dt><dd>${registration.manualBlock.blocked ? 'Yes' : 'No'}</dd>`,
    registration.manualBlock.reason
      ? `<dt>Manual block reason</dt><dd>${escapeHtml(registration.manualBlock.reason)}</dd>`
      : '',
    registration.review.staffNotes
      ? `<dt>Staff notes</dt><dd>${escapeHtml(registration.review.staffNotes)}</dd>`
      : '',
    registration.blockers.length > 0
      ? `<dt>Blockers</dt><dd>${escapeHtml(registration.blockers.join(', '))}</dd>`
      : '',
    '</dl>',
    '</article>',
  ].join('');
}

function renderStaffBidAttemptItems(bidAttempts: StaffWebBidAttempt[]): string {
  return [
    '<ul data-staff-bid-attempt-items>',
    bidAttempts
      .map((bidAttempt) => `<li>${renderStaffBidAttemptSummary(bidAttempt)}</li>`)
      .join(''),
    '</ul>',
  ].join('');
}

function renderStaffBidAttemptSummary(bidAttempt: StaffWebBidAttempt): string {
  return [
    '<article data-staff-bid-attempt>',
    `<h3>${escapeHtml(bidAttempt.rejectionReason || bidAttempt.status)}</h3>`,
    '<dl>',
    `<dt>Status</dt><dd>${escapeHtml(bidAttempt.status)}</dd>`,
    bidAttempt.rejectionReason
      ? `<dt>Rejection reason</dt><dd data-bid-attempt-reason="${escapeHtml(
          bidAttempt.rejectionReason,
        )}">${escapeHtml(bidAttempt.rejectionReason)}</dd>`
      : '',
    `<dt>Attempted amount</dt><dd>${escapeHtml(
      [bidAttempt.attemptedAmount, bidAttempt.currency].filter(Boolean).join(' ') || 'Not recorded',
    )}</dd>`,
    `<dt>Auction</dt><dd>${escapeHtml(bidAttempt.auctionId)}</dd>`,
    `<dt>Lot</dt><dd>${escapeHtml(bidAttempt.lotId)}</dd>`,
    bidAttempt.bidderProfileId
      ? `<dt>Bidder profile</dt><dd>${escapeHtml(bidAttempt.bidderProfileId)}</dd>`
      : '',
    bidAttempt.auctionRegistrationId
      ? `<dt>Auction registration</dt><dd>${escapeHtml(bidAttempt.auctionRegistrationId)}</dd>`
      : '',
    bidAttempt.idempotencyKey
      ? `<dt>Idempotency key</dt><dd>${escapeHtml(bidAttempt.idempotencyKey)}</dd>`
      : '',
    `<dt>Submitted</dt><dd>${escapeHtml(bidAttempt.submittedAt)}</dd>`,
    '</dl>',
    '</article>',
  ].join('');
}

function renderStaffBidAttemptFilters(filters: StaffBidAttemptFilters): string {
  const activeFilters = [
    filters.auctionId ? `Auction ${filters.auctionId}` : '',
    filters.lotId ? `Lot ${filters.lotId}` : '',
    filters.bidderProfileId ? `Bidder ${filters.bidderProfileId}` : '',
    filters.rejectionReason ? `Reason ${filters.rejectionReason}` : '',
  ].filter(Boolean);

  return activeFilters.length > 0
    ? `<p data-staff-bid-attempt-filters>${escapeHtml(activeFilters.join(', '))}</p>`
    : '<p data-staff-bid-attempt-filters>No filters applied.</p>';
}

function renderStaffAuditFilters(filters: StaffAuditFilters): string {
  return [
    '<form data-staff-audit-filters>',
    `<input name="auction_id" placeholder="auction_id" value="${escapeHtml(filters.auctionId || '')}" />`,
    `<input name="lot_id" placeholder="lot_id" value="${escapeHtml(filters.lotId || '')}" />`,
    `<input name="bidder_profile_id" placeholder="bidder_profile_id" value="${escapeHtml(
      filters.bidderProfileId || '',
    )}" />`,
    '<select name="action">',
    `<option value=""${filters.action ? '' : ' selected'}>All actions</option>`,
    requiredAuditActions()
      .map(
        (action) =>
          `<option value="${escapeHtml(action)}"${filters.action === action ? ' selected' : ''}>${escapeHtml(
            action,
          )}</option>`,
      )
      .join(''),
    '</select>',
    `<input name="date_from" type="date" value="${escapeHtml(filters.dateFrom || '')}" />`,
    `<input name="date_to" type="date" value="${escapeHtml(filters.dateTo || '')}" />`,
    `<input name="limit" type="number" min="1" max="200" value="${escapeHtml(
      String(filters.limit || 50),
    )}" />`,
    `<input name="offset" type="hidden" value="${escapeHtml(String(filters.offset || 0))}" />`,
    '<button type="submit">Apply</button>',
    '</form>',
  ].join('');
}

function renderStaffAuditActionBadges(): string {
  return [
    '<div data-staff-audit-actions>',
    requiredAuditActions()
      .map(
        (action) =>
          `<span data-staff-audit-action="${escapeHtml(action)}">${escapeHtml(action)}</span>`,
      )
      .join(''),
    '</div>',
  ].join('');
}

function renderStaffAuditTable(auditEvents: StaffAuditEvent[]): string {
  return [
    '<table data-staff-audit-table>',
    '<thead><tr><th>Created</th><th>Action</th><th>Actor</th><th>Tenant</th><th>Auction</th><th>Lot</th><th>Bidder</th><th>Registration</th><th>Reason</th><th>Before</th><th>After</th><th>Metadata</th><th>Request</th></tr></thead>',
    '<tbody>',
    auditEvents.map(renderStaffAuditRow).join(''),
    '</tbody>',
    '</table>',
  ].join('');
}

function renderStaffAuditRow(event: StaffAuditEvent): string {
  return [
    `<tr data-staff-audit-row data-action="${escapeHtml(event.action)}">`,
    `<td>${escapeHtml(event.createdAt)}</td>`,
    `<td>${escapeHtml(event.action)}</td>`,
    `<td>${escapeHtml([event.actorType, event.actorUserId || event.actorLabel].filter(Boolean).join(' '))}</td>`,
    `<td>${escapeHtml(event.tenantId)}</td>`,
    `<td>${escapeHtml(event.auctionId || '')}</td>`,
    `<td>${escapeHtml(event.lotId || '')}</td>`,
    `<td>${escapeHtml(event.bidderProfileId || '')}</td>`,
    `<td>${escapeHtml(event.auctionRegistrationId || '')}</td>`,
    `<td>${escapeHtml(event.reason || '')}</td>`,
    `<td>${renderStaffAuditJson(event.beforeState)}</td>`,
    `<td>${renderStaffAuditJson(event.afterState)}</td>`,
    `<td>${renderStaffAuditJson(event.metadata)}</td>`,
    `<td>${escapeHtml(event.requestId || '')}</td>`,
    '</tr>',
  ].join('');
}

function renderStaffAuditJson(value: JsonValue | null): string {
  return `<pre data-staff-audit-json>${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
}

function renderStaffAuditPagination(pagination: StaffAuditPagination | undefined): string {
  if (!pagination) {
    return '';
  }

  return [
    '<nav data-staff-audit-pagination>',
    `<span>Offset ${escapeHtml(String(pagination.offset))}</span>`,
    `<span>Limit ${escapeHtml(String(pagination.limit))}</span>`,
    pagination.nextOffset === null
      ? '<span>No more audit events</span>'
      : `<a href="#staff-audit?offset=${escapeHtml(String(pagination.nextOffset))}">Next</a>`,
    '</nav>',
  ].join('');
}

function renderStaffExportButtons(state: StaffExportControlsState): string {
  const auctionId = state.selectedAuction?.auctionId;
  const hiddenAuctionInput = auctionId
    ? `<input type="hidden" name="auctionId" value="${escapeHtml(auctionId)}" />`
    : '';

  return [
    '<div data-staff-export-buttons>',
    renderStaffExportButton('auction-results', 'Auction results', hiddenAuctionInput),
    renderStaffExportButton('bidder-registrations', 'Bidder registrations', hiddenAuctionInput),
    renderStaffExportButton('lot-results', 'Lot results', hiddenAuctionInput),
    '</div>',
  ].join('');
}

function renderStaffExportButton(
  exportType: StaffExportType,
  label: string,
  hiddenAuctionInput: string,
): string {
  return [
    `<form data-staff-export-form="${escapeHtml(exportType)}">`,
    `<input type="hidden" name="exportType" value="${escapeHtml(exportType)}" />`,
    hiddenAuctionInput,
    `<button type="submit">${escapeHtml(label)}</button>`,
    '</form>',
  ].join('');
}

function staffExportStatusMessage(state: StaffExportControlsState): string {
  if (state.status === 'idle') {
    return '';
  }

  if (state.status === 'preparing') {
    return 'Preparing export.';
  }

  if (state.status === 'downloading') {
    return `Downloading ${escapeHtml(state.filename || 'export.csv')}.`;
  }

  if (state.status === 'forbidden') {
    return 'You do not have permission to export.';
  }

  if (state.status === 'failed') {
    return staffExportSafeErrorMessage(state.error);
  }

  return '';
}

function staffExportSafeErrorMessage(error: string | undefined): string {
  if (error === 'staff_export_forbidden' || error === 'missing_staff_token') {
    return 'You do not have permission to export.';
  }

  if (error === 'invalid_staff_export_filter') {
    return 'The selected export filter is invalid.';
  }

  return 'Export failed. Try again later.';
}

function requiredAuditActions(): string[] {
  return [
    'bidder.approved',
    'bidder.rejected',
    'bidder.blocked',
    'bidder.unblocked',
    'limit.changed',
    'proof.uploaded',
    'proof.reviewed',
    'deposit.verified',
    'bid.accepted',
    'bid.rejected',
    'lot.sold',
    'lot.passed',
    'lot.withdrawn',
    'email.queued',
    'email.sent',
    'email.failed',
    'export.generated',
    'support.accessed',
  ];
}

function renderStaffReadinessControls(registration: StaffWebReadinessRegistration): string {
  return [
    '<div data-staff-readiness-actions>',
    `<form data-staff-registration-approve><input type="hidden" name="auctionRegistrationId" value="${escapeHtml(
      registration.auctionRegistrationId,
    )}" /><button class="button" type="submit">Approve</button></form>`,
    '<form data-staff-registration-reject>',
    `<input type="hidden" name="auctionRegistrationId" value="${escapeHtml(
      registration.auctionRegistrationId,
    )}" />`,
    '<label for="registration-reject-reason">Reason</label>',
    '<textarea id="registration-reject-reason" name="reason"></textarea>',
    '<button class="button" type="submit">Reject</button>',
    '</form>',
    '<form data-staff-registration-block>',
    `<input type="hidden" name="auctionRegistrationId" value="${escapeHtml(
      registration.auctionRegistrationId,
    )}" />`,
    '<label for="registration-block-reason">Reason</label>',
    '<textarea id="registration-block-reason" name="reason"></textarea>',
    '<button class="button" type="submit">Block</button>',
    '</form>',
    `<form data-staff-registration-unblock><input type="hidden" name="auctionRegistrationId" value="${escapeHtml(
      registration.auctionRegistrationId,
    )}" /><button class="button" type="submit">Unblock</button></form>`,
    '<form data-staff-registration-limit-positive>',
    `<input type="hidden" name="auctionRegistrationId" value="${escapeHtml(
      registration.auctionRegistrationId,
    )}" />`,
    '<label for="winning-lot-limit">Winning-lot limit</label>',
    '<input id="winning-lot-limit" name="maxWinningLotLimit" type="number" min="1" step="1" />',
    '<button class="button" type="submit">Set positive limit</button>',
    '</form>',
    `<form data-staff-registration-limit-zero><input type="hidden" name="auctionRegistrationId" value="${escapeHtml(
      registration.auctionRegistrationId,
    )}" /><button class="button" type="submit">Set zero limit</button></form>`,
    `<form data-staff-registration-limit-unlimited><input type="hidden" name="auctionRegistrationId" value="${escapeHtml(
      registration.auctionRegistrationId,
    )}" /><button class="button" type="submit">Set unlimited limit</button></form>`,
    '</div>',
  ].join('');
}

function staffProofQueueMessage(status: StaffProofReviewQueueStatus): string {
  if (status === 'pending-review') {
    return 'Proof uploads are waiting for review.';
  }

  if (status === 'rejected-resubmission') {
    return 'Rejected proof and resubmission requests are visible for follow-up.';
  }

  if (status === 'verified') {
    return 'Verified proof uploads are visible for audit context.';
  }

  return 'No proof uploads need review.';
}

function staffReadinessMessage(status: StaffReadinessStatus): string {
  switch (status) {
    case 'ready':
      return 'Registrations are ready for this auction.';
    case 'awaiting-review':
      return 'Registrations are waiting for review.';
    case 'blocked':
      return 'Blocked registrations need staff attention.';
    case 'rejected':
      return 'Rejected registrations are visible for review history.';
    case 'limit-zero':
      return 'Some registrations have a zero winning-lot limit.';
    case 'limit-reached':
      return 'Some registrations have reached their winning-lot limit.';
    case 'unlimited':
      return 'Some registrations have explicit unlimited limits.';
    case 'empty':
      return 'No registrations are available for this auction.';
    default:
      return 'Readiness needs attention.';
  }
}

function staffReadinessLimitText(registration: StaffWebReadinessRegistration): string {
  if (registration.limit.isUnlimited) {
    return 'Unlimited';
  }

  if (registration.limit.maxWinningLotLimit === null) {
    return 'Not approved';
  }

  return String(registration.limit.maxWinningLotLimit);
}

export function staffReadinessLimitIndicatorStatus(
  registration: StaffWebReadinessRegistration,
): StaffReadinessLimitIndicatorStatus {
  const blockers = new Set(registration.blockers);

  if (registration.limit.isUnlimited) {
    return 'unlimited';
  }

  if (blockers.has('limit_zero') || registration.limit.maxWinningLotLimit === 0) {
    return 'limit-zero';
  }

  if (blockers.has('limit_reached') || registration.readinessStatus === 'limit_reached') {
    return 'limit-reached';
  }

  if (registration.limit.isLimitReached) {
    return 'at-limit';
  }

  return 'below-limit';
}

function staffReadinessLimitIndicatorText(registration: StaffWebReadinessRegistration): string {
  const status = staffReadinessLimitIndicatorStatus(registration);
  const total = registration.counts.totalWinningLotCount;
  const limit = staffReadinessLimitText(registration);

  switch (status) {
    case 'unlimited':
      return `${total} winning lots, unlimited`;
    case 'limit-zero':
      return `${total} winning lots, zero limit`;
    case 'limit-reached':
      return `${total} of ${limit} winning lots, limit reached`;
    case 'at-limit':
      return `${total} of ${limit} winning lots, at limit`;
    case 'below-limit':
      if (registration.limit.maxWinningLotLimit === null) {
        return `${total} winning lots, limit not approved`;
      }

      return `${total} of ${limit} winning lots, below limit`;
  }
}

function parseStaffMeResponse(body: unknown): { requestId?: string; user: StaffWebUser } {
  if (!isRecord(body) || !isRecord(body.user)) {
    throw new Error('Invalid staff profile response.');
  }

  const user = body.user;

  if (
    typeof user.id !== 'string' ||
    typeof user.email !== 'string' ||
    user.status !== 'active' ||
    !nullableString(user.firstName) ||
    !nullableString(user.lastName)
  ) {
    throw new Error('Invalid staff user response.');
  }

  return {
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
    user: {
      email: user.email,
      firstName: user.firstName,
      id: user.id,
      lastName: user.lastName,
      status: user.status,
    },
  };
}

function parseStaffTenantsResponse(body: unknown): {
  requestId?: string;
  tenants: StaffWebTenant[];
} {
  if (!isRecord(body) || !Array.isArray(body.tenants)) {
    throw new Error('Invalid staff tenants response.');
  }

  return {
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
    tenants: body.tenants.map(parseStaffTenant),
  };
}

function parseStaffAuctionsResponse(body: unknown): {
  auctions: StaffWebAuction[];
  requestId?: string;
} {
  if (!isRecord(body) || !Array.isArray(body.auctions)) {
    throw new Error('Invalid staff auctions response.');
  }

  return {
    auctions: body.auctions.map(parseStaffAuction),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffAuctionSummaryResponse(body: unknown): {
  requestId?: string;
  summary: StaffAuctionSummary;
} {
  if (isRecord(body) && isRecord(body.summary)) {
    const parsed = parseStaffAuctionSummaryResponse(body.summary);

    return {
      requestId: typeof body.requestId === 'string' ? body.requestId : parsed.requestId,
      summary: parsed.summary,
    };
  }

  if (
    !isRecord(body) ||
    !isRecord(body.auction) ||
    !Array.isArray(body.liveLots) ||
    !isRecord(body.lotCounts) ||
    !Array.isArray(body.outcomeLots) ||
    !isRecord(body.signals) ||
    typeof body.serverTime !== 'string' ||
    !Array.isArray(body.overdueOpenLots)
  ) {
    throw new Error('Invalid staff auction summary response.');
  }

  return {
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
    summary: {
      auction: parseStaffAuctionSummaryAuction(body.auction),
      liveLots: body.liveLots.map(parseStaffAuctionSummaryLot),
      lotCounts: parseStringNumberRecord(body.lotCounts),
      outcomeLots: body.outcomeLots.map(parseStaffAuctionSummaryOutcomeLot),
      serverTime: body.serverTime,
      signals: parseStaffAuctionSummarySignals(body.signals),
      overdueOpenLots: body.overdueOpenLots.map(parseStaffAuctionSummaryOverdueOpenLot),
    },
  };
}

function parseStaffAuctionSummaryAuction(value: unknown): StaffAuctionSummary['auction'] {
  if (
    !isRecord(value) ||
    typeof value.auctionId !== 'string' ||
    typeof value.biddingClosesAt !== 'string' ||
    typeof value.biddingOpensAt !== 'string' ||
    typeof value.currency !== 'string' ||
    !nullableString(value.effectiveCloseAt) ||
    typeof value.status !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.timezone !== 'string' ||
    typeof value.title !== 'string' ||
    !isRecord(value.trailingClose) ||
    typeof value.trailingClose.enabled !== 'boolean' ||
    typeof value.trailingClose.extensionCount !== 'number' ||
    (value.trailingClose.reason !== 'accepted_bid_in_trailing_window' &&
      value.trailingClose.reason !== 'not_extended')
  ) {
    throw new Error('Invalid staff auction summary response.');
  }

  return {
    auctionId: value.auctionId,
    biddingClosesAt: value.biddingClosesAt,
    biddingOpensAt: value.biddingOpensAt,
    currency: value.currency,
    effectiveCloseAt: value.effectiveCloseAt,
    status: value.status,
    tenantId: value.tenantId,
    timezone: value.timezone,
    title: value.title,
    trailingClose: {
      enabled: value.trailingClose.enabled,
      extensionCount: value.trailingClose.extensionCount,
      reason: value.trailingClose.reason,
    },
  };
}

function parseStaffAuctionSummaryLot(value: unknown): StaffAuctionSummary['liveLots'][number] {
  if (
    !isRecord(value) ||
    typeof value.bidCount !== 'number' ||
    typeof value.canAcceptBids !== 'boolean' ||
    !nullableString(value.currentBidAmount) ||
    typeof value.currentBidIncrement !== 'string' ||
    !isRecord(value.currentLeader) ||
    typeof value.currentLeader.isPresent !== 'boolean' ||
    typeof value.displayStatus !== 'string' ||
    typeof value.effectiveCloseAt !== 'string' ||
    typeof value.lotId !== 'string' ||
    typeof value.lotNumber !== 'string' ||
    typeof value.nextRequiredBid !== 'string' ||
    typeof value.softCloseExtensionCount !== 'number' ||
    typeof value.softCloseMaxExtensionsReached !== 'boolean' ||
    typeof value.storedStatus !== 'string' ||
    typeof value.title !== 'string'
  ) {
    throw new Error('Invalid staff auction summary response.');
  }

  return {
    bidCount: value.bidCount,
    canAcceptBids: value.canAcceptBids,
    currentBidAmount: value.currentBidAmount,
    currentBidIncrement: value.currentBidIncrement,
    currentLeader: {
      isPresent: value.currentLeader.isPresent,
    },
    displayStatus: value.displayStatus,
    effectiveCloseAt: value.effectiveCloseAt,
    lotId: value.lotId,
    lotNumber: value.lotNumber,
    nextRequiredBid: value.nextRequiredBid,
    softCloseExtensionCount: value.softCloseExtensionCount,
    softCloseMaxExtensionsReached: value.softCloseMaxExtensionsReached,
    storedStatus: value.storedStatus,
    title: value.title,
  };
}

function parseStaffAuctionSummarySignals(value: unknown): StaffAuctionSummary['signals'] {
  if (
    !isRecord(value) ||
    typeof value.finalizingLotCount !== 'number' ||
    typeof value.liveLotCount !== 'number' ||
    typeof value.overdueOpenLotCount !== 'number'
  ) {
    throw new Error('Invalid staff auction summary response.');
  }

  return {
    finalizingLotCount: value.finalizingLotCount,
    liveLotCount: value.liveLotCount,
    overdueOpenLotCount: value.overdueOpenLotCount,
  };
}

function parseStaffAuctionSummaryOutcomeLot(
  value: unknown,
): StaffAuctionSummary['outcomeLots'][number] {
  if (
    !isRecord(value) ||
    typeof value.displayStatus !== 'string' ||
    typeof value.effectiveCloseAt !== 'string' ||
    !isRecord(value.finalOutcome) ||
    !nullableString(value.finalOutcome.finalSaleAmount) ||
    !nullableString(value.finalOutcome.finalizedAt) ||
    !nullableString(value.finalOutcome.winnerAuctionRegistrationId) ||
    !nullableString(value.finalOutcome.winnerBidderProfileId) ||
    typeof value.lotId !== 'string' ||
    typeof value.lotNumber !== 'string' ||
    typeof value.storedStatus !== 'string' ||
    typeof value.title !== 'string'
  ) {
    throw new Error('Invalid staff auction summary response.');
  }

  return {
    displayStatus: value.displayStatus,
    effectiveCloseAt: value.effectiveCloseAt,
    finalOutcome: {
      finalSaleAmount: value.finalOutcome.finalSaleAmount,
      finalizedAt: value.finalOutcome.finalizedAt,
      winnerAuctionRegistrationId: value.finalOutcome.winnerAuctionRegistrationId,
      winnerBidderProfileId: value.finalOutcome.winnerBidderProfileId,
    },
    lotId: value.lotId,
    lotNumber: value.lotNumber,
    storedStatus: value.storedStatus,
    title: value.title,
  };
}

function parseStaffAuctionSummaryOverdueOpenLot(
  value: unknown,
): StaffAuctionSummary['overdueOpenLots'][number] {
  if (
    !isRecord(value) ||
    typeof value.auctionId !== 'string' ||
    typeof value.effectiveCloseAt !== 'string' ||
    typeof value.lotId !== 'string' ||
    typeof value.message !== 'string' ||
    typeof value.secondsSinceDue !== 'number' ||
    typeof value.tenantId !== 'string'
  ) {
    throw new Error('Invalid staff auction summary response.');
  }

  return {
    auctionId: value.auctionId,
    effectiveCloseAt: value.effectiveCloseAt,
    lotId: value.lotId,
    message: value.message,
    secondsSinceDue: value.secondsSinceDue,
    tenantId: value.tenantId,
  };
}

function parseStaffDashboardSummaryResponse(body: unknown): {
  dashboardSummary: StaffDashboardSummary;
  requestId?: string;
} {
  if (isRecord(body) && isRecord(body.dashboardSummary)) {
    const parsed = parseStaffDashboardSummaryResponse(body.dashboardSummary);

    return {
      dashboardSummary: parsed.dashboardSummary,
      requestId: typeof body.requestId === 'string' ? body.requestId : parsed.requestId,
    };
  }

  if (
    !isRecord(body) ||
    !isRecord(body.auctionStatus) ||
    !isRecord(body.lotCounts) ||
    !isRecord(body.bidderReadinessCounts) ||
    !Array.isArray(body.awaitingReviewQueue) ||
    !Array.isArray(body.blockedBidders) ||
    !Array.isArray(body.limitReachedBidders) ||
    !Array.isArray(body.recentAcceptedBids) ||
    !Array.isArray(body.retainedRejectedBidAttempts) ||
    !isRecord(body.failedEmailCount) ||
    !isRecord(body.failedEmailSummary) ||
    !Array.isArray(body.overdueOpenLots) ||
    !isRecord(body.closeWorkerHealth) ||
    typeof body.serverTime !== 'string'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    dashboardSummary: {
      auctionStatus: parseStaffAuctionSummaryAuction(body.auctionStatus),
      awaitingReviewQueue: body.awaitingReviewQueue.map(parseStaffDashboardRegistration),
      bidderReadinessCounts: parseStaffDashboardReadinessCounts(body.bidderReadinessCounts),
      blockedBidders: body.blockedBidders.map(parseStaffDashboardRegistration),
      closeWorkerHealth: parseStaffDashboardCloseWorkerHealth(body.closeWorkerHealth),
      failedEmailCount: parseStaffDashboardFailedEmailCount(body.failedEmailCount),
      failedEmailSummary: parseStaffDashboardFailedEmailSummary(body.failedEmailSummary),
      limitReachedBidders: body.limitReachedBidders.map(parseStaffDashboardRegistration),
      lotCounts: parseStringNumberRecord(body.lotCounts),
      recentAcceptedBids: body.recentAcceptedBids.map(parseStaffDashboardAcceptedBid),
      retainedRejectedBidAttempts: body.retainedRejectedBidAttempts.map(
        parseStaffDashboardRejectedAttempt,
      ),
      serverTime: body.serverTime,
      overdueOpenLots: body.overdueOpenLots.map(parseStaffDashboardOverdueOpenLot),
    },
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffDashboardReadinessCounts(
  value: unknown,
): StaffDashboardSummary['bidderReadinessCounts'] {
  if (
    !isRecord(value) ||
    typeof value.awaitingReview !== 'number' ||
    typeof value.blocked !== 'number' ||
    typeof value.limitReached !== 'number' ||
    typeof value.ready !== 'number'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    awaitingReview: value.awaitingReview,
    blocked: value.blocked,
    limitReached: value.limitReached,
    ready: value.ready,
  };
}

function parseStaffDashboardRegistration(value: unknown): StaffDashboardRegistrationSummary {
  if (
    !isRecord(value) ||
    typeof value.auctionRegistrationId !== 'string' ||
    !isRecord(value.bidder) ||
    !Array.isArray(value.blockers) ||
    !isRecord(value.counts) ||
    !isRecord(value.limit) ||
    !isRecord(value.manualBlock) ||
    typeof value.readinessStatus !== 'string' ||
    typeof value.registrationStatus !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  const counts = value.counts;
  const limit = value.limit;
  const manualBlock = value.manualBlock;

  if (
    value.blockers.some((blocker) => typeof blocker !== 'string') ||
    typeof counts.currentLeadingLotCount !== 'number' ||
    typeof counts.soldLotCount !== 'number' ||
    typeof counts.totalWinningLotCount !== 'number' ||
    typeof limit.isUnlimited !== 'boolean' ||
    !(typeof limit.maxWinningLotLimit === 'number' || limit.maxWinningLotLimit === null) ||
    typeof manualBlock.blocked !== 'boolean' ||
    !nullableString(manualBlock.reason)
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    auctionRegistrationId: value.auctionRegistrationId,
    bidder: parseStaffDashboardBidder(value.bidder),
    blockers: value.blockers,
    counts: {
      currentLeadingLotCount: counts.currentLeadingLotCount,
      soldLotCount: counts.soldLotCount,
      totalWinningLotCount: counts.totalWinningLotCount,
    },
    limit: {
      isUnlimited: limit.isUnlimited,
      maxWinningLotLimit: limit.maxWinningLotLimit,
    },
    manualBlock: {
      blocked: manualBlock.blocked,
      reason: manualBlock.reason,
    },
    readinessStatus: value.readinessStatus,
    registrationStatus: value.registrationStatus,
    updatedAt: value.updatedAt,
  };
}

function parseStaffDashboardBidder(value: unknown): StaffDashboardBidderSummary {
  if (
    !isRecord(value) ||
    typeof value.bidderProfileId !== 'string' ||
    typeof value.email !== 'string' ||
    typeof value.label !== 'string'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    bidderProfileId: value.bidderProfileId,
    email: value.email,
    label: value.label,
  };
}

function parseStaffDashboardBidActivityBidder(
  value: unknown,
): StaffDashboardBidActivityBidderSummary {
  if (!isRecord(value) || typeof value.label !== 'string') {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    label: value.label,
  };
}

function parseStaffDashboardLot(value: unknown): StaffDashboardLotSummary {
  if (
    !isRecord(value) ||
    typeof value.lotId !== 'string' ||
    typeof value.lotNumber !== 'string' ||
    typeof value.title !== 'string'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    lotId: value.lotId,
    lotNumber: value.lotNumber,
    title: value.title,
  };
}

function parseStaffDashboardAcceptedBid(
  value: unknown,
): StaffDashboardSummary['recentAcceptedBids'][number] {
  if (
    !isRecord(value) ||
    typeof value.acceptedAt !== 'string' ||
    typeof value.amount !== 'string' ||
    !isRecord(value.bidder) ||
    !isRecord(value.lot)
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    acceptedAt: value.acceptedAt,
    amount: value.amount,
    bidder: parseStaffDashboardBidActivityBidder(value.bidder),
    lot: parseStaffDashboardLot(value.lot),
  };
}

function parseStaffDashboardRejectedAttempt(
  value: unknown,
): StaffDashboardSummary['retainedRejectedBidAttempts'][number] {
  if (
    !isRecord(value) ||
    typeof value.attemptedAt !== 'string' ||
    !(isRecord(value.bidder) || value.bidder === null) ||
    !isRecord(value.lot) ||
    typeof value.rejectionCode !== 'string' ||
    typeof value.rejectionMessage !== 'string'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    attemptedAt: value.attemptedAt,
    bidder: value.bidder === null ? null : parseStaffDashboardBidActivityBidder(value.bidder),
    lot: parseStaffDashboardLot(value.lot),
    rejectionCode: value.rejectionCode,
    rejectionMessage: value.rejectionMessage,
  };
}

function parseStaffDashboardFailedEmailCount(
  value: unknown,
): StaffDashboardSummary['failedEmailCount'] {
  if (
    !isRecord(value) ||
    typeof value.count !== 'number' ||
    typeof value.failed !== 'number' ||
    typeof value.retrying !== 'number' ||
    typeof value.source !== 'string' ||
    !(value.status === 'available' || value.status === 'no_signal')
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    count: value.count,
    failed: value.failed,
    retrying: value.retrying,
    source: value.source,
    status: value.status,
  };
}

function parseStaffDashboardFailedEmailSummary(
  value: unknown,
): StaffDashboardSummary['failedEmailSummary'] {
  if (
    !isRecord(value) ||
    typeof value.backlogCount !== 'number' ||
    typeof value.failedCount !== 'number' ||
    !Array.isArray(value.recentFailedRows) ||
    typeof value.retryingCount !== 'number' ||
    typeof value.source !== 'string' ||
    !(value.status === 'available' || value.status === 'no_signal')
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    backlogCount: value.backlogCount,
    failedCount: value.failedCount,
    recentFailedRows: value.recentFailedRows.map(parseStaffDashboardFailedEmailRow),
    retryingCount: value.retryingCount,
    source: value.source,
    status: value.status,
  };
}

function parseStaffDashboardFailedEmailRow(value: unknown): StaffDashboardFailedEmailRow {
  if (
    !isRecord(value) ||
    !nullableString(value.auctionId) ||
    !nullableString(value.auctionRegistrationId) ||
    typeof value.emailOutboxId !== 'string' ||
    !nullableString(value.failedAt) ||
    !nullableString(value.lastError) ||
    !nullableString(value.lotId) ||
    typeof value.notificationType !== 'string' ||
    typeof value.retryCount !== 'number' ||
    typeof value.templateKey !== 'string'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    emailOutboxId: value.emailOutboxId,
    failedAt: value.failedAt,
    lastError: value.lastError,
    lotId: value.lotId,
    notificationType: value.notificationType,
    retryCount: value.retryCount,
    templateKey: value.templateKey,
  };
}

function parseStaffDashboardCloseWorkerHealth(
  value: unknown,
): StaffDashboardSummary['closeWorkerHealth'] {
  if (
    !isRecord(value) ||
    typeof value.checkedAt !== 'string' ||
    typeof value.source !== 'string' ||
    !(value.status === 'healthy' || value.status === 'degraded' || value.status === 'no_signal')
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    checkedAt: value.checkedAt,
    source: value.source,
    status: value.status,
  };
}

function parseStaffDashboardOverdueOpenLot(
  value: unknown,
): StaffDashboardSummary['overdueOpenLots'][number] {
  if (
    !isRecord(value) ||
    typeof value.effectiveCloseAt !== 'string' ||
    !isRecord(value.lot) ||
    typeof value.secondsSinceDue !== 'number'
  ) {
    throw new Error('Invalid staff dashboard summary response.');
  }

  return {
    effectiveCloseAt: value.effectiveCloseAt,
    lot: parseStaffDashboardLot(value.lot),
    secondsSinceDue: value.secondsSinceDue,
  };
}

function parseStaffAuctionCreateResponse(body: unknown): {
  auction: StaffWebAuction;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.auction)) {
    throw new Error('Invalid staff auction response.');
  }

  return {
    auction: parseStaffAuction(body.auction),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffAuction(value: unknown): StaffWebAuction {
  if (!isRecord(value)) {
    throw new Error('Invalid staff auction response.');
  }

  if (
    typeof value.auctionId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.title !== 'string' ||
    !nullableString(value.description) ||
    typeof value.timezone !== 'string' ||
    typeof value.currency !== 'string' ||
    typeof value.biddingOpensAt !== 'string' ||
    typeof value.biddingClosesAt !== 'string' ||
    value.status !== 'draft' ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new Error('Invalid staff auction response.');
  }

  return {
    auctionId: value.auctionId,
    biddingClosesAt: value.biddingClosesAt,
    biddingOpensAt: value.biddingOpensAt,
    createdAt: value.createdAt,
    currency: value.currency,
    description: value.description,
    status: value.status,
    tenantId: value.tenantId,
    timezone: value.timezone,
    title: value.title,
    updatedAt: value.updatedAt,
  };
}

function parseStaffLotsResponse(body: unknown): {
  lots: StaffWebLot[];
  requestId?: string;
} {
  if (!isRecord(body) || !Array.isArray(body.lots)) {
    throw new Error('Invalid staff lots response.');
  }

  return {
    lots: body.lots.map(parseStaffLot),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffBulkLotImportResponse(body: unknown): {
  errors: StaffBulkLotImportError[];
  requestId?: string;
  rowCount: number;
} {
  if (!isRecord(body) || !isRecord(body.import) || !Array.isArray(body.import.errors)) {
    throw new StaffWebApiError('invalid_bulk_lot_import_response', safeRequestId(body));
  }

  const rowCount = body.import.rowCount;

  if (typeof rowCount !== 'number' || !Number.isInteger(rowCount) || rowCount < 0) {
    throw new StaffWebApiError('invalid_bulk_lot_import_response', safeRequestId(body));
  }

  return {
    errors: body.import.errors.map((value) => {
      if (!isRecord(value) || typeof value.code !== 'string' || typeof value.line !== 'number') {
        throw new StaffWebApiError('invalid_bulk_lot_import_response', safeRequestId(body));
      }
      return {
        code: value.code,
        ...(Array.isArray(value.fields) && value.fields.every((field) => typeof field === 'string')
          ? { fields: value.fields }
          : {}),
        line: value.line,
      };
    }),
    requestId: safeRequestId(body),
    rowCount,
  };
}

function parseStaffLotCreateResponse(body: unknown): {
  lot: StaffWebLot;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.lot)) {
    throw new Error('Invalid staff lot response.');
  }

  return {
    lot: parseStaffLot(body.lot),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffLot(value: unknown): StaffWebLot {
  if (!isRecord(value)) {
    throw new Error('Invalid staff lot response.');
  }

  if (
    typeof value.lotId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.lotNumber !== 'string' ||
    typeof value.title !== 'string' ||
    !nullableString(value.description) ||
    !nullableString(value.category) ||
    typeof value.openingBidAmount !== 'string' ||
    typeof value.minimumBidIncrement !== 'string' ||
    typeof value.scheduledCloseAt !== 'string' ||
    typeof value.effectiveCloseAt !== 'string' ||
    value.status !== 'draft' ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new Error('Invalid staff lot response.');
  }

  return {
    auctionId: value.auctionId,
    category: value.category,
    createdAt: value.createdAt,
    description: value.description,
    effectiveCloseAt: value.effectiveCloseAt,
    lotId: value.lotId,
    lotNumber: value.lotNumber,
    minimumBidIncrement: value.minimumBidIncrement,
    openingBidAmount: value.openingBidAmount,
    scheduledCloseAt: value.scheduledCloseAt,
    status: value.status,
    tenantId: value.tenantId,
    title: value.title,
    updatedAt: value.updatedAt,
  };
}

function parseStaffProofUploadsResponse(body: unknown): {
  proofUploads: StaffWebProofUpload[];
  requestId?: string;
} {
  if (!isRecord(body) || !Array.isArray(body.proofUploads)) {
    throw new Error('Invalid staff proof review response.');
  }

  return {
    proofUploads: body.proofUploads.map(parseStaffProofUpload),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffProofUploadResponse(body: unknown): {
  proofUpload: StaffWebProofUpload;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.proofUpload)) {
    throw new Error('Invalid staff proof detail response.');
  }

  return {
    proofUpload: parseStaffProofUpload(body.proofUpload),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffProofViewResponse(body: unknown): {
  proofView: StaffWebProofView;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.proofView)) {
    throw new Error('Invalid staff proof view response.');
  }

  const proofView = body.proofView;

  if (
    proofView.method !== 'GET' ||
    typeof proofView.viewUrl !== 'string' ||
    typeof proofView.expiresInSeconds !== 'number' ||
    !isRecord(proofView.proofUpload)
  ) {
    throw new Error('Invalid staff proof view response.');
  }

  return {
    proofView: {
      expiresInSeconds: proofView.expiresInSeconds,
      method: proofView.method,
      proofUpload: parseStaffProofUpload(proofView.proofUpload),
      viewUrl: proofView.viewUrl,
    },
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffDepositReviewActionResponse(body: unknown): {
  requestId?: string;
  review: {
    depositReview: StaffWebDepositReview;
    proofUpload: StaffWebProofUpload;
  };
} {
  if (!isRecord(body) || !isRecord(body.review)) {
    throw new Error('Invalid staff deposit review response.');
  }

  const review = body.review;

  if (!isRecord(review.depositReview) || !isRecord(review.proofUpload)) {
    throw new Error('Invalid staff deposit review response.');
  }

  return {
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
    review: {
      depositReview: parseStaffDepositReview(review.depositReview),
      proofUpload: parseStaffProofUpload(review.proofUpload),
    },
  };
}

function parseStaffReadinessListResponse(body: unknown): {
  registrations: StaffWebReadinessRegistration[];
  requestId?: string;
} {
  if (!isRecord(body) || !Array.isArray(body.registrations)) {
    throw new Error('Invalid staff readiness response.');
  }

  return {
    registrations: body.registrations.map(parseStaffReadinessRegistration),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffReadinessDetailResponse(body: unknown): {
  registration: StaffWebReadinessRegistration;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.registration)) {
    throw new Error('Invalid staff readiness response.');
  }

  return {
    registration: parseStaffReadinessRegistration(body.registration),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffBidAttemptListResponse(body: unknown): {
  bidAttempts: StaffWebBidAttempt[];
  requestId?: string;
} {
  if (!isRecord(body) || !Array.isArray(body.bidAttempts)) {
    throw new Error('Invalid staff bid-attempt response.');
  }

  return {
    bidAttempts: body.bidAttempts.map(parseStaffBidAttempt),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffAuditEventListResponse(body: unknown): {
  auditEvents: StaffAuditEvent[];
  pagination: StaffAuditPagination;
  requestId?: string;
} {
  if (!isRecord(body) || !Array.isArray(body.auditEvents) || !isRecord(body.pagination)) {
    throw new Error('Invalid staff audit response.');
  }

  return {
    auditEvents: body.auditEvents.map(parseStaffAuditEvent),
    pagination: parseStaffAuditPagination(body.pagination),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffBidAttemptDetailResponse(body: unknown): {
  bidAttempt: StaffWebBidAttempt;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body.bidAttempt)) {
    throw new Error('Invalid staff bid-attempt response.');
  }

  return {
    bidAttempt: parseStaffBidAttempt(body.bidAttempt),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffAuditEvent(value: unknown): StaffAuditEvent {
  if (
    !isRecord(value) ||
    typeof value.tenantId !== 'string' ||
    !(typeof value.auctionId === 'string' || value.auctionId === null) ||
    !(typeof value.lotId === 'string' || value.lotId === null) ||
    !(typeof value.bidderProfileId === 'string' || value.bidderProfileId === null) ||
    !(typeof value.auctionRegistrationId === 'string' || value.auctionRegistrationId === null) ||
    typeof value.actorType !== 'string' ||
    !(typeof value.actorLabel === 'string' || value.actorLabel === null) ||
    typeof value.action !== 'string' ||
    !(typeof value.reason === 'string' || value.reason === null) ||
    !(typeof value.requestId === 'string' || value.requestId === null) ||
    typeof value.createdAt !== 'string'
  ) {
    throw new Error('Invalid staff audit response.');
  }

  return {
    action: value.action,
    actorLabel: value.actorLabel,
    actorUserId: typeof value.actorUserId === 'string' ? value.actorUserId : null,
    actorType: value.actorType,
    afterState: parseJsonValue(value.afterState),
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    beforeState: parseJsonValue(value.beforeState),
    bidderProfileId: value.bidderProfileId,
    createdAt: value.createdAt,
    lotId: value.lotId,
    metadata: parseJsonValue(value.metadata),
    reason: value.reason,
    requestId: value.requestId,
    tenantId: value.tenantId,
  };
}

function parseStaffAuditPagination(value: Record<string, unknown>): StaffAuditPagination {
  if (
    typeof value.limit !== 'number' ||
    !(typeof value.nextOffset === 'number' || value.nextOffset === null) ||
    typeof value.offset !== 'number'
  ) {
    throw new Error('Invalid staff audit response.');
  }

  return {
    limit: value.limit,
    nextOffset: value.nextOffset,
    offset: value.offset,
  };
}

function parseJsonValue(value: unknown): JsonValue | null {
  if (value === null) {
    return null;
  }

  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    Array.isArray(value) ||
    isRecord(value)
  ) {
    return value as JsonValue;
  }

  throw new Error('Invalid staff audit response.');
}

function parseStaffBidAttempt(value: unknown): StaffWebBidAttempt {
  if (
    !isRecord(value) ||
    typeof value.bidAttemptId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.lotId !== 'string' ||
    !(typeof value.bidderProfileId === 'string' || value.bidderProfileId === null) ||
    !(typeof value.auctionRegistrationId === 'string' || value.auctionRegistrationId === null) ||
    !(typeof value.attemptedAmount === 'string' || value.attemptedAmount === null) ||
    !(typeof value.currency === 'string' || value.currency === null) ||
    typeof value.status !== 'string' ||
    !(typeof value.rejectionReason === 'string' || value.rejectionReason === null) ||
    !(typeof value.idempotencyKey === 'string' || value.idempotencyKey === null) ||
    typeof value.submittedAt !== 'string'
  ) {
    throw new Error('Invalid staff bid-attempt response.');
  }

  return {
    attemptedAmount: value.attemptedAmount,
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    bidAttemptId: value.bidAttemptId,
    bidderProfileId: value.bidderProfileId,
    currency: value.currency,
    idempotencyKey: value.idempotencyKey,
    lotId: value.lotId,
    rejectionReason: value.rejectionReason,
    status: value.status,
    submittedAt: value.submittedAt,
    tenantId: value.tenantId,
  };
}

function parseStaffReadinessActionResponse(
  body: unknown,
  envelope: 'decision' | 'limit',
): {
  registration: StaffWebReadinessRegistration;
  requestId?: string;
} {
  if (!isRecord(body) || !isRecord(body[envelope]) || !isRecord(body[envelope].registration)) {
    throw new Error('Invalid staff readiness action response.');
  }

  return {
    registration: parseStaffReadinessActionRegistration(body[envelope].registration),
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
  };
}

function parseStaffReadinessRegistration(value: unknown): StaffWebReadinessRegistration {
  if (
    !isRecord(value) ||
    typeof value.auctionRegistrationId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    !isRecord(value.bidder) ||
    typeof value.registrationStatus !== 'string' ||
    typeof value.readinessStatus !== 'string' ||
    !Array.isArray(value.blockers) ||
    !isRecord(value.terms) ||
    !isRecord(value.proof) ||
    !isRecord(value.proof.latestUpload) ||
    !isRecord(value.deposit) ||
    !isRecord(value.limit) ||
    !isRecord(value.counts) ||
    !isRecord(value.manualBlock) ||
    !isRecord(value.review)
  ) {
    throw new Error('Invalid staff readiness response.');
  }

  const bidder = value.bidder;
  const terms = value.terms;
  const proof = value.proof;
  const latestUpload = proof.latestUpload;
  const deposit = value.deposit;
  const limit = value.limit;
  const counts = value.counts;
  const manualBlock = value.manualBlock;
  const review = value.review;

  if (!isRecord(latestUpload)) {
    throw new Error('Invalid staff readiness response.');
  }

  if (
    typeof bidder.bidderProfileId !== 'string' ||
    typeof bidder.userId !== 'string' ||
    typeof bidder.firstName !== 'string' ||
    typeof bidder.lastName !== 'string' ||
    typeof bidder.email !== 'string' ||
    typeof terms.accepted !== 'boolean' ||
    !nullableString(terms.acceptedAt) ||
    typeof proof.status !== 'string' ||
    !nullableString(latestUpload.proofUploadId) ||
    !nullableString(latestUpload.status) ||
    !nullableString(latestUpload.originalFilename) ||
    !nullableString(latestUpload.mimeType) ||
    !(typeof latestUpload.fileSizeBytes === 'number' || latestUpload.fileSizeBytes === null) ||
    !nullableString(latestUpload.uploadedAt) ||
    typeof deposit.status !== 'string' ||
    !nullableString(deposit.latestDecision) ||
    !nullableString(deposit.latestReviewedAt) ||
    !nullableString(deposit.verifiedAmount) ||
    !nullableString(deposit.verifiedCurrency) ||
    typeof limit.isLimitReached !== 'boolean' ||
    typeof limit.isUnlimited !== 'boolean' ||
    !(typeof limit.maxWinningLotLimit === 'number' || limit.maxWinningLotLimit === null) ||
    typeof counts.currentLeadingLotCount !== 'number' ||
    typeof counts.soldLotCount !== 'number' ||
    typeof counts.totalWinningLotCount !== 'number' ||
    typeof manualBlock.blocked !== 'boolean' ||
    !nullableString(manualBlock.reason) ||
    !nullableString(review.reviewedAt) ||
    !nullableString(review.reviewedByUserId) ||
    !nullableString(review.staffNotes) ||
    value.blockers.some((blocker) => typeof blocker !== 'string')
  ) {
    throw new Error('Invalid staff readiness response.');
  }

  return {
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    bidder: {
      bidderProfileId: bidder.bidderProfileId,
      email: bidder.email,
      firstName: bidder.firstName,
      lastName: bidder.lastName,
      userId: bidder.userId,
    },
    blockers: value.blockers,
    counts: {
      currentLeadingLotCount: counts.currentLeadingLotCount,
      soldLotCount: counts.soldLotCount,
      totalWinningLotCount: counts.totalWinningLotCount,
    },
    deposit: {
      latestDecision: deposit.latestDecision,
      latestReviewedAt: deposit.latestReviewedAt,
      status: deposit.status,
      verifiedAmount: deposit.verifiedAmount,
      verifiedCurrency: deposit.verifiedCurrency,
    },
    limit: {
      isLimitReached: limit.isLimitReached,
      isUnlimited: limit.isUnlimited,
      maxWinningLotLimit: limit.maxWinningLotLimit,
    },
    manualBlock: {
      blocked: manualBlock.blocked,
      reason: manualBlock.reason,
    },
    proof: {
      latestUpload: {
        fileSizeBytes: latestUpload.fileSizeBytes,
        mimeType: latestUpload.mimeType,
        originalFilename: latestUpload.originalFilename,
        proofUploadId: latestUpload.proofUploadId,
        status: latestUpload.status,
        uploadedAt: latestUpload.uploadedAt,
      },
      status: proof.status,
    },
    readinessStatus: value.readinessStatus,
    registrationStatus: value.registrationStatus,
    review: {
      reviewedAt: review.reviewedAt,
      reviewedByUserId: review.reviewedByUserId,
      staffNotes: review.staffNotes,
    },
    tenantId: value.tenantId,
    terms: {
      accepted: terms.accepted,
      acceptedAt: terms.acceptedAt,
    },
  };
}

function parseStaffReadinessActionRegistration(value: unknown): StaffWebReadinessRegistration {
  if (isRecord(value) && isRecord(value.bidder)) {
    return parseStaffReadinessRegistration(value);
  }

  if (
    !isRecord(value) ||
    typeof value.auctionRegistrationId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.bidderProfileId !== 'string' ||
    typeof value.userId !== 'string' ||
    typeof value.bidderFirstName !== 'string' ||
    typeof value.bidderLastName !== 'string' ||
    typeof value.bidderEmail !== 'string' ||
    typeof value.registrationStatus !== 'string' ||
    !nullableString(value.acceptedTermsAt) ||
    typeof value.proofStatus !== 'string' ||
    typeof value.depositStatus !== 'string' ||
    !(typeof value.maxWinningLotLimit === 'number' || value.maxWinningLotLimit === null) ||
    !(typeof value.isLimitReached === 'boolean' || value.isLimitReached === undefined) ||
    typeof value.isLimitUnlimited !== 'boolean' ||
    typeof value.currentLeadingLotCount !== 'number' ||
    typeof value.soldLotCount !== 'number' ||
    typeof value.totalWinningLotCount !== 'number' ||
    typeof value.readinessStatus !== 'string' ||
    !Array.isArray(value.readinessBlockers) ||
    value.readinessBlockers.some((blocker) => typeof blocker !== 'string') ||
    !nullableString(value.reviewedByUserId) ||
    !nullableString(value.reviewedAt)
  ) {
    throw new Error('Invalid staff readiness action response.');
  }

  return {
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    bidder: {
      bidderProfileId: value.bidderProfileId,
      email: value.bidderEmail,
      firstName: value.bidderFirstName,
      lastName: value.bidderLastName,
      userId: value.userId,
    },
    blockers: value.readinessBlockers,
    counts: {
      currentLeadingLotCount: value.currentLeadingLotCount,
      soldLotCount: value.soldLotCount,
      totalWinningLotCount: value.totalWinningLotCount,
    },
    deposit: {
      latestDecision: null,
      latestReviewedAt: value.reviewedAt,
      status: value.depositStatus,
      verifiedAmount: null,
      verifiedCurrency: null,
    },
    limit: {
      isLimitReached:
        typeof value.isLimitReached === 'boolean'
          ? value.isLimitReached
          : staffReadinessActionLimitReached({
              isLimitUnlimited: value.isLimitUnlimited,
              maxWinningLotLimit: value.maxWinningLotLimit,
              totalWinningLotCount: value.totalWinningLotCount,
            }),
      isUnlimited: value.isLimitUnlimited,
      maxWinningLotLimit: value.maxWinningLotLimit,
    },
    manualBlock: {
      blocked:
        isRecord(value) && typeof value.manualBlocked === 'boolean' ? value.manualBlocked : false,
      reason:
        isRecord(value) && nullableString(value.manualBlockReason) ? value.manualBlockReason : null,
    },
    proof: {
      latestUpload: {
        fileSizeBytes: null,
        mimeType: null,
        originalFilename: null,
        proofUploadId: null,
        status: null,
        uploadedAt: null,
      },
      status: value.proofStatus,
    },
    readinessStatus: value.readinessStatus,
    registrationStatus: value.registrationStatus,
    review: {
      reviewedAt: value.reviewedAt,
      reviewedByUserId: value.reviewedByUserId,
      staffNotes: null,
    },
    tenantId: value.tenantId,
    terms: {
      accepted: value.acceptedTermsAt !== null,
      acceptedAt: value.acceptedTermsAt,
    },
  };
}

function staffReadinessActionLimitReached(value: {
  isLimitUnlimited: boolean;
  maxWinningLotLimit: number | null;
  totalWinningLotCount: number;
}): boolean {
  return (
    !value.isLimitUnlimited &&
    value.maxWinningLotLimit !== null &&
    value.maxWinningLotLimit > 0 &&
    value.totalWinningLotCount >= value.maxWinningLotLimit
  );
}

function parseStaffProofUpload(value: unknown): StaffWebProofUpload {
  if (
    !isRecord(value) ||
    typeof value.proofUploadId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.auctionTitle !== 'string' ||
    typeof value.auctionRegistrationId !== 'string' ||
    typeof value.bidderProfileId !== 'string' ||
    typeof value.bidderFirstName !== 'string' ||
    typeof value.bidderLastName !== 'string' ||
    typeof value.bidderEmail !== 'string' ||
    !nullableString(value.originalFilename) ||
    !nullableString(value.mimeType) ||
    !(typeof value.fileSizeBytes === 'number' || value.fileSizeBytes === null) ||
    !nullableString(value.checksumSha256) ||
    typeof value.status !== 'string' ||
    typeof value.proofStatus !== 'string' ||
    typeof value.depositStatus !== 'string' ||
    !nullableString(value.uploadedByUserId) ||
    typeof value.uploadedAt !== 'string'
  ) {
    throw new Error('Invalid staff proof upload response.');
  }

  return {
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    auctionTitle: value.auctionTitle,
    bidderEmail: value.bidderEmail,
    bidderFirstName: value.bidderFirstName,
    bidderLastName: value.bidderLastName,
    bidderProfileId: value.bidderProfileId,
    checksumSha256: value.checksumSha256,
    depositStatus: value.depositStatus,
    fileSizeBytes: value.fileSizeBytes,
    mimeType: value.mimeType,
    originalFilename: value.originalFilename,
    proofStatus: value.proofStatus,
    proofUploadId: value.proofUploadId,
    status: value.status,
    tenantId: value.tenantId,
    uploadedAt: value.uploadedAt,
    uploadedByUserId: value.uploadedByUserId,
  };
}

function parseStaffDepositReview(value: unknown): StaffWebDepositReview {
  if (
    !isRecord(value) ||
    typeof value.depositReviewId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.auctionId !== 'string' ||
    typeof value.auctionRegistrationId !== 'string' ||
    typeof value.bidderProfileId !== 'string' ||
    !nullableString(value.proofUploadId) ||
    !isDepositReviewDecision(value.decision) ||
    !nullableString(value.verifiedAmount) ||
    !nullableString(value.verifiedCurrency) ||
    !nullableString(value.paymentReference) ||
    !nullableString(value.paymentDate) ||
    !nullableString(value.reviewNotes) ||
    typeof value.reviewedByUserId !== 'string' ||
    typeof value.reviewedAt !== 'string' ||
    typeof value.createdAt !== 'string'
  ) {
    throw new Error('Invalid staff deposit review response.');
  }

  return {
    auctionId: value.auctionId,
    auctionRegistrationId: value.auctionRegistrationId,
    bidderProfileId: value.bidderProfileId,
    createdAt: value.createdAt,
    decision: value.decision,
    depositReviewId: value.depositReviewId,
    paymentDate: value.paymentDate,
    paymentReference: value.paymentReference,
    proofUploadId: value.proofUploadId,
    reviewNotes: value.reviewNotes,
    reviewedAt: value.reviewedAt,
    reviewedByUserId: value.reviewedByUserId,
    tenantId: value.tenantId,
    verifiedAmount: value.verifiedAmount,
    verifiedCurrency: value.verifiedCurrency,
  };
}

function parseStaffTenant(value: unknown): StaffWebTenant {
  if (!isRecord(value)) {
    throw new Error('Invalid staff tenant response.');
  }

  if (
    typeof value.tenantId !== 'string' ||
    typeof value.slug !== 'string' ||
    typeof value.companyName !== 'string' ||
    typeof value.membershipId !== 'string' ||
    !isStaffRole(value.role)
  ) {
    throw new Error('Invalid staff tenant response.');
  }

  return {
    companyName: value.companyName,
    membershipId: value.membershipId,
    role: value.role,
    slug: value.slug,
    tenantId: value.tenantId,
  };
}

function isStaffRole(
  value: unknown,
): value is 'account_owner' | 'auction_manager' | 'finance_staff' | 'support_operator' {
  return (
    value === 'account_owner' ||
    value === 'auction_manager' ||
    value === 'finance_staff' ||
    value === 'support_operator'
  );
}

function isDepositReviewDecision(
  value: unknown,
): value is 'rejected' | 'resubmission_requested' | 'verified' {
  return value === 'rejected' || value === 'resubmission_requested' || value === 'verified';
}

function selectedStaffTenantStorageKey(config: StaffWebConfig, user: StaffWebUser): string {
  return `auctionpro.staff.selectedTenant.${config.appEnv}.${user.id}`;
}

function currentSelectedTenant(state: StaffTenantSelectorState): StaffWebTenant | undefined {
  if (state.status !== 'ready' || !state.selectedTenant) {
    return undefined;
  }

  return state.tenants.some((tenant) => tenant.tenantId === state.selectedTenant?.tenantId)
    ? state.selectedTenant
    : undefined;
}

function currentSelectedAuction(
  state: StaffAuctionSetupState,
  selectedTenant?: StaffWebTenant,
): StaffWebAuction | undefined {
  if (
    !selectedTenant ||
    (state.status !== 'ready' && state.status !== 'created') ||
    !state.selectedAuction
  ) {
    return undefined;
  }

  return state.auctions.some(
    (auction) =>
      auction.auctionId === state.selectedAuction?.auctionId &&
      auction.tenantId === selectedTenant.tenantId,
  )
    ? state.selectedAuction
    : undefined;
}

function staffProofQueueStatus(proofUploads: StaffWebProofUpload[]): StaffProofReviewQueueStatus {
  if (proofUploads.length === 0) {
    return 'empty';
  }

  if (
    proofUploads.some(
      (proofUpload) =>
        proofUpload.status === 'pending_review' ||
        proofUpload.proofStatus === 'pending_review' ||
        proofUpload.status === 'uploaded' ||
        proofUpload.proofStatus === 'uploaded',
    )
  ) {
    return 'pending-review';
  }

  if (
    proofUploads.some(
      (proofUpload) =>
        proofUpload.status === 'rejected' ||
        proofUpload.status === 'resubmission_requested' ||
        proofUpload.proofStatus === 'rejected' ||
        proofUpload.proofStatus === 'resubmission_requested',
    )
  ) {
    return 'rejected-resubmission';
  }

  return 'verified';
}

function staffDepositReviewActionPayload(
  input: StaffWebDepositReviewActionInput,
): Record<string, unknown> {
  if (input.decision === 'verified') {
    if (
      typeof input.verifiedAmount !== 'string' ||
      !moneyPattern.test(input.verifiedAmount) ||
      !input.verifiedCurrency ||
      !/^[A-Z]{3}$/.test(input.verifiedCurrency)
    ) {
      throw new Error('invalid_deposit_review_input');
    }

    return {
      decision: 'verified',
      payment_date: input.paymentDate ?? undefined,
      payment_reference: input.paymentReference ?? undefined,
      review_notes: input.reviewNotes ?? undefined,
      verified_amount: input.verifiedAmount,
      verified_currency: input.verifiedCurrency,
    };
  }

  if (
    (input.decision === 'rejected' || input.decision === 'resubmission_requested') &&
    input.reason?.trim()
  ) {
    return {
      decision: input.decision,
      reason: input.reason,
      review_notes: input.reviewNotes ?? undefined,
    };
  }

  throw new Error('invalid_deposit_review_input');
}

function staffRegistrationDecisionPayload(
  input: StaffWebRegistrationDecisionInput,
): Record<string, unknown> {
  if (input.action === 'approve' || input.action === 'unblock') {
    return {
      action: input.action,
      reason: input.reason?.trim() || undefined,
    };
  }

  if ((input.action === 'reject' || input.action === 'block') && input.reason?.trim()) {
    return {
      action: input.action,
      reason: input.reason,
    };
  }

  throw new Error('invalid_registration_decision_input');
}

function staffRegistrationLimitPayload(
  input: StaffWebRegistrationLimitInput,
): Record<string, unknown> {
  if (input.isLimitUnlimited === true) {
    return {
      is_limit_unlimited: true,
      reason: input.reason?.trim() || undefined,
    };
  }

  if (
    typeof input.maxWinningLotLimit === 'number' &&
    Number.isInteger(input.maxWinningLotLimit) &&
    input.maxWinningLotLimit >= 0
  ) {
    return {
      is_limit_unlimited: false,
      max_winning_lot_limit: input.maxWinningLotLimit,
      reason: input.reason?.trim() || undefined,
    };
  }

  throw new Error('invalid_registration_limit_input');
}

function proofQueueErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
): StaffProofReviewQueueState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return unauthorizedStaffProofReviewQueueState(error, selectedTenant, requestId);
  }

  if (statusCode === 404) {
    return notFoundStaffProofReviewQueueState(error, selectedTenant, requestId);
  }

  return errorStaffProofReviewQueueState(error, selectedTenant, requestId);
}

function proofDetailErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
): StaffProofReviewDetailState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return unauthorizedStaffProofReviewDetailState(error, selectedTenant, requestId);
  }

  if (statusCode === 404) {
    return notFoundStaffProofReviewDetailState(error, selectedTenant, requestId);
  }

  return errorStaffProofReviewDetailState(error, selectedTenant, requestId);
}

function readinessListErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
): StaffReadinessListState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return unauthorizedStaffReadinessListState(error, selectedTenant, selectedAuction, requestId);
  }

  if (statusCode === 404) {
    return notFoundStaffReadinessListState(error, selectedTenant, selectedAuction, requestId);
  }

  return errorStaffReadinessListState(error, selectedTenant, selectedAuction, requestId);
}

function readinessDetailErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction,
): StaffReadinessDetailState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return unauthorizedStaffReadinessDetailState(error, selectedTenant, selectedAuction, requestId);
  }

  if (statusCode === 404) {
    return notFoundStaffReadinessDetailState(error, selectedTenant, selectedAuction, requestId);
  }

  return errorStaffReadinessDetailState(error, selectedTenant, selectedAuction, requestId);
}

function bidAttemptListErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
  filters: StaffBidAttemptFilters,
): StaffBidAttemptListState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return unauthorizedStaffBidAttemptListState(error, selectedTenant, filters, requestId);
  }

  if (statusCode === 404) {
    return notFoundStaffBidAttemptListState(error, selectedTenant, filters, requestId);
  }

  return errorStaffBidAttemptListState(error, selectedTenant, filters, requestId);
}

function auditViewerErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
  filters: StaffAuditFilters,
): StaffAuditViewerState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return unauthorizedStaffAuditViewerState(error, selectedTenant, filters, requestId);
  }

  if (statusCode === 404) {
    return notFoundStaffAuditViewerState(error, selectedTenant, filters, requestId);
  }

  return errorStaffAuditViewerState(error, selectedTenant, filters, requestId);
}

function exportControlsErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
  selectedAuction: StaffWebAuction | undefined,
  exportType: StaffExportType,
): StaffExportControlsState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return forbiddenStaffExportControlsState(
      error,
      selectedTenant,
      selectedAuction,
      requestId,
      exportType,
    );
  }

  return failedStaffExportControlsState(
    error,
    selectedTenant,
    selectedAuction,
    requestId,
    exportType,
  );
}

function bidAttemptDetailErrorState(
  statusCode: number,
  body: unknown,
  selectedTenant: StaffWebTenant,
): StaffBidAttemptDetailState {
  const error = safeErrorCode(body);
  const requestId = safeRequestId(body);

  if (statusCode === 401 || statusCode === 403) {
    return unauthorizedStaffBidAttemptDetailState(error, selectedTenant, requestId);
  }

  if (statusCode === 404) {
    return notFoundStaffBidAttemptDetailState(error, selectedTenant, requestId);
  }

  return errorStaffBidAttemptDetailState(error, selectedTenant, requestId);
}

function staffReadinessStatus(
  registrations: StaffWebReadinessRegistration[],
): StaffReadinessStatus {
  if (registrations.length === 0) {
    return 'empty';
  }

  if (
    registrations.some(
      (registration) => staffReadinessRegistrationStatus(registration) === 'blocked',
    )
  ) {
    return 'blocked';
  }

  if (
    registrations.some(
      (registration) => staffReadinessRegistrationStatus(registration) === 'rejected',
    )
  ) {
    return 'rejected';
  }

  if (
    registrations.some(
      (registration) => staffReadinessRegistrationStatus(registration) === 'limit-zero',
    )
  ) {
    return 'limit-zero';
  }

  if (
    registrations.some(
      (registration) => staffReadinessRegistrationStatus(registration) === 'limit-reached',
    )
  ) {
    return 'limit-reached';
  }

  if (
    registrations.some(
      (registration) => staffReadinessRegistrationStatus(registration) === 'awaiting-review',
    )
  ) {
    return 'awaiting-review';
  }

  if (
    registrations.some(
      (registration) => staffReadinessRegistrationStatus(registration) === 'unlimited',
    )
  ) {
    return 'unlimited';
  }

  return 'ready';
}

function staffReadinessRegistrationStatus(
  registration: StaffWebReadinessRegistration,
): Exclude<
  StaffReadinessStatus,
  'empty' | 'error' | 'loading' | 'not-found' | 'tenant-missing' | 'unauthorized'
> {
  const blockers = new Set(registration.blockers);

  if (
    blockers.has('manual_blocked') ||
    registration.manualBlock.blocked ||
    registration.registrationStatus === 'blocked' ||
    registration.readinessStatus === 'blocked'
  ) {
    return 'blocked';
  }

  if (
    blockers.has('registration_rejected') ||
    registration.registrationStatus === 'rejected' ||
    registration.readinessStatus === 'rejected'
  ) {
    return 'rejected';
  }

  if (blockers.has('limit_zero')) {
    return 'limit-zero';
  }

  if (blockers.has('limit_reached') || registration.readinessStatus === 'limit_reached') {
    return 'limit-reached';
  }

  if (registration.limit.isUnlimited && registration.readinessStatus === 'ready') {
    return 'unlimited';
  }

  if (registration.readinessStatus === 'ready') {
    return 'ready';
  }

  return 'awaiting-review';
}

function requireStaffTenant(selectedTenant: StaffWebTenant | undefined): StaffWebTenant {
  if (!selectedTenant) {
    throw new Error('Selected staff tenant is required for rendering.');
  }

  return selectedTenant;
}

function requireStaffAuction(selectedAuction: StaffWebAuction | undefined): StaffWebAuction {
  if (!selectedAuction) {
    throw new Error('Selected staff auction is required for rendering.');
  }

  return selectedAuction;
}

function requireStaffProofUpload(
  proofUpload: StaffWebProofUpload | undefined,
): StaffWebProofUpload {
  if (!proofUpload) {
    throw new Error('Staff proof upload is required for rendering.');
  }

  return proofUpload;
}

function requireStaffReadinessRegistration(
  registration: StaffWebReadinessRegistration | undefined,
): StaffWebReadinessRegistration {
  if (!registration) {
    throw new Error('Staff readiness registration is required for rendering.');
  }

  return registration;
}

function requireStaffBidAttempt(bidAttempt: StaffWebBidAttempt | undefined): StaffWebBidAttempt {
  if (!bidAttempt) {
    throw new Error('Staff bid attempt is required for rendering.');
  }

  return bidAttempt;
}

function staffBidAttemptFilterQuery(filters: StaffBidAttemptFilters): string {
  const query = new URLSearchParams();

  if (filters.auctionId) {
    query.set('auctionId', filters.auctionId);
  }

  if (filters.lotId) {
    query.set('lotId', filters.lotId);
  }

  if (filters.bidderProfileId) {
    query.set('bidderProfileId', filters.bidderProfileId);
  }

  if (filters.rejectionReason) {
    query.set('rejectionReason', filters.rejectionReason);
  }

  const serialized = query.toString();

  return serialized ? `?${serialized}` : '';
}

function staffAuditFilterQuery(filters: StaffAuditFilters): string {
  const query = new URLSearchParams();

  if (filters.auctionId) {
    query.set('auctionId', filters.auctionId);
  }

  if (filters.lotId) {
    query.set('lotId', filters.lotId);
  }

  if (filters.bidderProfileId) {
    query.set('bidderProfileId', filters.bidderProfileId);
  }

  if (filters.action) {
    query.set('action', filters.action);
  }

  if (filters.dateFrom) {
    query.set('dateFrom', filters.dateFrom);
  }

  if (filters.dateTo) {
    query.set('dateTo', filters.dateTo);
  }

  if (typeof filters.limit === 'number') {
    query.set('limit', String(filters.limit));
  }

  if (typeof filters.offset === 'number') {
    query.set('offset', String(filters.offset));
  }

  const serialized = query.toString();

  return serialized ? `?${serialized}` : '';
}

function staffExportFilterQuery(request: StaffExportRequest): string {
  if (!request.auctionId) {
    return '';
  }

  const query = new URLSearchParams();
  query.set('auctionId', request.auctionId);

  return `?${query.toString()}`;
}

function staffExportFilename(exportType: StaffExportType): string {
  return `${exportType}.csv`;
}

function normalizedBaseUrl(value: string): string {
  return value.endsWith('/') ? value : `${value}/`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function nullableString(value: unknown): value is string | null {
  return typeof value === 'string' || value === null;
}

function parseStringNumberRecord(value: Record<string, unknown>): Record<string, number> {
  const output: Record<string, number> = {};

  for (const [key, count] of Object.entries(value)) {
    if (typeof count !== 'number') {
      throw new Error('Invalid staff auction summary response.');
    }

    output[key] = count;
  }

  return output;
}

function isFinalStaffAuctionSummary(summary: StaffAuctionSummary): boolean {
  return summary.signals.liveLotCount === 0 && summary.signals.finalizingLotCount === 0;
}

function isFinalStaffDashboardSummary(summary: StaffDashboardSummary): boolean {
  return (summary.lotCounts.open || 0) === 0 && (summary.lotCounts.finalizing || 0) === 0;
}

function safeErrorCode(body: unknown): string {
  return isRecord(body) && typeof body.error === 'string' ? body.error : 'staff_auth_error';
}

function safeRequestId(body: unknown): string | undefined {
  return isRecord(body) && typeof body.request_id === 'string' ? body.request_id : undefined;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
