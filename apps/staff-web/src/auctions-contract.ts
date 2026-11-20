import { StaffApiError, type StaffApiClient } from './api-client.ts';

export interface StaffAuction {
  auctionId: string;
  editVersion: string;
  title: string;
  description: string | null;
  status: string;
  timezone: string;
  currency: string;
  biddingOpensAt: string;
  biddingClosesAt: string;
  effectiveCloseAt: string | null;
}

export function loadAuctions(api: StaffApiClient, tenantId: string) {
  return api.get<{ auctions: StaffAuction[] }>(
    `/staff/tenants/${encodeURIComponent(tenantId)}/auctions`,
  );
}

export function loadAuction(api: StaffApiClient, tenantId: string, auctionId: string) {
  return api.get<{ auction: StaffAuction }>(
    `/staff/tenants/${encodeURIComponent(tenantId)}/auctions/${encodeURIComponent(auctionId)}`,
  );
}

export function auctionTime(value: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export interface DraftAuctionInput {
  title: string;
  description: string;
  currency: string;
  opens: string;
  closes: string;
}

// The form explicitly uses UTC, so no local daylight-saving gap or fold can be assumed.
export function utcInstant(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?$/.test(value)) throw new Error('Enter a valid date and time in UTC.');
  const date = new Date(`${value.length === 16 ? value + ":00" : value}Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, value.length) !== value) throw new Error('Enter a valid date and time in UTC.');
  return date.toISOString();
}

export function draftPayload(input: DraftAuctionInput) {
  const title = input.title.trim();
  const description = input.description.trim();
  if (!title || title.length > 200) throw new Error('Enter a title of up to 200 characters.');
  if (description.length > 5000) throw new Error('Description must be at most 5000 characters.');
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error('Enter a three-letter uppercase currency code.');
  const opens = utcInstant(input.opens);
  const closes = utcInstant(input.closes);
  if (closes <= opens) throw new Error('Bidding must close after it opens.');
  return { title, description: description || null, currency: input.currency, timezone: 'UTC', bidding_opens_at: opens, bidding_closes_at: closes };
}

export function createDraftAuction(api: StaffApiClient, tenantId: string, input: DraftAuctionInput) {
  return api.post<{ auction: StaffAuction }>(`/staff/tenants/${encodeURIComponent(tenantId)}/auctions`, draftPayload(input));
}

export function draftCreateError(error: unknown): string {
  if (error instanceof StaffApiError && error.status >= 400 && error.status < 500) {
    if (error.status === 403) return 'Your staff role cannot create a draft for this tenant.';
    if (error.status === 401) return 'Your staff session is no longer authorized.';
    return 'The draft was rejected. Check the details and try again.';
  }
  return 'The result is uncertain. Check existing drafts before retrying; the draft may have been created.';
}

// Cancelled requests may finish, but must never replace a newer tenant or selection.
export function startAuctionLoad(
  api: StaffApiClient, tenantId: string, auctionId: string | undefined,
  onSuccess: (data: StaffAuction[] | StaffAuction) => void,
  onError: (error: unknown) => void,
): () => void {
  let active = true;
  const request = auctionId ? loadAuction(api, tenantId, auctionId).then(result => result.auction)
    : loadAuctions(api, tenantId).then(result => result.auctions);
  void request.then(data => { if (active) onSuccess(data); }, error => { if (active) onError(error); });
  return () => { active = false; };
}
