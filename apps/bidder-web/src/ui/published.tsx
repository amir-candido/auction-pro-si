import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import type { PublicAuction as Auction } from '../../../../contracts/publication.ts';
function Published() {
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
      <h1>{id ? 'Auction details' : 'Published auctions'}</h1>
      {error ? (
        <p role="alert">Unable to load auctions. Please try again.</p>
      ) : !auctions ? (
        <p>Loading auctions…</p>
      ) : auctions.length === 0 ? (
        <p>No auctions have been published yet.</p>
      ) : (
        auctions.map((auction) => (
          <article key={auction.id} className="account-card">
            <h2>
              <a href={`/published?auction=${encodeURIComponent(auction.id)}`}>{auction.title}</a>
            </h2>
            <p>
              Bidding starts{' '}
              {new Intl.DateTimeFormat('en-CA', {
                dateStyle: 'long',
                timeStyle: 'short',
                timeZone: auction.timeZone,
              }).format(new Date(auction.startsAt))}{' '}
              ({auction.timeZone})
            </p>
            <p>
              Buyer premium: {auction.buyerPremiumPercent}% · Currency: {auction.currency}
            </p>
            <p>
              {auction.depositRequired
                ? `Deposit required: CAD ${(Number(auction.depositAmountCents) / 100).toFixed(2)}`
                : 'No deposit required'}
            </p>
            {id && (
              <>
                <h3>Terms</h3>
                <p style={{ whiteSpace: 'pre-wrap' }}>{auction.terms}</p>
                <h3>Lots</h3>
                <p>No lots have been added yet.</p>
                <a href="/published">Back to auctions</a>
              </>
            )}
          </article>
        ))
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Published />);
