import type { StaffApiClient } from './api-client.ts';

export interface StaffLot {
  lotId: string;
  lotNumber: string;
  title: string;
  status: string;
  openingBidAmount: string;
  minimumBidIncrement: string;
  scheduledCloseAt: string;
  effectiveCloseAt: string;
}

export function startLotLoad(
  api: StaffApiClient, tenantId: string, auctionId: string,
  onSuccess: (lots: StaffLot[]) => void, onError: (error: unknown) => void,
): () => void {
  let active = true;
  const path = `/staff/tenants/${encodeURIComponent(tenantId)}/auctions/${encodeURIComponent(auctionId)}/lots`;
  void api.get<{ lots: StaffLot[] }>(path).then(
    result => { if (active) onSuccess(result.lots); },
    error => { if (active) onError(error); },
  );
  return () => { active = false; };
}
