import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../style.css';
import type { PublicAuction as Auction } from '../../../../contracts/auctions.ts';
import { AuctionDescription } from './auction-description.tsx';
function Auctions() {
  const [auctions, setAuctions] = useState<Auction[]>();
  const [error, setError] = useState(false);
  const id = new URLSearchParams(location.search).get('auction');
  useEffect(() => {
    fetch(id ? `/api/auctions/${encodeURIComponent(id)}` : '/api/auctions')
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        setAuctions(id ? [data as Auction] : (data as Auction[]));
      })
      .catch(() => setError(true));
  }, [id]);
  return (
    <main className="wrap">
      <p className="eyebrow">AUCTIONPRO</p>
      <h1>{id ? 'Auction details' : 'Auctions'}</h1>
      {error ? (
        <p role="alert">Unable to load auctions. Please try again.</p>
      ) : !auctions ? (
        <p>Loading auctions…</p>
      ) : auctions.length === 0 ? (
        <p>No auctions are available yet.</p>
      ) : (
        auctions.map((auction) => (
          <article key={auction.id} className="account-card">
            <img src={`/api/auctions/${encodeURIComponent(auction.id)}/featured-image`} alt="" style={{ maxWidth: '100%', maxHeight: '18rem' }} onError={(event) => { event.currentTarget.hidden = true; }} />
            <h2>
              <a href={`/auctions?auction=${encodeURIComponent(auction.id)}`}>{auction.title}</a>
            </h2>
            {auction.description && <AuctionDescription value={auction.description} />}
            <p>
              Bidding starts{' '}
              {new Intl.DateTimeFormat('en-CA', {
                dateStyle: 'long',
                timeStyle: 'short',
                timeZone: auction.timeZone,
              }).format(new Date(auction.startsAt))}{' '}
              ({auction.timeZone})
            </p>
            {auction.closesAt && (
              <p>
                Bidding closes{' '}
                {new Intl.DateTimeFormat('en-CA', {
                  dateStyle: 'long',
                  timeStyle: 'short',
                  timeZone: auction.timeZone,
                }).format(new Date(auction.closesAt))}{' '}
                ({auction.timeZone})
              </p>
            )}
            <p>
              Buyer premium: {auction.buyerPremiumPercent}% · Currency: {auction.currency}
            </p>
            <p>
              {auction.depositRequired
                ? `Deposit required: ${auction.currency} ${BigInt(auction.depositAmountCents!)
                    .toString()
                    .padStart(3, '0')
                    .replace(/(\d{2})$/, '.$1')}`
                : 'No deposit required'}
            </p>
            {id && (
              <>
                {(auction.collectionLocation || auction.collectionInstructions) && (
                  <>
                    <h3>Collection</h3>
                    {auction.collectionLocation && <p>{auction.collectionLocation}</p>}
                    {auction.collectionInstructions && (
                      <p style={{ whiteSpace: 'pre-wrap' }}>{auction.collectionInstructions}</p>
                    )}
                  </>
                )}
                <h3>Terms</h3>
                <p style={{ whiteSpace: 'pre-wrap' }}>{auction.terms}</p>
                <h3>Lots</h3>
                <p>Lot details are not available on this page yet.</p>
              </>
            )}
          </article>
        ))
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Auctions />);
