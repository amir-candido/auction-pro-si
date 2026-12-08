/** JSON wire types for the publication HTTP interface. */
export type AuctionDetails = {
  title: string | null;
  startsAt: string | null;
  timeZone: string | null;
  terms: string | null;
  buyerPremiumPercent: string | null;
  depositRequired: boolean | null;
  depositAmountCents: string | null;
};

export type StaffAuction = AuctionDetails & {
  id: string;
  status: 'draft' | 'published';
  version: number;
};

export type SaveAuctionRequest = AuctionDetails & { version: number };
export type PublishAuctionRequest = { version: number };

export type PublicAuction = {
  id: string;
  title: string;
  startsAt: string;
  timeZone: string;
  terms: string;
  termsVersion: number;
  currency: 'CAD';
  buyerPremiumPercent: string;
  depositRequired: boolean;
  depositAmountCents: string | null;
  publishedAt: string;
};
