import type { StaffApiClient } from './api-client.ts';

export function publicationPath(tenantId: string, auctionId: string): string {
  return `/staff/tenants/${encodeURIComponent(tenantId)}/auctions/${encodeURIComponent(auctionId)}`;
}

export function publishAuction(api: StaffApiClient, tenantId: string, auctionId: string, revision: number) {
  return api.post(publicationPath(tenantId, auctionId) + '/publish', { expectedRevision: revision });
}

export function publishLot(api: StaffApiClient, tenantId: string, auctionId: string, lotId: string) {
  return api.post(publicationPath(tenantId, auctionId) + `/lots/${encodeURIComponent(lotId)}/publish`);
}
