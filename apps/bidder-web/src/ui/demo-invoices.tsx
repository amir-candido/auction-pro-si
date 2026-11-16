import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

type SampleInvoice = {
  id: string; auction: string; issued: string; status: 'Available' | 'Voided';
  lines: { number: string; title: string; hammer: number; premium: number; tax: number }[];
};

const invoices: SampleInvoice[] = [
  { id: 'INV-2026-000008', auction: 'The Spring Collection', issued: 'November 10, 2026', status: 'Available', lines: [
    { number: '12', title: 'Walnut side table', hammer: 300, premium: 45, tax: 17.25 },
    { number: '18', title: 'Blue glass bowl', hammer: 200, premium: 30, tax: 11.50 },
  ] },
  { id: 'INV-2026-000003', auction: 'The Autumn Collection', issued: 'October 14, 2026', status: 'Voided', lines: [
    { number: '7', title: 'Vintage brass lamp', hammer: 100, premium: 15, tax: 5.75 },
  ] },
];
const format = (amount: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(amount);
const sum = (invoice: SampleInvoice, field: 'hammer' | 'premium' | 'tax') => invoice.lines.reduce((total, line) => total + line[field], 0);
const total = (invoice: SampleInvoice) => sum(invoice, 'hammer') + sum(invoice, 'premium') + sum(invoice, 'tax');

function Access({ signedIn, demo, children }: { signedIn: boolean; demo: boolean; children: React.ReactNode }) {
  if (!demo) return <section className="account-page wrap"><h1>Invoices</h1><p>Invoice access is not available yet.</p></section>;
  if (!signedIn) return <section className="account-page wrap"><h1>My invoices<span className="period">.</span></h1><p className="account-lead">Sign in to explore the invoice preview.</p><Link className="button" to="/login" state={{ returnTo: '/invoices' }}>Log in ↗</Link></section>;
  return <>{children}</>;
}

export function InvoiceList({ signedIn, demo }: { signedIn: boolean; demo: boolean }) {
  const [view, setView] = useState<'samples' | 'empty'>('samples');
  return <Access signedIn={signedIn} demo={demo}><section className="account-page wrap invoice-page"><div className="breadcrumbs"><Link to="/account">← My account</Link></div><p className="eyebrow">BIDDER ACCOUNT</p><h1>My invoices<span className="period">.</span></h1><p className="account-lead">Find your auction invoices in one place.</p><p className="invoice-notice">Preview only: these sample invoices are illustrative and do not represent purchases or amounts owed.</p><div className="invoice-list-heading"><h2>Invoices</h2><label>Preview <select value={view} onChange={event => setView(event.target.value as 'samples' | 'empty')}><option value="samples">Sample invoices</option><option value="empty">Empty state</option></select></label></div>{view === 'empty' ? <div className="watchlist-empty"><h3>No invoices yet</h3><p>Your invoices will appear here when they’re available.</p><Link className="button" to="/">Explore auctions ↗</Link></div> : <div className="invoice-list">{invoices.map(invoice => <article className="invoice-list-card" key={invoice.id}><div><p className="eyebrow">{invoice.id}</p><h3>{invoice.auction}</h3><p>Issued {invoice.issued}</p></div><div><span className={`invoice-badge ${invoice.status === 'Voided' ? 'is-voided' : ''}`}>{invoice.status}</span><strong>{format(total(invoice))} CAD</strong><Link className="text-link" to={`/invoices/${invoice.id}`}>View invoice ↗</Link></div></article>)}</div>}</section></Access>;
}

export function InvoiceDetail({ signedIn, demo }: { signedIn: boolean; demo: boolean }) {
  const { invoiceId } = useParams();
  const invoice = invoices.find(item => item.id === invoiceId);
  return <Access signedIn={signedIn} demo={demo}>{!invoice ? <section className="account-page wrap"><h1>Invoice not found</h1><Link className="text-link" to="/invoices">← Back to invoices</Link></section> : <section className="account-page wrap invoice-page invoice-detail"><div className="invoice-screen-only breadcrumbs"><Link to="/invoices">← My invoices</Link></div><p className="invoice-notice">Sample invoice for illustration only. No payment is due.</p><div className="invoice-detail-heading"><div><p className="eyebrow">INVOICE / {invoice.id}</p><h1>{invoice.auction}<span className="period">.</span></h1><p>Issued {invoice.issued}</p><span className={`invoice-badge ${invoice.status === 'Voided' ? 'is-voided' : ''}`}>{invoice.status}</span></div><button className="button invoice-screen-only" type="button" onClick={() => window.print()}>Print or save as PDF ↗</button></div>{invoice.status === 'Voided' && <p className="invoice-void-notice"><strong>This invoice has been voided.</strong> It is no longer valid. Contact the auctioneer for a replacement or clarification.</p>}<div className="invoice-total"><span>INVOICE TOTAL</span><strong>{format(total(invoice))} CAD</strong></div><section className="invoice-section"><h2>Items won</h2><div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th scope="col">Lot</th><th scope="col">Hammer</th><th scope="col">Premium</th><th scope="col">Tax</th><th scope="col">Total</th></tr></thead><tbody>{invoice.lines.map(line => <tr key={line.number}><th scope="row"><span>LOT {line.number}</span><br/>{line.title}</th><td>{format(line.hammer)}</td><td>{format(line.premium)}</td><td>{format(line.tax)}</td><td>{format(line.hammer + line.premium + line.tax)}</td></tr>)}</tbody></table></div><dl className="invoice-totals"><div><dt>Hammer subtotal</dt><dd>{format(sum(invoice, 'hammer'))}</dd></div><div><dt>Buyer’s premium</dt><dd>{format(sum(invoice, 'premium'))}</dd></div><div><dt>Tax</dt><dd>{format(sum(invoice, 'tax'))}</dd></div><div><dt>Total</dt><dd>{format(total(invoice))} CAD</dd></div></dl></section><div className="invoice-info-grid"><section className="invoice-section"><h2>Payment instructions</h2><p>Sample only. In a real invoice, the auctioneer’s payment terms would appear here.</p></section><section className="invoice-section"><h2>Collection &amp; delivery</h2><p>Collection and delivery details have not been provided in this example.</p></section><section className="invoice-section"><h2>Questions?</h2><p>Contact the auctioneer about payment, collection, or your invoice. Contact details are not available in this example.</p></section></div></section>}</Access>;
}
