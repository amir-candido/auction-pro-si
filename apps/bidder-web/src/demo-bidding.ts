// Illustrative browser-only bidding. This does not implement the auction engine.
export type DemoBid = { currentCents: number; maximumCents: number; leading: boolean };

export function parseDemoAmount(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function placeDemoBid(minimumCents: number, maximumCents: number): DemoBid | null {
  if (maximumCents < minimumCents) return null;
  return { currentCents: minimumCents, maximumCents, leading: true };
}

export function simulateDemoCompetingBid(bid: DemoBid, incrementCents: number): DemoBid {
  const competingCents = bid.currentCents + incrementCents;
  if (competingCents > bid.maximumCents)
    return { ...bid, currentCents: competingCents, leading: false };
  return {
    ...bid,
    currentCents: Math.min(competingCents + incrementCents, bid.maximumCents),
    leading: true,
  };
}
