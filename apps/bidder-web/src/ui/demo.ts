import type { PublicAuction, PublicLot, PublicTenantBranding } from '../index.ts';

const tenant: PublicTenantBranding = {
  tenantId: 'demo',
  slug: 'northfield',
  companyName: 'Northfield Auction Co.',
  publicDisplayName: 'Northfield Auction Co.',
  hostname: 'demo.local',
  publicBrandColor: null,
  publicAccentColor: null,
};
const auction: PublicAuction = {
  auctionId: 'spring-collection',
  title: 'The Spring Collection',
  description:
    'Thoughtful objects, storied pieces, and finds worth holding onto. Explore our curated collection of furniture, art, and decorative objects.',
  biddingOpensAt: '2027-04-12T16:00:00Z',
  biddingClosesAt: '2027-04-19T19:00:00Z',
  currency: 'CAD',
  publishedAt: '2027-04-01T16:00:00Z',
  timezone: 'America/Edmonton',
  status: 'published',
};
const lot = (
  id: string,
  number: string,
  title: string,
  category: string,
  amount: string | null,
  opening: string,
  description: string,
): PublicLot => ({
  auctionId: auction.auctionId,
  lotId: id,
  lotNumber: number,
  title,
  category,
  currentBidAmount: amount,
  openingBidAmount: opening,
  currentBidIncrement: '25.00',
  minimumBidIncrement: '25.00',
  nextRequiredBid: amount ? String(Number(amount) + 25) : opening,
  effectiveCloseAt: auction.biddingClosesAt,
  scheduledCloseAt: auction.biddingClosesAt,
  description,
  status: 'published',
});
const lots = [
  lot(
    'oak-chair',
    '001',
    'The sculptural oak chair',
    'Furniture',
    '325.00',
    '150.00',
    'A beautifully proportioned oak chair with a warm patina and an effortlessly simple silhouette.',
  ),
  lot(
    'ceramic-vessel',
    '002',
    'Hand-thrown ceramic vessel',
    'Objects',
    '85.00',
    '50.00',
    'An expressive ceramic vessel with a softly textured, natural finish.',
  ),
  lot(
    'landscape-study',
    '003',
    'An original landscape study',
    'Art',
    null,
    '100.00',
    'A quiet landscape study in a restrained, earthy palette.',
  ),
  lot(
    'brass-lamp',
    '004',
    'Vintage brass table lamp',
    'Lighting',
    '175.00',
    '75.00',
    'A classic table lamp with a gently aged brass finish.',
  ),
  lot(
    'walnut-table',
    '005',
    'Walnut side table',
    'Furniture',
    null,
    '125.00',
    'A compact vintage side table with warm walnut grain and clean lines.',
  ),
  lot(
    'botanical-print',
    '006',
    'Framed botanical print',
    'Art',
    '60.00',
    '40.00',
    'A botanical study in a classic frame, with softly aged colours.',
  ),
  lot(
    'blue-glass-bowl',
    '007',
    'Blue glass bowl',
    'Objects',
    null,
    '45.00',
    'A decorative blue glass bowl with a simple, luminous form.',
  ),
  lot(
    'wool-rug',
    '008',
    'Woven wool rug',
    'Textiles',
    '150.00',
    '100.00',
    'A woven wool rug in muted earth tones with a timeless pattern.',
  ),
  lot(
    'mantel-clock',
    '009',
    'Wooden mantel clock',
    'Objects',
    null,
    '75.00',
    'A mid-century mantel clock with a warm wooden case.',
  ),
  lot(
    'brass-candlesticks',
    '010',
    'Pair of brass candlesticks',
    'Objects',
    '70.00',
    '50.00',
    'A pair of traditional brass candlesticks with a gently aged finish.',
  ),
  lot(
    'leather-suitcase',
    '011',
    'Vintage leather suitcase',
    'Objects',
    null,
    '80.00',
    'A characterful leather suitcase with vintage travel details.',
  ),
  lot(
    'wooden-horse',
    '012',
    'Carved wooden horse',
    'Objects',
    '55.00',
    '35.00',
    'A decorative wooden horse with a hand-carved appearance.',
  ),
];

// Demo responses exercise the same public loaders and parsers as the local API.
export async function demoFetch(url: string): Promise<Response> {
  const path = new URL(url, 'http://localhost').pathname.split('/').filter(Boolean);
  let body: unknown;
  if (path.join('/') === 'public/tenant') body = { tenant };
  else if (path.join('/') === 'public/auctions') body = { auctions: [auction] };
  else if (
    path[0] === 'public' &&
    path[1] === 'auctions' &&
    path[2] === auction.auctionId &&
    path.length === 3
  )
    body = { auction };
  else if (
    path[0] === 'public' &&
    path[1] === 'auctions' &&
    path[2] === auction.auctionId &&
    path[3] === 'lots' &&
    path.length === 4
  )
    body = { lots };
  else if (
    path[0] === 'public' &&
    path[1] === 'auctions' &&
    path[2] === auction.auctionId &&
    path[3] === 'lots' &&
    path.length === 5 &&
    lots.some((item) => item.lotId === path[4])
  )
    body = { lot: lots.find((item) => item.lotId === path[4]) };
  else return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
