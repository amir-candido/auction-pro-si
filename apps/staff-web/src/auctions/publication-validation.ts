import type { StaffAuction } from '../../../../contracts/auctions.ts';

export function publicationProblems(draft: StaffAuction): string[] {
  const missing: string[] = [];
  if (!draft.sellerId) missing.push('seller');
  if (!draft.title?.trim()) missing.push('title');
  if (!draft.terms?.trim()) missing.push('terms');
  if (
    !draft.startsAt ||
    !Number.isFinite(Date.parse(draft.startsAt)) ||
    Date.parse(draft.startsAt) <= Date.now()
  )
    missing.push('future bidding start');
  try {
    if (!draft.timeZone) throw new Error();
    new Intl.DateTimeFormat('en-CA', { timeZone: draft.timeZone });
  } catch {
    missing.push('named time zone');
  }
  if (
    !draft.buyerPremiumPercent ||
    !/^\d+(\.\d{1,4})?$/.test(draft.buyerPremiumPercent) ||
    Number(draft.buyerPremiumPercent) > 100
  )
    missing.push('buyer premium');
  if (
    draft.depositRequired === null ||
    (draft.depositRequired &&
      (!draft.depositAmountCents || !/^[1-9]\d*$/.test(draft.depositAmountCents)))
  )
    missing.push('deposit requirement');
  return missing;
}
