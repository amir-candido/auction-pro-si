type PublicCatalogueStatus = 'empty' | 'error' | 'loading' | 'not-found' | 'ready';

export interface PublicAuction {
  auctionId: string;
  biddingClosesAt: string;
  biddingOpensAt: string;
  currency: string;
  description: string | null;
  publishedAt: string | null;
  status: 'published';
  timezone: string;
  title: string;
}

export interface PublicLot {
  auctionId: string;
  category: string | null;
  currentBidAmount: string | null;
  currentBidIncrement: string;
  description: string | null;
  effectiveCloseAt: string;
  lotId: string;
  lotNumber: string;
  minimumBidIncrement: string;
  nextRequiredBid: string;
  openingBidAmount: string;
  scheduledCloseAt: string;
  status: 'published';
  title: string;
}

export interface PublicCatalogueState {
  auctions: PublicAuction[];
  error?: string;
  requestId?: string;
  status: PublicCatalogueStatus;
  business?: { publicDisplayName: string };
}

export interface PublicAuctionDetailState {
  auction?: PublicAuction;
  error?: string;
  lots: PublicLot[];
  requestId?: string;
  status: PublicCatalogueStatus;
  business?: { publicDisplayName: string };
}

export interface PublicLotDetailState {
  auction?: PublicAuction;
  error?: string;
  lot?: PublicLot;
  requestId?: string;
  status: PublicCatalogueStatus;
  business?: { publicDisplayName: string };
}

