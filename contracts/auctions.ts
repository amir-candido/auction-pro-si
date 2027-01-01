/** JSON wire types for the auction HTTP interface. */
export type AuctionDetails = {
  sellerId: string | null;
  description: string | null;
  closesAt: string | null;
  collectionLocation: string | null;
  collectionInstructions: string | null;
  title: string | null;
  startsAt: string | null;
  timeZone: string | null;
  terms: string | null;
  buyerPremiumPercent: string | null;
  depositRequired: boolean | null;
  depositAmountCents: string | null;
  defaultOpeningBidCents: string | null;
  defaultBidIncrementCents: string | null;
  softCloseWindowSeconds?: string | null;
  softCloseDurationSeconds?: string | null;
  softCloseCap?: string | null;
  closingType?: 'hard' | 'soft' | null;
  closingScope?: 'auction' | 'lot' | null;
};

export type StaffAuction = AuctionDetails & {
  id: string;
  status: 'draft' | 'published';
  currency: string;
  version: number;
};

export type SaveAuctionRequest = AuctionDetails & { version: number };
export type CreateAuctionRequest = SaveAuctionRequest & { currency?: string };
export type PublishAuctionRequest = { version: number };

export type PublicAuction = {
  description: string | null;
  closesAt: string | null;
  collectionLocation: string | null;
  collectionInstructions: string | null;
  id: string;
  title: string;
  startsAt: string;
  timeZone: string;
  terms: string;
  termsVersion: number;
  currency: string;
  buyerPremiumPercent: string;
  depositRequired: boolean;
  depositAmountCents: string | null;
  publishedAt: string;
};
