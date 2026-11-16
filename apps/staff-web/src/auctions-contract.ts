import type { StaffApiClient } from './api-client.ts';

export interface StaffAuction {
  auctionId: string;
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
