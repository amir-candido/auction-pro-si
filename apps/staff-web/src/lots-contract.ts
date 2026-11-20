import { StaffApiError, type StaffApiClient } from './api-client.ts';

export interface LotDraft { lotNumber: string; title: string; description: string; category: string; opening: string; increment: string; scheduled: string; effective: string }

export function lotDraftPayload(input: LotDraft) {
  const money = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;
  const date = (value: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(value) ? Date.parse(`${value}Z`) : NaN;
  const scheduled = date(input.scheduled), effective = date(input.effective);
  if (!input.lotNumber.trim() || input.lotNumber.trim().length > 50 || !input.title.trim() || input.title.trim().length > 200 || input.description.trim().length > 5000 || input.category.trim().length > 200 || !money.test(input.opening.trim()) || !money.test(input.increment.trim()) || Number(input.increment) <= 0 || !Number.isFinite(scheduled) || !Number.isFinite(effective) || effective < scheduled) throw new Error('Check the lot details, amounts and UTC close times. Effective close must not be before scheduled close.');
  return { lot_number: input.lotNumber.trim(), title: input.title.trim(), description: input.description.trim() || null, category: input.category.trim() || null, opening_bid_amount: input.opening.trim(), minimum_bid_increment: input.increment.trim(), scheduled_close_at: new Date(scheduled).toISOString(), effective_close_at: new Date(effective).toISOString() };
}

export function lotCreateFailure(error: unknown): { message: string; uncertain: boolean } {
  if (error instanceof StaffApiError && ['duplicate_lot_number', 'auction_not_draft', 'invalid_lot_input', 'auction_not_found', 'staff_lot_create_forbidden', 'staff_tenant_forbidden', 'staff_unauthorized'].includes(error.code)) {
    if (error.code === 'duplicate_lot_number') return { message: 'That lot number already exists. Choose another number.', uncertain: false };
    if (error.code === 'auction_not_draft') return { message: 'This auction is no longer a draft. Refresh the auction before continuing.', uncertain: false };
    if (error.status === 403 || error.status === 401) return { message: 'Your staff session or role cannot create this lot.', uncertain: false };
    return { message: 'The lot was not created. Check the details and auction, then try again.', uncertain: false };
  }
  return { message: 'The result is uncertain. Check the refreshed lot list for this lot before trying again.', uncertain: true };
}

export async function createDraftLot(api: StaffApiClient, tenantId: string, auctionId: string, input: LotDraft) {
  return api.post<{ lot: StaffLot }>(`/staff/tenants/${encodeURIComponent(tenantId)}/auctions/${encodeURIComponent(auctionId)}/lots`, lotDraftPayload(input));
}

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
