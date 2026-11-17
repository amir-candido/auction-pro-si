import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { localSyntheticEnabled } from '../../../../packages/shared/src/local-synthetic.ts';
import { loadBidderProfile, loadPublicCatalogueState, loadPublicAuctionDetailState, loadPublicLotDetailState, type PublicCatalogueState, type PublicAuctionDetailState, type PublicLotDetailState, type PublicLot } from '../index.ts';
import { demoFetch } from './demo.ts';
import { createLotRefresh } from './lot-refresh.ts';
import { checkDemoBidder, createDemoBidder } from './demo-accounts.ts';
import { parseDemoAmount, placeDemoBid, simulateDemoCompetingBid, type DemoBid } from './demo-bidding.ts';
import { InvoiceList, InvoiceDetail } from './demo-invoices.tsx';
import { AccountDetails, emptyAccountPreview } from './account-details.tsx';
import './style.css';
import galleryImage from './assets/gallery.webp';
import oakChairImage from './assets/lot-oak-chair.webp';
import ceramicVesselImage from './assets/lot-ceramic-vessel.webp';
import landscapeImage from './assets/lot-landscape-study.webp';
import brassLampImage from './assets/lot-brass-lamp.webp';
import lotImage0 from './assets/lot-walnut-table.webp';
import lotImage1 from './assets/lot-botanical-print.webp';
import lotImage2 from './assets/lot-blue-glass-bowl.webp';
import lotImage3 from './assets/lot-wool-rug.webp';
import lotImage4 from './assets/lot-mantel-clock.webp';
import lotImage5 from './assets/lot-brass-candlesticks.webp';
import lotImage6 from './assets/lot-leather-suitcase.webp';
import lotImage7 from './assets/lot-wooden-horse.webp';
import lotVideo from './assets/lot-video.mp4';
import ceramicsImage from './assets/ceramics.webp';

const demo = import.meta.env.VITE_BIDDER_DATA_SOURCE !== 'api';
const localDemoAccounts = demo && import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
const localSynthetic = !demo && localSyntheticEnabled({ dev: import.meta.env.DEV, mode: import.meta.env.VITE_LOCAL_SYNTHETIC_IDENTITY, hostname: window.location.hostname, apiBaseUrl: '', browserOrigin: window.location.origin });
const config = { apiBaseUrl: '', appEnv: localSynthetic ? 'local' as const : 'production' as const, publicHost: localSynthetic ? (import.meta.env.VITE_BIDDER_PUBLIC_HOST || 'tenant-a.auction-pro.test') : undefined };
const fetcher = demo ? demoFetch : (url: string, init: { headers: Record<string, string> }) => fetch(url, { headers: init.headers });
const auctionPath = (id: string) => `/auctions/${encodeURIComponent(id)}`;
const lotPath = (auctionId: string, lotId: string) => `${auctionPath(auctionId)}/lots/${encodeURIComponent(lotId)}`;
const date = (value: string, timezone: string) => { try { return new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(new Date(value)); } catch { return value; } };
const money = (value: string, currency: string) => { try { return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(Number(value)); } catch { return `${value} ${currency}`; } };

function BidderAssistant() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const suggestions = ['How do I place a bid?', 'How does auto bidding work?', 'What happens when an auction closes?'];
  return <aside className="bidder-assistant" aria-label="AuctionPro AI assistant">
    {open ? <section className="bidder-assistant-panel" id="bidder-assistant-panel" aria-labelledby="bidder-assistant-title">
      <div className="bidder-assistant-header"><div><h2 id="bidder-assistant-title">AuctionPro AI</h2><span>Assistant for your auction experience</span></div><button type="button" className="bidder-assistant-minimize" aria-label="Minimize AI assistant" onClick={() => setOpen(false)}>−</button></div>
      <div className="bidder-assistant-body"><div className="bidder-assistant-welcome"><div className="bidder-assistant-icon" aria-hidden="true">✦</div><h3>How can I help?</h3><p>Explore questions about auctions, bidding, and what happens next.</p><p className="bidder-assistant-availability">AI chat is coming soon. Messages cannot be sent yet.</p></div>
        <div className="bidder-assistant-suggestions" aria-label="Example questions">{suggestions.map(question => <button key={question} type="button" onClick={() => setDraft(question)}>{question} <span aria-hidden="true">↗</span></button>)}</div>
      </div>
      <div className="bidder-assistant-compose"><label htmlFor="bidder-assistant-draft">Your message</label><textarea id="bidder-assistant-draft" value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ask a question about auctions…" rows={2} /><div className="bidder-assistant-compose-footer"><span>AI responses are not available yet.</span><button type="button" disabled>Send</button></div></div>
    </section> : <button type="button" className="bidder-assistant-launcher" aria-expanded="false" onClick={() => setOpen(true)}><span aria-hidden="true">✦</span> AuctionPro AI <span aria-hidden="true">⌃</span></button>}
  </aside>;
}

function Layout({ children, signedIn, onSignOut }: { children: ReactNode; signedIn: boolean; onSignOut: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const mobileAccountMenu = useRef<HTMLDetailsElement>(null);
  const location = useLocation();
  useEffect(() => { setMenuOpen(false); if (accountMenu.current) accountMenu.current.open = false; if (mobileAccountMenu.current) mobileAccountMenu.current.open = false; }, [location]);
  useEffect(() => {
    const closeMenu = (event: MouseEvent) => { if (accountMenu.current && !accountMenu.current.contains(event.target as Node)) accountMenu.current.open = false; };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && accountMenu.current?.open) { accountMenu.current.open = false; accountMenu.current.querySelector('summary')?.focus(); } };
    document.addEventListener('click', closeMenu); document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('click', closeMenu); document.removeEventListener('keydown', onKeyDown); };
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus(); }
    };
    const media = window.matchMedia('(min-width: 751px)');
    const onResize = () => { if (media.matches) setMenuOpen(false); };
    document.addEventListener('keydown', onKeyDown);
    media.addEventListener('change', onResize);
    return () => { document.removeEventListener('keydown', onKeyDown); media.removeEventListener('change', onResize); };
  }, [menuOpen]);
  return <><header className="site-header"><Link className="brand" to="/" aria-label="AuctionPro home" onClick={() => setMenuOpen(false)}><span className="brand-mark">a<span>.</span></span><span>AUCTION<span>PRO</span><small>THE ART OF THE FIND</small></span></Link><nav className="desktop-nav" aria-label="Main navigation"><a href="/#how-it-works">How to bid</a><a href="/#about">About</a><a href="/#contact">Contact</a></nav><div className="header-actions">{signedIn ? <details className="account-menu" ref={accountMenu}><summary className="header-login">My account <span aria-hidden="true">⌄</span></summary><nav aria-label="Account navigation"><Link to="/account">My watchlist</Link><Link to="/my-auctions">My auctions</Link><Link to="/invoices">My invoices</Link><Link to="/account/details">Account details</Link><button type="button" onClick={onSignOut}>Sign out</button></nav></details> : <>{location.pathname !== "/login" && <Link className="header-login" to="/login">Log in</Link>}{location.pathname !== "/signup" && <Link className="header-login" to="/signup">Sign Up</Link>}</>}</div><button ref={menuButton} className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="mobile-navigation" aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={() => setMenuOpen(open => !open)}><span aria-hidden="true">{menuOpen ? '×' : '☰'}</span></button><nav id="mobile-navigation" className="mobile-nav" aria-label="Mobile navigation" hidden={!menuOpen}><a href="/#how-it-works" onClick={() => setMenuOpen(false)}>How to bid</a><a href="/#about" onClick={() => setMenuOpen(false)}>About</a><a href="/#contact" onClick={() => setMenuOpen(false)}>Contact</a>{signedIn ? <><details className="mobile-account-menu" ref={mobileAccountMenu}><summary>My account <span aria-hidden="true">⌄</span></summary><Link to="/account" onClick={() => setMenuOpen(false)}>My watchlist</Link><Link to="/my-auctions" onClick={() => setMenuOpen(false)}>My auctions</Link><Link to="/invoices" onClick={() => setMenuOpen(false)}>My invoices</Link><Link to="/account/details" onClick={() => setMenuOpen(false)}>Account details</Link><button type="button" onClick={() => { setMenuOpen(false); onSignOut(); }}>Sign out</button></details></> : <>{location.pathname !== "/login" && <Link to="/login" onClick={() => setMenuOpen(false)}>Log in</Link>}{location.pathname !== "/signup" && <Link to="/signup" onClick={() => setMenuOpen(false)}>Sign Up</Link>}</>}</nav></header><main>{children}</main><footer><div className="footer-intro"><span className="footer-brand">a<span>.</span></span><p>Good things have a story.<br/><strong>Find their next chapter.</strong></p></div><nav className="footer-links" aria-label="Footer navigation"><div><h2>Explore</h2><Link to="/">Auctions</Link><Link to="/my-auctions">My auctions</Link></div><div id="contact"><h2>Help</h2><a href="#" onClick={event => event.preventDefault()}>How to bid</a><a href="#" onClick={event => event.preventDefault()}>Frequently asked questions</a><a href="#" onClick={event => event.preventDefault()}>Contact us</a></div><div id="about"><h2>About</h2><a href="#" onClick={event => event.preventDefault()}>About us</a><a href="#" onClick={event => event.preventDefault()}>Terms of service</a><a href="#" onClick={event => event.preventDefault()}>Privacy policy</a></div></nav><span className="footer-end">AUCTIONPRO © 2027</span></footer><BidderAssistant /></>;
}
function Status({ status, label }: { status: string; label: string }) { return <section className="wrap status" role={status === 'loading' ? 'status' : 'alert'}><p className="eyebrow">{status === 'loading' ? 'ONE MOMENT' : 'SOMETHING WENT WRONG'}</p><h1>{status === 'loading' ? `Loading ${label}…` : status === 'not-found' ? `${label} unavailable` : `Unable to load ${label}`}</h1>{status !== 'loading' && <><p>Please check the address or try again.</p><Link className="text-link" to="/">← Back to auctions</Link></>}</section>; }
function useLoad<T>(key: string, loader: () => Promise<T>): T | undefined { const [state, setState] = useState<T>(); useEffect(() => { let active = true; setState(undefined); loader().then((value) => { if (active) setState(value); }); return () => { active = false; }; }, [key]); return state; }
const heroSlides = [
  { src: galleryImage, alt: 'Vintage furniture and art in a sunlit gallery', caption: 'THE SCULPTURAL OAK CHAIR', lotId: 'oak-chair' },
  { src: ceramicsImage, alt: 'Ceramic vessels and a framed landscape', caption: 'HAND-THROWN CERAMIC VESSEL', lotId: 'ceramic-vessel' },
];
function HeroSlider() {
  const [active, setActive] = useState(0);
  if (!demo) return <div className="hero-placeholder">AUCTION IMAGES</div>;
  const move = (step: number) => setActive(current => (current + step + heroSlides.length) % heroSlides.length);
  const slide = heroSlides[active];
  return <section className="hero-slider" aria-label="Auction images" aria-roledescription="carousel"><Link to={lotPath('spring-collection', slide.lotId)} aria-label={`View lot: ${slide.caption}`}><img src={slide.src} alt={slide.alt}/></Link><div className="hero-slider-caption"><span>{slide.caption}</span><span aria-live="polite">{String(active + 1).padStart(2, '0')} / {String(heroSlides.length).padStart(2, '0')}</span></div><div className="hero-slider-controls"><button type="button" onClick={() => move(-1)} aria-label="Previous media">←</button><button type="button" onClick={() => move(1)} aria-label="Next media">→</button></div></section>;
}
function Catalogue() { const [tab, setTab] = useState(0); const state = useLoad<PublicCatalogueState>('catalogue', () => loadPublicCatalogueState(config, fetcher)); if (!state || !['ready','empty'].includes(state.status)) return <Status status={state?.status || 'loading'} label="auctions"/>; const now = Date.now(); const auctions = state.auctions.filter(a => tab === 0 ? Date.parse(a.biddingOpensAt) <= now && Date.parse(a.biddingClosesAt) > now : tab === 1 ? Date.parse(a.biddingOpensAt) > now : Date.parse(a.biddingClosesAt) <= now); return <><section className="hero wrap"><div><p className="eyebrow"><span className="dot"/> FEATURED AUCTION</p><h1>{state.auctions[0]?.title || 'Discover our upcoming auctions'}<span className="period">.</span></h1><p className="hero-copy">{state.auctions[0]?.description || 'Explore our catalogue for upcoming collections.'}</p>{state.auctions[0] && <Link className="button" to={auctionPath(state.auctions[0].auctionId)}>View auction info <span>↗</span></Link>}</div><HeroSlider/></section><section className="section wrap" id="auctions"><div className="section-heading"><div><p className="eyebrow">THE GOOD STUFF</p><h2>Explore auctions<span className="period">.</span></h2></div><p>Curated collections, ready to be discovered.</p></div><div className="auction-tabs" role="tablist" aria-label="Auction periods">{['Current Auction', 'Upcoming Auctions', 'Past Auctions'].map((label, index) => <button key={label} type="button" role="tab" id={`auction-tab-${index}`} aria-selected={tab === index} aria-controls="auction-panel" tabIndex={tab === index ? 0 : -1} onClick={() => setTab(index)} onKeyDown={event => { let next: number; if (event.key === 'ArrowRight') next = (index + 1) % 3; else if (event.key === 'ArrowLeft') next = (index + 2) % 3; else if (event.key === 'Home') next = 0; else if (event.key === 'End') next = 2; else return; event.preventDefault(); setTab(next); document.getElementById(`auction-tab-${next}`)?.focus(); }}>{label}</button>)}</div><div id="auction-panel" role="tabpanel" aria-labelledby={`auction-tab-${tab}`} tabIndex={0}>{auctions.length === 0 ? <div className="empty">{['No current auctions are available right now.', 'No upcoming auctions are available right now.', 'No past auctions are available right now.'][tab]}</div> : <div className="auction-list">{auctions.map((a) => <Link className="auction-card" key={a.auctionId} to={auctionPath(a.auctionId)}><div className="auction-art"><span>✳</span><div className="art-label">A COLLECTION<br/>OF GOOD THINGS</div></div><div className="auction-copy"><p className="eyebrow">{state.tenant?.publicDisplayName} <span> / ONLINE AUCTION</span></p><h3>{a.title}</h3><p>{a.description}</p><div className="card-bottom"><span>Closes {date(a.biddingClosesAt, a.timezone)}</span><strong>View auction info ↗</strong></div></div></Link>)}</div>}</div></section><section className="how-it-works wrap" id="how-it-works"><div><p className="eyebrow">NEW TO AUCTIONS?</p><h2>How it works<span className="period">.</span></h2><p>From discovering a favourite to bringing it home, here is what to expect.</p></div><div className="how-steps"><article><span>01</span><h3>Find something special</h3><p>Explore auctions and take a closer look at the lots that catch your eye.</p></article><article><span>02</span><h3>Register to bid</h3><p>Create an account, review the auction terms, and complete any registration requirements.</p></article><article><span>03</span><h3>Bid and take it home</h3><p>Place your bids, then follow the auctioneer’s payment and collection instructions if you win.</p></article></div></section></>; }
const demoLotImages: Record<string, string> = { 'oak-chair': oakChairImage, 'ceramic-vessel': ceramicVesselImage, 'landscape-study': landscapeImage, 'brass-lamp': brassLampImage, 'walnut-table': lotImage0, 'botanical-print': lotImage1, 'blue-glass-bowl': lotImage2, 'wool-rug': lotImage3, 'mantel-clock': lotImage4, 'brass-candlesticks': lotImage5, 'leather-suitcase': lotImage6, 'wooden-horse': lotImage7 };
type LotNavigation = { auctionId: string; ids: string[]; query: string; category: string; lotType?: string; sort: string; page: number };
function LotCard({ lot, currency, navigation }: { lot: PublicLot; currency: string; navigation?: LotNavigation }) { return <Link className="lot-card" to={lotPath(lot.auctionId,lot.lotId)} state={navigation ? { navigation } : undefined}><div className={`lot-art art-${Number(lot.lotNumber) % 4}`}><span className="lot-no">LOT {lot.lotNumber}</span>{demo && demoLotImages[lot.lotId] ? <img src={demoLotImages[lot.lotId]} alt="" loading="lazy"/> : <span className="art-symbol" aria-hidden="true">{['◒','◓','◍','◡'][Number(lot.lotNumber) % 4]}</span>}<span className="art-arrow">↗</span></div><div className="lot-meta"><span>{lot.category || 'COLLECTIBLE'}</span><span>LOT {lot.lotNumber}</span></div><h3>{lot.title}</h3><p>{lot.currentBidAmount ? 'Current bid' : 'Opening bid'} <strong>{money(lot.currentBidAmount || lot.openingBidAmount,currency)}</strong></p></Link>; }
function AuctionInformation() {
  const [selected, setSelected] = useState(0);
  const sections = [
    { title: 'Auction details', heading: 'Getting ready to bid', text: demo ? 'Register for the auction and complete any required approval or deposit before bidding. Lots may close at different times and bidding near closing may extend a lot’s closing time.' : 'Registration and bidding requirements have not been provided here. Contact the auctioneer for details.' },
    { title: 'Fees & payment', heading: 'Plan for your purchase', text: demo ? 'Contact the auctioneer for fees, payment methods and deadlines.' : 'Fees, accepted payment methods and deadlines have not been provided here. Contact the auctioneer for details.' },
    { title: 'Viewing & collection', heading: 'See and collect your items', text: demo ? 'Contact the auctioneer for viewing, collection and shipping details.' : 'Viewing, collection and shipping details have not been provided here. Contact the auctioneer for details.' },
    { title: 'Terms & conditions', heading: 'Before you bid', text: demo ? 'Review the auction terms for conditions, payment and collection obligations before registering.' : 'Auction terms have not been provided here. Contact the auctioneer for details.' },
    { title: 'Contact', heading: 'Questions about the auction?', text: demo ? 'Contact the auctioneer for questions about lots, registration, payment or pickup.' : 'Auctioneer contact details have not been provided here.' },
  ];
  return <section className="auction-information" aria-labelledby="info-title"><div className="info-heading"><p className="eyebrow">PLAN YOUR PARTICIPATION</p><h2 id="info-title">Good to know<span className="period">.</span></h2><p>Contact the auctioneer for participation and sale details.</p></div><div className="information-content"><div className="desktop-information"><div className="information-tabs" role="tablist" aria-label="Auction information">{sections.map((section, index) => <button key={section.title} id={`info-tab-${index}`} role="tab" type="button" aria-selected={selected === index} aria-controls={`info-panel-${index}`} tabIndex={selected === index ? 0 : -1} onClick={() => setSelected(index)} onKeyDown={event => { let next: number; if (event.key === 'ArrowRight') next = (index + 1) % sections.length; else if (event.key === 'ArrowLeft') next = (index + sections.length - 1) % sections.length; else if (event.key === 'Home') next = 0; else if (event.key === 'End') next = sections.length - 1; else return; event.preventDefault(); setSelected(next); document.getElementById(`info-tab-${next}`)?.focus(); }}>{section.title}</button>)}</div>{sections.map((section, index) => <div key={section.title} role="tabpanel" id={`info-panel-${index}`} aria-labelledby={`info-tab-${index}`} hidden={selected !== index} tabIndex={0} className="information-panel"><h3>{section.heading}</h3><p>{section.text}</p></div>)}</div><div className="mobile-information">{sections.map((section, index) => <details key={section.title} open={index === 0 ? true : undefined}><summary>{section.title}</summary><div className="information-panel"><h3>{section.heading}</h3><p>{section.text}</p></div></details>)}</div></div></section>;
}
function Auction({ signedIn, registered }: { signedIn: boolean; registered: boolean }) {
  const { auctionId = '' } = useParams();
  const state = useLoad<PublicAuctionDetailState>(auctionId, () => loadPublicAuctionDetailState(config, auctionId, fetcher));
  if (!state || !['ready','empty'].includes(state.status) || !state.auction) return <Status status={state?.status || 'loading'} label="auction"/>;
  const a = state.auction;
  return <div className="wrap"><div className="breadcrumbs"><Link to="/">All auctions</Link><span>/</span>{a.title}</div>
    <section className="auction-intro"><div><p className="eyebrow">{state.tenant?.publicDisplayName} / ONLINE AUCTION</p><h1>{a.title}<span className="period">.</span></h1><p>{a.description}</p><div className="participation"><Link className="button" to={`${auctionPath(auctionId)}/lots`}>View lots</Link>{demo ? <Link className="button" to={registered ? "/my-auctions" : `${auctionPath(auctionId)}/register`}>{registered ? "View registration" : "Register for this auction"}</Link> : <button className="button" disabled>Register for this auction</button>}<p>{demo ? (signedIn ? "Review the registration requirements before continuing." : "Sign in to continue registration.") : "Auction registration and bidding are currently unavailable."}</p></div></div><div className="auction-facts"><div><span>BIDDING OPENS</span><strong>{date(a.biddingOpensAt,a.timezone)}</strong></div><div><span>AUCTION CLOSES</span><strong>{date(a.biddingClosesAt,a.timezone)}</strong></div><small>Times shown in {a.timezone}. Individual lot closing times may differ.</small></div></section>
    <AuctionInformation/>
  </div>;
}
function AuctionLots({ bids }: { bids: Record<string, DemoBid> }) {
  const { auctionId = '' } = useParams();
  const state = useLoad<PublicAuctionDetailState>(auctionId, () => loadPublicAuctionDetailState(config, auctionId, fetcher));
  const location = useLocation();
  const saved = (location.state as { navigation?: LotNavigation } | null)?.navigation;
  const initial = saved?.auctionId === auctionId ? saved : undefined;
  const [query, setQuery] = useState(initial?.query || '');
  const [category, setCategory] = useState(initial?.category || 'All categories');
  const [lotType, setLotType] = useState(initial?.lotType || 'all');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const [sort, setSort] = useState(initial?.sort || 'number');
  const [page, setPage] = useState(initial?.page || 1);
  if (!state || !['ready','empty'].includes(state.status) || !state.auction) return <Status status={state?.status || 'loading'} label="auction"/>;
  const a = state.auction;
  const categories = [...new Set(state.lots.map(lot => lot.category).filter((value): value is string => !!value))].sort();
  const lots = state.lots.filter(lot => (lotType === 'all' || (Number.isFinite(Date.parse(lot.effectiveCloseAt)) && (lotType === 'closed' ? Date.parse(lot.effectiveCloseAt) <= now : Date.parse(lot.effectiveCloseAt) > now))) && (category === 'All categories' || lot.category === category) && `${lot.lotNumber} ${lot.title} ${lot.category || ''}`.toLowerCase().includes(query.trim().toLowerCase())).sort((left, right) => sort === 'closing' ? left.effectiveCloseAt.localeCompare(right.effectiveCloseAt) : sort === 'title' ? left.title.localeCompare(right.title) : left.lotNumber.localeCompare(right.lotNumber, undefined, { numeric: true }));
  const pageCount = Math.max(1, Math.ceil(lots.length / 8));
  const currentPage = Math.min(page, pageCount);
  const pageLots = lots.slice((currentPage - 1) * 8, currentPage * 8);
  const pageNumbers = Array.from(new Set([1, currentPage - 1, currentPage, currentPage + 1, pageCount])).filter(number => number >= 1 && number <= pageCount).sort((a, b) => a - b);
  const changePage = (next: number) => { setPage(next); document.getElementById('auction-lots')?.scrollIntoView(); };
  return <div className="wrap"><div className="breadcrumbs"><Link to="/">All auctions</Link><span>/</span><Link to={auctionPath(auctionId)}>{a.title}</Link><span>/</span>Lots</div>
    <section className="section lots-section" id="auction-lots"><div className="section-heading"><div><p className="eyebrow">TAKE A CLOSER LOOK</p><h2>Lots in this auction<span className="period">.</span></h2></div><p>{state.lots.length} {state.lots.length === 1 ? 'lot' : 'lots'} to explore</p></div><div className="catalogue-controls"><label>Search lots<input type="search" placeholder="Search by keyword or lot number" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }}/></label><label>Category<select value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}><option>All categories</option>{categories.map(item => <option key={item}>{item}</option>)}</select></label><label>Lot type<select value={lotType} onChange={event => { setLotType(event.target.value); setPage(1); }}><option value="all">All lots</option><option value="open">Open lots</option><option value="closed">Closed lots</option></select></label><label>Sort by<select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}><option value="number">Lot number</option><option value="closing">Closing time</option><option value="title">Title</option></select></label></div><p className="results-count" aria-live="polite">Showing {lots.length ? (currentPage - 1) * 8 + 1 : 0}–{Math.min(currentPage * 8, lots.length)} of {lots.length} lots</p>{lots.length ? <div className="lot-grid">{pageLots.map(lot => <div key={lot.lotId}><LotCard lot={bids[lot.lotId] ? { ...lot, currentBidAmount: (bids[lot.lotId].currentCents / 100).toFixed(2) } : lot} currency={a.currency} navigation={{ auctionId, ids: lots.map(item => item.lotId), query, category, lotType, sort, page: currentPage }}/><p className="lot-closes">{Date.parse(lot.effectiveCloseAt) <= now ? 'Closed' : 'Closes'} {date(lot.effectiveCloseAt, a.timezone)}</p></div>)}</div> : <div className="empty">{state.lots.length ? 'No lots match your search or filters.' : 'No published lots are available yet.'}</div>}{pageCount > 1 && <nav className="lot-pagination" aria-label="Lot pages"><button type="button" disabled={currentPage === 1} onClick={() => changePage(currentPage - 1)}>Previous</button>{pageNumbers.map((number, index) => <span key={number}>{index > 0 && number > pageNumbers[index - 1] + 1 && <span className="pagination-ellipsis" aria-hidden="true">…</span>}<button type="button" aria-label={`Page ${number}`} aria-current={currentPage === number ? 'page' : undefined} onClick={() => changePage(number)}>{number}</button></span>)}<button type="button" disabled={currentPage === pageCount} onClick={() => changePage(currentPage + 1)}>Next</button></nav>}</section></div>;
}
function LotGallery({ lot }: { lot: PublicLot }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const photos = demoLotImages[lot.lotId] ? [{ src: demoLotImages[lot.lotId], alt: lot.title }] : heroSlides;
  const media = [...photos.map(photo => ({ ...photo, type: 'image' as const })), ...(lot.lotId === 'ceramic-vessel' ? [{ src: lotVideo, alt: 'Sample lot video', type: 'video' as const }] : [])];
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
      if (event.target instanceof HTMLVideoElement) return;
      if (event.key === 'ArrowRight') setActive(current => (current + 1) % media.length);
      if (event.key === 'ArrowLeft') setActive(current => (current + media.length - 1) % media.length);
      if (event.key === 'Tab') {
        const controls = Array.from(document.querySelectorAll<HTMLElement>('.gallery-dialog button, .gallery-dialog video[controls]'));
        if (!controls.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, media.length]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const move = (step: number) => setActive(current => (current + step + media.length) % media.length);
  if (!demo) return <div className={`detail-art art-${Number(lot.lotNumber) % 4}`}><span>LOT {lot.lotNumber}</span><b aria-hidden="true">{['◒','◓','◍','◡'][Number(lot.lotNumber) % 4]}</b><small>LOT IMAGES NOT AVAILABLE</small></div>;
  return <><button type="button" ref={trigger} className="lot-gallery-trigger" onClick={() => setOpen(true)} aria-label="Open media gallery"><img src={media[0].src} alt={media[0].alt}/><span>LOT {lot.lotNumber}</span><strong>View gallery ↗</strong></button>{open && <div className="gallery-overlay" onClick={event => { if (event.target === event.currentTarget) close(); }}><div className="gallery-dialog" role="dialog" aria-modal="true" aria-label={`Media gallery for ${lot.title}`}><div className="gallery-top"><span>LOT {lot.lotNumber}</span><button ref={closeButton} type="button" onClick={close} aria-label="Close gallery">×</button></div><div className="gallery-image">{media[active].type === 'video' ? <video key={media[active].src} src={media[active].src} controls playsInline preload="metadata" aria-label={media[active].alt}/> : <img src={media[active].src} alt={media[active].alt}/>}</div><div className="gallery-thumbnails" aria-label="Choose gallery media">{media.map((item, index) => <button key={item.src} type="button" className="gallery-thumbnail" onClick={() => setActive(index)} aria-label={`${item.type === 'video' ? 'Video' : 'Image'} ${index + 1}: ${item.alt}`} aria-pressed={active === index}>{item.type === 'video' ? <><video src={`${item.src}#t=0.1`} muted preload="metadata" playsInline aria-hidden="true"/><span aria-hidden="true">▶</span></> : <img src={item.src} alt=""/>}</button>)}</div><div className="gallery-bottom"><p aria-live="polite">{media[active].type === 'video' ? 'Video' : 'Image'} {active + 1} of {media.length}</p><div><button type="button" onClick={() => move(-1)} aria-label="Previous media">←</button><button type="button" onClick={() => move(1)} aria-label="Next media">→</button></div></div></div></div>}</>;
}
function LotInformation({ lot }: { lot: PublicLot }) {
  const [selected, setSelected] = useState(0);
  const sections = [
    { title: 'Description', heading: 'About this lot', text: lot.description || 'A detailed description has not been provided.' },
    { title: 'Condition & viewing', heading: 'Inspect before you bid', text: demo ? 'Contact the auctioneer for condition details and inspection appointments.' : 'A condition report and viewing details have not been provided here. Contact the auctioneer for details.' },
    { title: 'Payment & collection', heading: 'After the auction', text: demo ? 'Contact the auctioneer for payment, collection and shipping details.' : 'Payment, collection and shipping details have not been provided here. Contact the auctioneer for details.' },
    { title: 'Auction terms', heading: 'Before you bid', text: demo ? 'Review the auction terms, fees, payment and collection obligations before bidding.' : 'Auction terms and fee details have not been provided here. Contact the auctioneer for details.' },
    { title: 'Contact', heading: 'Questions about this lot?', text: demo ? 'Contact the auctioneer for information about the lot, viewing or collection.' : 'Auctioneer contact details have not been provided here.' },
  ];
  return <section className="auction-information lot-information" aria-labelledby="lot-info-title"><div className="info-heading"><p className="eyebrow">THE DETAILS</p><h2 id="lot-info-title">About this lot<span className="period">.</span></h2><p>Contact the auctioneer for more information.</p></div><div className="information-content"><div className="desktop-information"><div className="information-tabs" role="tablist" aria-label="Lot information">{sections.map((section, index) => <button key={section.title} id={`lot-info-tab-${index}`} role="tab" type="button" aria-selected={selected === index} aria-controls={`lot-info-panel-${index}`} tabIndex={selected === index ? 0 : -1} onClick={() => setSelected(index)} onKeyDown={event => { let next: number; if (event.key === 'ArrowRight') next = (index + 1) % sections.length; else if (event.key === 'ArrowLeft') next = (index + sections.length - 1) % sections.length; else if (event.key === 'Home') next = 0; else if (event.key === 'End') next = sections.length - 1; else return; event.preventDefault(); setSelected(next); document.getElementById(`lot-info-tab-${next}`)?.focus(); }}>{section.title}</button>)}</div>{sections.map((section, index) => <div key={section.title} role="tabpanel" id={`lot-info-panel-${index}`} aria-labelledby={`lot-info-tab-${index}`} hidden={selected !== index} tabIndex={0} className="information-panel"><h3>{section.heading}</h3><p>{section.text}</p></div>)}</div><div className="mobile-information">{sections.map((section, index) => <details key={section.title} open={index === 0 ? true : undefined}><summary>{section.title}</summary><div className="information-panel"><h3>{section.heading}</h3><p>{section.text}</p></div></details>)}</div></div></section>;
}
type WatchlistItem = { lot: PublicLot; auctionTitle: string; currency: string; timezone: string };
const watchKey = (auctionId: string, lotId: string) => `${auctionId}/${lotId}`;

function ShareLot({ url }: { url: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('fallback');
    }
  };
  return <div className="share-lot"><button className="share-lot-button" type="button" onClick={() => void copy()}><span aria-hidden="true">↗</span> Share lot</button><span className="share-lot-status" role="status">{status === 'copied' ? 'Link copied' : status === 'fallback' ? 'Copy the link below' : ''}</span>{status === 'fallback' && <label className="share-lot-fallback">Lot link<input readOnly value={url} onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()}/></label>}</div>;
}

function Lot({ signedIn, registered, bids, watchlist, onViewed, onWatch, onRemoveWatch, onBid }: { signedIn: boolean; registered: boolean; bids: Record<string, DemoBid>; watchlist: Record<string, WatchlistItem>; onViewed: (item: WatchlistItem) => void; onWatch: (item: WatchlistItem) => void; onRemoveWatch: (key: string) => void; onBid: (id: string, bid: DemoBid) => void }) {
  const { auctionId = '', lotId = '' } = useParams();
  const location = useLocation();
  const navigation = (location.state as { navigation?: LotNavigation } | null)?.navigation;
  const activeNavigation = navigation?.auctionId === auctionId && navigation.ids.includes(lotId) ? navigation : undefined;
  const [state, setState] = useState<PublicLotDetailState>();
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshRef = useRef<ReturnType<typeof createLotRefresh> | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setState(undefined);
    setStale(false);
    setRefreshing(true);
    const controller = createLotRefresh(
      () => loadPublicLotDetailState(config, auctionId, lotId, fetcher),
      value => {
        setRefreshing(false);
        setState(previous => value.status === 'ready' || !previous || previous.status !== 'ready' ? value : previous);
        setStale(value.status !== 'ready');
      },
    );
    refreshRef.current = controller;
    void controller.refresh();
    return () => { controller.dispose(); refreshRef.current = null; };
  }, [auctionId, lotId]);
  const refresh = () => { setRefreshing(true); void refreshRef.current?.refresh(); };
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const [maximum, setMaximum] = useState('');
  const [error, setError] = useState('');
  const [bidMode, setBidMode] = useState<'bid' | 'auto' | null>(null);
  const [notifyOutbid, setNotifyOutbid] = useState(true);
  useEffect(() => { setMaximum(''); setError(''); setBidMode(null); }, [lotId]);
  useEffect(() => { if (state?.status === 'ready' && state.lot && state.auction) onViewed({ lot: state.lot, auctionTitle: state.auction.title, currency: state.auction.currency, timezone: state.auction.timezone }); }, [state?.lot?.lotId, state?.auction?.auctionId]);
  if (!state || state.status !== 'ready' || !state.auction || !state.lot || (state.lot.lotId !== lotId || state.auction.auctionId !== auctionId)) return <><Status status={refreshing ? 'loading' : state?.status || 'loading'} label="lot"/>{!refreshing && <div className="wrap"><button type="button" onClick={refresh}>Try again</button></div>}</>;
  const {lot, auction} = state;
  const position = activeNavigation?.ids.indexOf(lotId) ?? -1;
  const previousId = position > 0 ? activeNavigation?.ids[position - 1] : undefined;
  const nextId = position >= 0 ? activeNavigation?.ids[position + 1] : undefined;
  const listNavigation = activeNavigation ? { ...activeNavigation, page: Math.floor(position / 8) + 1 } : undefined;
  const bid = bids[lotId];
  const key = watchKey(auctionId, lotId);
  const watched = Boolean(watchlist[key]);
  const watchItem = { lot, auctionTitle: auction.title, currency: auction.currency, timezone: auction.timezone };
  const incrementCents = parseDemoAmount(lot.minimumBidIncrement) || 100;
  const initialCents = parseDemoAmount(lot.nextRequiredBid) || parseDemoAmount(lot.openingBidAmount) || 100;
  const minimumCents = bid ? bid.currentCents + incrementCents : initialCents;
  const remainingSeconds = Math.max(0, Math.ceil((Date.parse(lot.effectiveCloseAt) - now) / 1000));
  const hasCloseTime = Number.isFinite(remainingSeconds);
  const finalizing = hasCloseTime && remainingSeconds === 0;
  const days = Math.floor(remainingSeconds / 86400);
  const hours = Math.floor(remainingSeconds % 86400 / 3600);
  const minutes = Math.floor(remainingSeconds % 3600 / 60);
  const seconds = remainingSeconds % 60;
  const countdown = days ? `${days}d ${hours}h ${minutes}m` : hours ? `${hours}h ${minutes}m` : `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
  const currentAmount = bid ? (bid.currentCents / 100).toFixed(2) : lot.currentBidAmount || lot.openingBidAmount;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (Date.now() >= Date.parse(lot.effectiveCloseAt)) return;
    const amount = parseDemoAmount(maximum);
    const requiredCents = bidMode === 'auto' && bid?.leading ? Math.max(minimumCents, bid.maximumCents + 1) : minimumCents;
    if (amount === null || amount < requiredCents) { setError(`Enter ${bidMode === 'auto' ? 'a maximum' : 'a bid'} of at least ${money((requiredCents / 100).toFixed(2), auction.currency)}.`); return; }
    const next = bidMode === 'auto' && bid?.leading ? { ...bid, maximumCents: amount } : placeDemoBid(bidMode === 'bid' ? amount : minimumCents, amount);
    if (next) { onBid(lotId, next); onWatch(watchItem); setMaximum(''); setError(''); setBidMode(null); }
  };
  return <div className="wrap"><div className="breadcrumbs"><Link to="/">All auctions</Link><span>/</span><Link to={auctionPath(auctionId)}>{auction.title}</Link><span>/</span>Lot {lot.lotNumber}</div><nav className="lot-navigation" aria-label="Lot navigation">{previousId ? <Link to={lotPath(auctionId, previousId)} state={{ navigation: activeNavigation }}>← Previous lot</Link> : <span>← Previous lot</span>}{activeNavigation && <small>{position + 1} of {activeNavigation.ids.length} lots in {activeNavigation.category === 'All categories' ? 'All' : activeNavigation.category}</small>}{nextId ? <Link to={lotPath(auctionId, nextId)} state={{ navigation: activeNavigation }}>Next lot →</Link> : <span>Next lot →</span>}</nav><section className="lot-detail"><LotGallery key={lotId} lot={lot}/><div className="detail-copy"><p className="eyebrow">LOT {lot.lotNumber} / {lot.category || 'COLLECTIBLE'}</p><h1>{lot.title}<span className="period">.</span></h1><p className="detail-description">{lot.description || 'Explore this lot in the collection.'}</p>{signedIn ? <button className="watch-toggle" type="button" aria-pressed={watched} onClick={() => watched ? onRemoveWatch(key) : onWatch(watchItem)}><span aria-hidden="true">{watched ? '♥' : '♡'}</span>{watched ? 'Remove from watchlist' : 'Add to watchlist'}</button> : <Link className="watch-toggle" to="/login" state={{ returnTo: lotPath(auctionId, lotId) }}><span aria-hidden="true">♡</span>Log in to add to watchlist</Link>}<ShareLot key={`${auctionId}/${lotId}`} url={new URL(lotPath(auctionId, lotId), window.location.origin).href}/><div className="bid-panel"><div className="lot-refresh"><button type="button" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh lot'}</button><p role="status">{stale ? 'Refresh failed. This information may be out of date. Try again.' : demo ? 'Sample data. Refresh to reload.' : 'Lot information does not update automatically. Refresh to check for changes.'}</p></div><div><span>{bid || lot.currentBidAmount ? 'CURRENT BID' : 'OPENING BID'}</span><strong>{money(currentAmount, auction.currency)}</strong></div><div><span>{finalizing ? 'STATUS' : 'CLOSES IN'}</span><strong>{!hasCloseTime ? 'Unavailable' : finalizing ? 'Finalizing' : countdown}</strong><small>{date(lot.effectiveCloseAt, auction.timezone)} · {auction.timezone}</small></div><div className="lot-register">{!finalizing && hasCloseTime && <p className="next-bid-amount">Next bid <strong>{money((minimumCents / 100).toFixed(2), auction.currency)}</strong></p>}{!demo ? <p>Registration and bidding are currently unavailable.</p> : finalizing ? <p>Bidding has closed. The outcome is being finalized.</p> : !signedIn || !registered ? <><Link className="button" to={`${auctionPath(auctionId)}/register`}>Register to bid ↗</Link><p>Sign in and register for this auction to try bidding.</p></> : <><p>Demo bidding only. No real bids are placed. Bids reset when you refresh or sign out.</p>{bid && <p role="status"><strong>{bid.leading ? 'You are leading' : 'You have been outbid'}</strong> · Your maximum: {money((bid.maximumCents / 100).toFixed(2), auction.currency)}</p>}<div className="demo-bid-actions"><button className="button" type="button" aria-expanded={bidMode === 'bid'} aria-controls="demo-bid-form" onClick={() => { setBidMode(mode => mode === 'bid' ? null : 'bid'); setMaximum(''); setError(''); }}>Bid ↗</button><button className="button demo-auto-bid" type="button" aria-expanded={bidMode === 'auto'} aria-controls="demo-bid-form" onClick={() => { setBidMode(mode => mode === 'auto' ? null : 'auto'); setMaximum(''); setError(''); }}>Auto bid</button></div>{bidMode && <form id="demo-bid-form" className="demo-bid-form" onSubmit={submit}><label htmlFor="bid-amount">{bidMode === 'auto' ? 'Your maximum bid' : 'Your bid'} ({auction.currency})</label><input id="bid-amount" inputMode="decimal" required placeholder={(minimumCents / 100).toFixed(2)} value={maximum} onChange={event => setMaximum(event.target.value)}/><small>Minimum {money((minimumCents / 100).toFixed(2), auction.currency)}.{bidMode === 'auto' && ' The demo bids only as much as needed, up to your maximum.'}</small>{error && <p className="demo-bid-error" role="alert">{error}</p>}{bidMode === 'bid' && <label className="outbid-notification"><input type="checkbox" checked={notifyOutbid} onChange={event => setNotifyOutbid(event.target.checked)}/> <span>Notify me when I’m outbid</span></label>}<button className="button" type="submit">{bidMode === 'bid' ? 'Place bid' : bid?.leading ? 'Update maximum' : 'Set auto bid'} ↗</button></form>}{bid?.leading && <button className="demo-compete" type="button" onClick={() => onBid(lotId, simulateDemoCompetingBid(bid, incrementCents))}>Simulate a competing bid</button>}</>}</div></div><Link className="text-link" to={`${auctionPath(auctionId)}/lots`} state={listNavigation ? { navigation: listNavigation } : undefined}>← Back to lots</Link></div></section><LotInformation lot={lot}/></div>;
}
function AuthPage({ signup, onSignIn, onSyntheticSignIn }: { signup: boolean; onSignIn: () => void; onSyntheticSignIn: (token: string, name: string) => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [syntheticToken, setSyntheticToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setError(''); setPassword(''); }, [signup]);
  const returnTo = typeof location.state?.returnTo === 'string' && /^\/auctions\/[^/]+\/register$/.test(location.state.returnTo) ? location.state.returnTo : '/account';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const success = signup ? createDemoBidder(window.localStorage, email, password) : checkDemoBidder(window.localStorage, email, password);
      if (!success) { setError(signup ? 'A demo account with this email already exists.' : 'Email or password is incorrect.'); return; }
      onSignIn(); navigate(returnTo);
    } catch { setError('Browser storage is unavailable or contains invalid demo account data.'); }
  };
  const submitSynthetic = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); try { const { profile } = await loadBidderProfile(config, syntheticToken); onSyntheticSignIn(syntheticToken, `${profile.firstName} ${profile.lastName}`); setSyntheticToken(''); navigate('/account'); } catch { setError('Unable to load synthetic bidder profile.'); } };
  return <section className="auth-wrap wrap"><div className="auth-intro"><p className="eyebrow">YOUR NEXT GREAT FIND AWAITS</p><h1>{signup ? 'Join the discovery' : 'Welcome back'}<span className="period">.</span></h1><p>Explore thoughtful collections and find something with a story to tell.</p></div><div className="auth-card"><p className="eyebrow">BIDDER ACCOUNT</p><h2>{signup ? 'Create an account' : 'Log in'}</h2>{localSynthetic && !signup ? <form className="auth-form" onSubmit={submitSynthetic}><p>Local synthetic session only. This does not use Cognito.</p><label>Local synthetic bidder bearer token<input type="password" autoComplete="off" required value={syntheticToken} onChange={event => setSyntheticToken(event.target.value)}/></label>{error && <p role="alert">{error}</p>}<button className="button" type="submit">Load synthetic bidder profile</button></form> : localDemoAccounts ? <><form className="auth-form" onSubmit={submit}><label>Email<input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)}/></label><label>Password<input type="password" autoComplete={signup ? 'new-password' : 'current-password'} required value={password} onChange={event => setPassword(event.target.value)}/></label>{error && <p className="auth-error" role="alert">{error}</p>}<button className="button auth-submit" type="submit">{signup ? 'Create account' : 'Log in'} <span>↗</span></button></form></> : <p>Bidder sign-in is currently unavailable.</p>}<p className="auth-switch">{signup ? 'Already have an account?' : 'New around here?'} <Link className="text-link" to={signup ? '/login' : '/signup'} state={{ returnTo }}>{signup ? 'Log in' : 'Sign up'}</Link></p></div></section>;
}
type WatchTab = 'all' | 'leading' | 'outbid' | 'won' | 'not-won';
const watchTabs: { id: WatchTab; label: string; empty: string }[] = [
  { id: 'all', label: 'All', empty: 'Add a lot to your watchlist to find it here. Lots you bid on will appear here too.' },
  { id: 'leading', label: 'Leading', empty: 'Lots where you currently have the leading bid will appear here.' },
  { id: 'outbid', label: 'Outbid', empty: 'Lots where another bidder is leading will appear here.' },
  { id: 'won', label: 'Won', empty: 'Lots you have won will appear here once their outcomes are confirmed.' },
  { id: 'not-won', label: 'Not won', empty: 'Lots you bid on but did not win will appear here once their outcomes are confirmed.' },
];
function Watchlist({ watchlist, bids, onRemoveWatch }: { watchlist: Record<string, WatchlistItem>; bids: Record<string, DemoBid>; onRemoveWatch: (key: string) => void }) {
  const [tab, setTab] = useState<WatchTab>('all');
  const [sort, setSort] = useState('closing');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const items = Object.entries(watchlist);
  // The catalogue does not provide confirmed outcomes. Elapsed lots remain finalizing.
  const category = (item: WatchlistItem): WatchTab | 'watching' | 'finalizing' => {
    if (Date.parse(item.lot.effectiveCloseAt) <= now) return 'finalizing';
    const bid = bids[item.lot.lotId];
    return bid ? (bid.leading ? 'leading' : 'outbid') : 'watching';
  };
  const visible = items.filter(([, item]) => tab === 'all' || category(item) === tab).sort((a, b) => sort === 'title' ? a[1].lot.title.localeCompare(b[1].lot.title) : Date.parse(a[1].lot.effectiveCloseAt) - Date.parse(b[1].lot.effectiveCloseAt));
  const selected = watchTabs.find(item => item.id === tab)!;
  return <section className="watchlist" aria-labelledby="watchlist-heading"><div className="watchlist-heading"><div><p className="eyebrow">YOUR SAVED LOTS</p><h2 id="watchlist-heading">My watchlist<span className="period">.</span></h2><p>Keep an eye on the lots that caught your attention.</p></div><span>{items.length} {items.length === 1 ? 'lot' : 'lots'}</span></div><div className="watchlist-controls"><div className="watchlist-tabs" role="group" aria-label="Filter watchlist">{watchTabs.map(item => <button type="button" key={item.id} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label} <span>{item.id === 'all' ? items.length : items.filter(([, entry]) => category(entry) === item.id).length}</span></button>)}</div><label>Sort by <select value={sort} onChange={event => setSort(event.target.value)}><option value="closing">Closing soonest</option><option value="title">Title A–Z</option></select></label></div><div aria-live="polite">{visible.length ? <div className="watchlist-grid">{visible.map(([key, item]) => { const bid = bids[item.lot.lotId]; const status = category(item); return <article className="watchlist-card" key={key}><LotCard lot={bid ? { ...item.lot, currentBidAmount: (bid.currentCents / 100).toFixed(2) } : item.lot} currency={item.currency}/><p className="watchlist-auction">{item.auctionTitle}<br/>{status === 'finalizing' ? 'Closed' : 'Closes'} {date(item.lot.effectiveCloseAt, item.timezone)} · {item.timezone}</p><p className={`watchlist-status status-${status}`}>{status === 'leading' ? 'You are leading' : status === 'outbid' ? 'You have been outbid' : status === 'finalizing' ? 'Finalizing' : 'Watching'}</p>{status === 'outbid' && <Link className="watchlist-action" to={lotPath(item.lot.auctionId, item.lot.lotId)}>Place another bid ↗</Link>}<button className="watchlist-remove" type="button" aria-label={`Remove ${item.lot.title} from watchlist`} onClick={() => onRemoveWatch(key)}>Remove from watchlist</button></article>; })}</div> : <div className="watchlist-empty"><span aria-hidden="true">♡</span><h3>{tab === 'all' ? 'Save the lots you love' : `No ${selected.label.toLowerCase()} lots yet`}</h3><p>{selected.empty}</p>{tab === 'all' && <Link className="button" to="/">Explore auctions <span>↗</span></Link>}</div>}</div></section>;
}
function Account({ syntheticName, signedIn, watchlist, recent, bids, onRemoveWatch }: { syntheticName: string; signedIn: boolean; watchlist: Record<string, WatchlistItem>; recent: WatchlistItem[]; bids: Record<string, DemoBid>; onRemoveWatch: (key: string) => void }) {
  if (syntheticName) return <section className="account-page wrap"><h1>Local synthetic session</h1><p>Bidder profile: {syntheticName}</p><p>Registration and bidding are unavailable.</p></section>;
  return <section className="account-page wrap"><p className="eyebrow">BIDDER ACCOUNT</p>{signedIn ? <><h1>Welcome, bidder<span className="period">.</span></h1>{!demo && <p>Local synthetic session. Registration and bidding are unavailable.</p>}<p className="account-lead">Keep track of your auctions and the lots you love.</p><Watchlist watchlist={watchlist} bids={bids} onRemoveWatch={onRemoveWatch}/><section className="recent-lots" aria-labelledby="recent-heading"><div className="watchlist-heading"><div><p className="eyebrow">PICK UP WHERE YOU LEFT OFF</p><h2 id="recent-heading">Recently viewed<span className="period">.</span></h2><p>Return to the lots you have explored.</p></div></div>{recent.length ? <div className="watchlist-grid">{recent.map(item => { const bid = bids[item.lot.lotId]; return <article key={watchKey(item.lot.auctionId, item.lot.lotId)}><LotCard lot={bid ? { ...item.lot, currentBidAmount: (bid.currentCents / 100).toFixed(2) } : item.lot} currency={item.currency}/><p className="watchlist-auction">{item.auctionTitle}</p></article>; })}</div> : <div className="watchlist-empty"><h3>Find something worth another look</h3><p>Lots you view will appear here.</p><Link className="button" to="/">Explore auctions <span>↗</span></Link></div>}</section></> : <><h1>Your account<span className="period">.</span></h1><p className="account-lead">You are signed out. Log in or browse the catalogue.</p><Link className="button" to="/login">Log in <span>↗</span></Link> <Link className="text-link account-secondary" to="/signup">Create an account</Link></>}</section>;
}
function Registration({ signedIn, registered, onRegister }: { signedIn: boolean; registered: boolean; onRegister: () => void }) {
  const { auctionId = '' } = useParams();
  const state = useLoad<PublicAuctionDetailState>(auctionId, () => loadPublicAuctionDetailState(config, auctionId, fetcher));
  const navigate = useNavigate();
  if (!demo) return <Status status="not-found" label="Registration"/>;
  if (!state || !['ready', 'empty'].includes(state.status) || !state.auction) return <Status status={state?.status || 'loading'} label="auction"/>;
  return <section className="registration-page wrap"><div className="breadcrumbs"><Link to={auctionPath(auctionId)}>← {state.auction.title}</Link></div><p className="eyebrow">AUCTION REGISTRATION</p><h1>Get ready to bid<span className="period">.</span></h1><p className="account-lead">Explore the registration steps for {state.auction.title}.</p><Link className="text-link" to="/registration-examples">Preview sample readiness states ↗</Link><div className="registration-grid"><div className="account-card"><h2>Before you begin</h2><ol className="registration-steps"><li><strong>Review the auction terms</strong><p>Review the terms supplied by the auctioneer.</p></li><li><strong>Check approval and deposit requirements</strong><p>Requirements vary by auction.</p></li><li><strong>Get demo approval</strong><p>Demo registration is approved immediately so you can try bidding.</p></li></ol>{!signedIn ? <><p>Sign in to continue.</p><Link className="button" to="/login" state={{ returnTo: `${auctionPath(auctionId)}/register` }}>Log in <span>↗</span></Link></> : registered ? <Link className="button" to="/my-auctions">View status <span>↗</span></Link> : <button type="button" className="button auth-submit" onClick={() => { onRegister(); navigate('/my-auctions'); }}>Submit registration <span>↗</span></button>}</div><aside className="registration-aside"><p className="eyebrow">THE AUCTION</p><h2>{state.auction.title}</h2><p>Closes {date(state.auction.biddingClosesAt, state.auction.timezone)}</p><p>Times shown in {state.auction.timezone}.</p></aside></div></section>;
}
const readinessExamples = [
  { id: 'approval', label: 'Awaiting approval', heading: 'Your registration is being reviewed', description: 'The auctioneer is reviewing your registration. You cannot bid until it is approved and any other requirements are complete.', next: 'No action is needed right now. Check back here for an update, or contact the auctioneer if you have questions.', action: 'View auction' },
  { id: 'deposit', label: 'Deposit required', heading: 'A deposit is needed', description: 'This example auction requires a deposit before you can bid. Your registration is not yet ready.', next: 'Contact the auctioneer for deposit instructions and the amount required. Wait for the auctioneer to confirm your deposit.', action: 'View auction information' },
  { id: 'proof', label: 'Proof required', heading: 'Proof of deposit is needed', description: 'This example registration needs proof of deposit before the auctioneer can review it.', next: 'Follow the auctioneer’s instructions to provide proof securely. This preview does not accept documents.', action: 'View auction information' },
  { id: 'ready', label: 'Ready to bid', heading: 'You are ready to bid', description: 'Your registration and the example auction requirements are complete.', next: 'Explore the lots and choose one to try demo bidding. No real bids will be placed.', action: 'Explore lots' },
] as const;
function ReadinessExamples() {
  const [selected, setSelected] = useState<(typeof readinessExamples)[number]['id']>('approval');
  const example = readinessExamples.find(item => item.id === selected)!;
  return <section className="readiness-page wrap"><div className="breadcrumbs"><Link to="/auctions/spring-collection/register">← Auction registration</Link></div><p className="eyebrow">REGISTRATION READINESS</p><h1>Know where you stand<span className="period">.</span></h1><p className="account-lead">See what each step could look like as you prepare to bid.</p><p className="readiness-notice">Illustrative examples only. These states do not reflect a real registration or change your demo access.</p><div className="readiness-layout"><div><h2 className="readiness-label">Choose an example</h2><div className="readiness-options" aria-label="Readiness examples">{readinessExamples.map(item => <button key={item.id} type="button" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>{item.label}<span aria-hidden="true">↗</span></button>)}</div></div><article className="readiness-card" aria-live="polite"><p className="eyebrow">THE SPRING COLLECTION / SAMPLE STATUS</p><span className={`readiness-badge ${example.id === 'ready' ? 'is-ready' : ''}`}>{example.label}</span><h2>{example.heading}</h2><p>{example.description}</p><div className="readiness-next"><p className="eyebrow">YOUR NEXT STEP</p><p>{example.next}</p></div><Link className="button" to="/auctions/spring-collection">{example.action} <span>↗</span></Link></article></div></section>;
}
function MyAuctions({ signedIn, registered }: { signedIn: boolean; registered: boolean }) {
  return <section className="account-page wrap"><p className="eyebrow">BIDDER ACCOUNT</p><h1>My auctions<span className="period">.</span></h1>{!signedIn ? <><p className="account-lead">Sign in to view your registration activity.</p><Link className="button" to="/login">Log in <span>↗</span></Link></> : registered ? <div className="account-card registration-status"><p className="eyebrow">REGISTRATION</p><h2>The Spring Collection</h2><p><strong>Status: Approved</strong></p><p>You are ready to try demo bidding.</p><p><Link className="text-link" to="/registration-examples">Preview other readiness states ↗</Link></p><Link className="text-link" to="/auctions/spring-collection">View auction ↗</Link></div> : <div className="account-card registration-status"><h2>No registrations yet</h2><p>Explore an auction to register.</p><Link className="button" to="/">Explore auctions <span>↗</span></Link></div>}</section>;
}
function App() { const [syntheticToken, setSyntheticToken] = useState(''); const [syntheticName, setSyntheticName] = useState(''); const [accountPreview, setAccountPreview] = useState(emptyAccountPreview); const [signedIn, setSignedIn] = useState(false); const [registered, setRegistered] = useState(false); const [bids, setBids] = useState<Record<string, DemoBid>>({}); const [watchlist, setWatchlist] = useState<Record<string, WatchlistItem>>({}); const [recent, setRecent] = useState<WatchlistItem[]>([]); const recordView = (item: WatchlistItem) => setRecent(current => [item, ...current.filter(entry => watchKey(entry.lot.auctionId, entry.lot.lotId) !== watchKey(item.lot.auctionId, item.lot.lotId))].slice(0, 8)); const addWatch = (item: WatchlistItem) => setWatchlist(current => ({ ...current, [watchKey(item.lot.auctionId, item.lot.lotId)]: item })); const removeWatch = (key: string) => setWatchlist(current => { const next = { ...current }; delete next[key]; return next; }); const signOut = () => { setSyntheticToken(''); setSyntheticName(''); setSignedIn(false); setAccountPreview(emptyAccountPreview()); setRegistered(false); setBids({}); setWatchlist({}); setRecent([]); }; return <BrowserRouter><Layout signedIn={signedIn || Boolean(syntheticToken)} onSignOut={signOut}><Routes><Route path="/login" element={<AuthPage signup={false} onSignIn={() => setSignedIn(true)} onSyntheticSignIn={(token, name) => { setSyntheticToken(token); setSyntheticName(name); }}/>}/><Route path="/signup" element={<AuthPage signup onSignIn={() => setSignedIn(true)} onSyntheticSignIn={(token, name) => { setSyntheticToken(token); setSyntheticName(name); }}/>}/><Route path="/account" element={<Account syntheticName={syntheticName} signedIn={signedIn || Boolean(syntheticToken)} watchlist={watchlist} recent={recent} bids={bids} onRemoveWatch={removeWatch}/>}/><Route path="/account/details" element={<AccountDetails signedIn={signedIn} demo={demo} account={accountPreview} onSave={setAccountPreview}/>}/><Route path="/my-auctions" element={<MyAuctions signedIn={signedIn} registered={registered}/>}/><Route path="/invoices" element={<InvoiceList signedIn={signedIn} demo={demo}/>}/><Route path="/invoices/:invoiceId" element={<InvoiceDetail signedIn={signedIn} demo={demo}/>}/><Route path="/registration-examples" element={demo ? <ReadinessExamples/> : <Status status="not-found" label="Page"/>}/><Route path="/auctions/:auctionId/register" element={<Registration signedIn={signedIn} registered={registered} onRegister={() => setRegistered(true)}/>}/><Route path="/" element={<Catalogue/>}/><Route path="/auctions/:auctionId" element={<Auction signedIn={signedIn} registered={registered}/>}/><Route path="/auctions/:auctionId/lots" element={<AuctionLots bids={bids}/>}/><Route path="/auctions/:auctionId/lots/:lotId" element={<Lot signedIn={signedIn} registered={registered} bids={bids} watchlist={watchlist} onViewed={recordView} onWatch={addWatch} onRemoveWatch={removeWatch} onBid={(id, bid) => setBids(current => ({ ...current, [id]: bid }))}/>}/><Route path="*" element={<Status status="not-found" label="Page"/>}/></Routes></Layout></BrowserRouter>; }
createRoot(document.getElementById('root')!).render(<App/>);
