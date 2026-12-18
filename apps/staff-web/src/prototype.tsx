import { Notification as Alert } from './notification.tsx';
import { useId, useState } from 'react';
import { parse } from 'csv-parse/browser/esm/sync';
import ReactDOM from 'react-dom/client';
import {
  AppLayout, Box, BreadcrumbGroup, Button, ColumnLayout, Container, ContentLayout,
  FormField, Header, Input, Link, Modal, Select, SideNavigation, SpaceBetween, StatusIndicator, Table, Tabs, Textarea, TextFilter, Toggle, TopNavigation,
} from '@cloudscape-design/components';
import '@cloudscape-design/global-styles/index.css';
import { applyMode, Mode } from '@cloudscape-design/global-styles';
import './prototype.css';
import { imageConflict, matchImageName, type ImageMatch } from './lot-image-matching.ts';

const auctions = [
  { id: 'spring', name: 'The Spring Collection', status: 'Live', lots: 84, bidders: 126, closes: 'May 24, 2026 · 6:00 PM' },
  { id: 'estate', name: 'Estate Finds & Collectibles', status: 'Upcoming', lots: 62, bidders: 38, closes: 'May 31, 2026 · 6:00 PM' },
  { id: 'modern', name: 'Modern Design Edit', status: 'Draft', lots: 45, bidders: 0, closes: 'Jun 7, 2026 · 6:00 PM' },
  { id: 'winter', name: 'Winter Estates', status: 'Closed', lots: 48, bidders: 52, closes: 'Mar 15, 2026 · 6:00 PM' },
];
type Auction = typeof auctions[number];
type Page = 'overview' | 'auctions' | 'auction' | 'bidder-lookup' | 'staff' | 'settings';
type AuctionTab = 'overview' | 'lots' | 'bidders' | 'proofs' | 'notifications' | 'activity' | 'reports' | 'settlement' | 'settings';
const lots = [
  { number: '001', title: 'Vintage ceramic vessel', status: 'Open', current: '$120.00', next: '$130.00', opening: '$50.00', increment: '$10.00', scheduled: 'May 24, 2026 · 6:00 PM', effective: 'May 24, 2026 · 6:02 PM', extension: 'Extended once', stuck: false, bids: 4 },
  { number: '002', title: 'Oak side table', status: 'Open', current: '$275.00', next: '$300.00', opening: '$100.00', increment: '$25.00', scheduled: 'May 24, 2026 · 6:00 PM', effective: 'May 24, 2026 · 6:00 PM', extension: 'Not extended', stuck: false, bids: 7 },
  { number: '003', title: 'Framed landscape painting', status: 'Finalizing', current: '$180.00', next: '—', opening: '$100.00', increment: '$10.00', scheduled: 'May 24, 2026 · 5:45 PM', effective: 'May 24, 2026 · 5:45 PM', extension: 'Not extended', stuck: true, bids: 3 },
  { number: '004', title: 'Brass table lamp', status: 'Sold', current: '$65.00', next: '—', opening: '$40.00', increment: '$5.00', scheduled: 'May 24, 2026 · 5:30 PM', effective: 'May 24, 2026 · 5:30 PM', extension: 'Not extended', stuck: false, bids: 2 },
  { number: '005', title: 'Glass serving bowl', status: 'Passed', current: 'No bids', next: '—', opening: '$30.00', increment: '$5.00', scheduled: 'May 24, 2026 · 5:30 PM', effective: 'May 24, 2026 · 5:30 PM', extension: 'Not extended', stuck: false, bids: 0 },
];
type LotImage = { id: string; name: string; src: string };
type LotDraft = { title: string; description: string; category: string; opening: string; increment: string; images: LotImage[] };
function initialLotDraft(lot: typeof lots[number]): LotDraft {
  return { title: lot.title, description: '', category: '', opening: lot.opening.replace('$', ''), increment: lot.increment.replace('$', ''), images: [] };
}
function missingLotInfo(draft: LotDraft) {
  return [!draft.description.trim() && 'description', !draft.category.trim() && 'category', draft.images.length === 0 && 'images'].filter(Boolean).join(', ');
}
const registrations = [
  { bidderId: 'maya', name: 'Maya Chen', auction: 'The Spring Collection', readiness: 'Awaiting approval', proof: 'Not required', date: 'May 18, 2026' },
  { bidderId: 'jordan', name: 'Jordan Miller', auction: 'The Spring Collection', readiness: 'Awaiting proof review', proof: 'Pending review', date: 'May 19, 2026' },
  { bidderId: 'alex', name: 'Alex Morgan', auction: 'Estate Finds & Collectibles', readiness: 'Awaiting proof review', proof: 'Pending review', date: 'May 20, 2026' },
  { bidderId: 'sam', name: 'Sam Patel', auction: 'The Spring Collection', readiness: 'Ready to bid', proof: 'Verified', date: 'May 17, 2026' },
  { bidderId: 'sam', name: 'Sam Patel', auction: 'Estate Finds & Collectibles', readiness: 'Awaiting approval', proof: 'Not required', date: 'May 21, 2026' },
];
const pageNames: Record<Page, string> = { overview: 'Overview', auctions: 'Auctions', auction: 'Auction', 'bidder-lookup': 'Bidders', staff: 'Staff', settings: 'Settings' };
const navigation = [
  { type: 'link' as const, text: 'Overview', href: '/overview' },
  { type: 'link' as const, text: 'Auctions', href: '/auctions' },
  { type: 'link' as const, text: 'Bidders', href: '/bidder-lookup' },
  { type: 'link' as const, text: 'Staff', href: '/staff' },
  { type: 'link' as const, text: 'Settings', href: '/settings' },
];
const initialBusinessSettings = { businessName: 'Northfield Auction Co.', tagline: '', legalName: '', logo: '', email: '', phone: '', website: '', address: '', timezone: 'America/Edmonton', currency: 'CAD', pickup: '', homeHeading: '', homeIntro: '', heroImage: '', heroAlt: '', about: '', footerMessage: '', helpUrl: '', termsUrl: '', privacyUrl: '', instagramUrl: '', facebookUrl: '', siteHeaderColor: '#34473a', siteAccentColor: '#a65d40', siteBackgroundColor: '#fafaf6', siteAnnouncement: '', catalogueSort: 'lot_number', aiVisibility: 'everyone', aiGreeting: '', premium: '10', tax: '5', base: 'hammer_plus_premium', approval: 'approval_required', terms: 'Payment is due within 7 days.', footer: '' };
applyMode(Mode.Dark);

function Prototype() {
  const [mode, setMode] = useState(Mode.Dark);
  const [businessSettings, setBusinessSettings] = useState(initialBusinessSettings);
  const [navigationOpen, setNavigationOpen] = useState(true);
  const [page, setPage] = useState<Page>('overview');
  const [auction, setAuction] = useState<Auction>(auctions[0]);
  const [tab, setTab] = useState<AuctionTab>('overview');
  const [query, setQuery] = useState('');
  const [selectedBidder, setSelectedBidder] = useState<string>();
  const [selectedRegistration, setSelectedRegistration] = useState<typeof registrations[number]>();
  const [selectedLot, setSelectedLot] = useState<typeof lots[number]>();
  const [lotDrafts, setLotDrafts] = useState<Record<string, LotDraft>>({});
  function go(next: Page) { setSelectedBidder(undefined); setPage(next); setSelectedRegistration(undefined); setSelectedLot(undefined); setQuery(''); }
  function openAuction(next: Auction, nextTab: AuctionTab = 'overview') { setAuction(next); setTab(nextTab); go('auction'); }
  const breadcrumbs = [{ text: 'Overview', href: '/overview' }, ...(page === 'auction' ? [{ text: 'Auctions', href: '/auctions' }, { text: auction.name, href: '/auction' }] : page === 'overview' ? [] : [{ text: pageNames[page], href: `/${page}` }]), ...(selectedLot ? [{ text: `Lot ${selectedLot.number}`, href: '/lot-detail' }] : selectedRegistration ? [{ text: selectedRegistration.name, href: '/detail' }] : [])];
  return <>
    <div id="prototype-header"><TopNavigation identity={{ href: '#', title: `AuctionPro · ${businessSettings.businessName}`, onFollow: event => event.preventDefault() }} utilities={[{
      type: 'button', iconName: 'light-dark', disableUtilityCollapse: true,
      ariaLabel: mode === Mode.Dark ? 'Switch to light mode' : 'Switch to dark mode',
      title: mode === Mode.Dark ? 'Switch to light mode' : 'Switch to dark mode',
      onClick: () => { const next = mode === Mode.Dark ? Mode.Light : Mode.Dark; applyMode(next); setMode(next); },
    }]} /></div>
    <AppLayout headerSelector="#prototype-header" toolsHide navigationOpen={navigationOpen}
      onNavigationChange={({ detail }) => setNavigationOpen(detail.open)}
      navigation={<SideNavigation header={{ text: 'Staff workspace', href: '/overview' }} activeHref={page === 'auction' ? '/auctions' : `/${page}`} items={navigation}
        onFollow={event => { event.preventDefault(); const next = event.detail.href.slice(1) as Page; if (next in pageNames && next !== 'auction') go(next); }} />}
      breadcrumbs={<BreadcrumbGroup items={breadcrumbs} onFollow={event => { event.preventDefault(); const next = event.detail.href.slice(1) as Page; if (next === 'auction') { setSelectedRegistration(undefined); setSelectedLot(undefined); } else if (next in pageNames) go(next); }} />}
      content={<ContentLayout header={<Header variant="h1" description={page === 'overview' ? 'A snapshot of your auction activity and items that need attention.' : page === 'auction' ? `${auction.status} · Scheduled close ${auction.closes}` : undefined}>{selectedLot ? `Lot ${selectedLot.number}: ${(lotDrafts[`${auction.id}-${selectedLot.number}`] || initialLotDraft(selectedLot)).title}` : selectedRegistration ? selectedRegistration.name : page === 'auction' ? auction.name : pageNames[page]}</Header>}>
        <SpaceBetween size="l">
          <Alert type="info">Sample preview: changes are not saved and no auction is connected.</Alert>
          {selectedLot ? <LotDetail key={`${auction.id}-${selectedLot.number}`} lot={selectedLot} auction={auction} saved={lotDrafts[`${auction.id}-${selectedLot.number}`] || initialLotDraft(selectedLot)} onSave={draft => setLotDrafts(current => ({ ...current, [`${auction.id}-${selectedLot.number}`]: draft }))} onBack={() => setSelectedLot(undefined)} /> : selectedRegistration ? <RegistrationDetail key={`${selectedRegistration.auction}-${selectedRegistration.name}-${tab}`} registration={selectedRegistration} initialTab={tab === 'proofs' ? 'proof' : 'registration'} onBack={() => setSelectedRegistration(undefined)} /> :
            page === 'overview' ? <Dashboard onGo={go} onAuction={openAuction} /> :
            page === 'auctions' ? <AuctionList query={query} setQuery={setQuery} onAuction={openAuction} /> :
            page === 'bidder-lookup' ? <BidderLookup query={query} setQuery={setQuery} selectedBidder={selectedBidder} setSelectedBidder={setSelectedBidder} onRegistration={(registration, proof) => { setTab(proof ? 'proofs' : 'bidders'); setSelectedRegistration(registration); }} /> :
            page === 'auction' ? <AuctionWorkspace auction={auction} tab={tab} setTab={setTab} query={query} setQuery={setQuery} onRegistration={setSelectedRegistration} onLot={setSelectedLot} lotDrafts={lotDrafts} /> :
            page === 'staff' ? <StaffAccess /> :
            page === 'settings' ? <GlobalSettings saved={businessSettings} onSave={setBusinessSettings} /> :
            <Container><Box variant="h2">{pageNames[page]}</Box><p>This section will be available in a future preview.</p></Container>}
        </SpaceBetween>
        <footer className="staff-footer" aria-label="Staff footer">
          <Box color="text-body-secondary">© {new Date().getFullYear()} AuctionPro</Box>
          <nav aria-label="Footer navigation" className="staff-footer-links">
            {navigation.map(item => <Link key={item.href} href={item.href} onFollow={event => { event.preventDefault(); go(item.href.slice(1) as Page); }}>{item.text}</Link>)}
          </nav>
        </footer>
      </ContentLayout>} />
    <AuctionAssistant />
  </>;
}

function AuctionAssistant() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const suggestions = ['What needs my attention today?', 'Help me prepare an auction', 'Explain bidder readiness'];
  return <aside className="assistant-widget" aria-label="AuctionPro AI assistant">
    {open ? <section className="assistant-panel" aria-labelledby="assistant-title">
      <div className="assistant-header"><div><h2 id="assistant-title">AuctionPro AI</h2><span>Assistant for your auction workspace</span></div><button type="button" className="assistant-minimize" aria-label="Minimize AI assistant" onClick={() => setOpen(false)}>−</button></div>
      <div className="assistant-body">
        <div className="assistant-welcome"><div className="assistant-icon" aria-hidden="true">✦</div><h3>How can I help?</h3><p>Explore ideas for managing auctions, bidders, and your daily work.</p><p className="assistant-availability">AI chat is coming soon. Messages cannot be sent yet.</p></div>
        <div className="assistant-suggestions" aria-label="Example questions">{suggestions.map(question => <button key={question} type="button" onClick={() => setDraft(question)}>{question} <span aria-hidden="true">↗</span></button>)}</div>
      </div>
      <div className="assistant-compose"><label htmlFor="assistant-draft">Your message</label><textarea id="assistant-draft" value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ask a question about your auctions…" rows={2} /><div className="assistant-compose-footer"><span>AI responses are not available yet.</span><button type="button" disabled>Send</button></div></div>
    </section> : <button type="button" className="assistant-launcher" aria-expanded="false" onClick={() => setOpen(true)}><span aria-hidden="true">✦</span> AuctionPro AI <span aria-hidden="true">⌃</span></button>}
  </aside>;
}

function Dashboard({ onGo, onAuction }: { onGo: (page: Page) => void; onAuction: (auction: Auction, tab?: AuctionTab) => void }) {
  return <SpaceBetween size="l">
    <Container header={<Header variant="h2" description="A quick look at your workspace.">At a glance</Header>}><ColumnLayout columns={4} variant="text-grid">
      <Metric label="Live auctions" value="1" detail="1 upcoming" /><Metric label="Open lots" value="84" detail="Across live auctions" /><Metric label="Registered bidders" value="164" detail="Across current auctions" /><Metric label="Awaiting review" value="3" detail="Registrations and proofs" />
    </ColumnLayout></Container>
    <div className="dashboard-grid"><Container header={<Header variant="h2" description="Items that may need your attention.">To review</Header>}><SpaceBetween size="l">
      <ReviewItem title="Bidder registrations" count="1" description="Awaiting staff approval" onClick={() => onAuction(auctions[0], 'bidders')} />
      <ReviewItem title="Payment proofs" count="2" description="Awaiting proof review across auctions; choose an auction" onClick={() => onGo('auctions')} />
      <ReviewItem title="Lots finalizing" count="1" description="Waiting for a final outcome; 1 is stuck" onClick={() => onAuction(auctions[0], 'lots')} />
      <ReviewItem title="Email notifications" count="2" description="1 failed and 1 retrying" onClick={() => onAuction(auctions[0], 'notifications')} />
    </SpaceBetween></Container><Container header={<Header variant="h2" description="A look at the next closing auction.">Closing next</Header>}><SpaceBetween size="m">
      <div><Box variant="awsui-key-label">Auction</Box><Link onFollow={event => { event.preventDefault(); onAuction(auctions[0]); }} href="#">The Spring Collection</Link></div><StatusIndicator type="in-progress">Live</StatusIndicator>
      <ColumnLayout columns={2} variant="text-grid"><div><Box variant="awsui-key-label">Closes</Box><div>May 24, 2026 · 6:00 PM</div></div><div><Box variant="awsui-key-label">Open lots</Box><div>84</div></div></ColumnLayout>
    </SpaceBetween></Container></div>
    <AuctionTable items={auctions} title="Auctions" onAuction={onAuction} />
  </SpaceBetween>;
}
const sampleEmails = [
  { type: 'Auction summary', auction: 'The Spring Collection', status: 'Failed', attempts: 3, updated: 'May 24, 2026 · 5:50 PM', detail: 'Sending failed. Review the email worker and provider logs.' },
  { type: 'Outbid notice', auction: 'The Spring Collection', status: 'Retrying', attempts: 1, updated: 'May 24, 2026 · 5:48 PM', detail: 'A retry is scheduled by the email worker.' },
  { type: 'Lot winner notice', auction: 'The Spring Collection', status: 'Accepted by provider', attempts: 1, updated: 'May 24, 2026 · 5:40 PM', detail: 'The provider accepted the send request. Inbox delivery is not confirmed.' },
];
function Notifications({ auction }: { auction: Auction }) {
  const [filter, setFilter] = useState('attention');
  const options = [{ label: 'Needs attention', value: 'attention' }, { label: 'All notifications', value: 'all' }, { label: 'Failed', value: 'Failed' }, { label: 'Retrying', value: 'Retrying' }, { label: 'Accepted by provider', value: 'Accepted by provider' }];
  const rows = sampleEmails.filter(item => item.auction === auction.name && (filter === 'all' || (filter === 'attention' ? item.status === 'Failed' || item.status === 'Retrying' : item.status === filter)));
  return <SpaceBetween size="l"><Alert type="info">Provider acceptance does not confirm delivery to an inbox.</Alert><Container><FormField label="Status"><Select selectedOption={options.find(option => option.value === filter) || null} options={options} onChange={({ detail }) => setFilter(detail.selectedOption.value || 'all')} /></FormField></Container><Table items={rows} header={<Header variant="h2" counter={`(${rows.length})`} description="Review failed and retrying email notifications.">Email notifications</Header>} empty={<Box textAlign="center">No notifications match this status.</Box>} columnDefinitions={[
    { id: 'type', header: 'Notification', cell: item => item.type, isRowHeader: true }, { id: 'auction', header: 'Auction', cell: item => item.auction }, { id: 'status', header: 'Status', cell: item => <StatusIndicator type={item.status === 'Failed' ? 'error' : item.status === 'Retrying' ? 'pending' : 'success'}>{item.status}</StatusIndicator> }, { id: 'attempts', header: 'Attempts', cell: item => item.attempts }, { id: 'updated', header: 'Last updated', cell: item => item.updated }, { id: 'detail', header: 'Details', cell: item => item.detail },
  ]} /><Box color="text-body-secondary">Email retries are handled by the worker. This preview does not offer a manual retry action.</Box></SpaceBetween>;
}
function AuctionTable({ items, title, onAuction }: { items: Auction[]; title: string; onAuction: (auction: Auction) => void }) {
  return <Table items={items} header={<Header variant="h2" counter={`(${items.length})`}>{title}</Header>} empty={<Box textAlign="center">No auctions found.</Box>} columnDefinitions={[
    { id: 'name', header: 'Auction', cell: item => <Link href="#" onFollow={event => { event.preventDefault(); onAuction(item); }}>{item.name}</Link>, isRowHeader: true },
    { id: 'status', header: 'Status', cell: item => <StatusIndicator type={item.status === 'Live' ? 'in-progress' : item.status === 'Upcoming' ? 'pending' : 'stopped'}>{item.status}</StatusIndicator> },
    { id: 'lots', header: 'Lots', cell: item => item.lots }, { id: 'bidders', header: 'Registered bidders', cell: item => item.bidders }, { id: 'closes', header: 'Scheduled close', cell: item => item.closes },
  ]} />;
}
function AuctionList({ query, setQuery, onAuction }: { query: string; setQuery: (value: string) => void; onAuction: (auction: Auction) => void }) {
  const [open, setOpen] = useState(false);
  return <SpaceBetween size="m"><AuctionCreation open={open} setOpen={setOpen} />{!open && <SpaceBetween size="m"><TextFilter filteringText={query} filteringPlaceholder="Find auctions" onChange={({ detail }) => setQuery(detail.filteringText)} /><AuctionTable items={auctions.filter(item => item.name.toLowerCase().includes(query.toLowerCase()))} title="All auctions" onAuction={onAuction} /></SpaceBetween>}</SpaceBetween>;
}
function AuctionCreation({ open, setOpen }: { open: boolean; setOpen: (value: boolean) => void }) {
  const [message, setMessage] = useState('');
  const draft: Auction = { id: 'new', name: '', status: 'Draft', lots: 0, bidders: 0, closes: '' };
  return <SpaceBetween size="m">{message && <Alert type="success" dismissible onDismiss={() => setMessage('')}>{message}</Alert>}{!open ? <Button variant="primary" onClick={() => { setMessage(''); setOpen(true); }}>Create auction</Button> : <SpaceBetween size="m"><Header variant="h2">Create draft auction</Header><AuctionSettings auction={draft} onCreate={name => { setMessage(`Draft preview for “${name}” is ready.`); setOpen(false); }} onCancel={() => setOpen(false)} /></SpaceBetween>}</SpaceBetween>;
}
const importColumns = ['lot_number', 'title', 'opening_bid_amount', 'minimum_bid_increment', 'scheduled_close_at', 'effective_close_at'];
function LotSetup() {
  const [mode, setMode] = useState<'none' | 'single' | 'csv'>('none');
  const [values, setValues] = useState<Record<string, string>>({ lot_number: '', title: '', opening_bid_amount: '', minimum_bid_increment: '', scheduled_close_at: '', effective_close_at: '' });
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [validated, setValidated] = useState(false);
  const [message, setMessage] = useState('');
  const [imageStep, setImageStep] = useState(false);
  const labels: Record<string, string> = { lot_number: 'Lot number', title: 'Title', opening_bid_amount: 'Opening bid', minimum_bid_increment: 'Minimum bid increment', scheduled_close_at: 'Scheduled close (ISO time with offset)', effective_close_at: 'Effective close (ISO time with offset)' };
  function rowErrors(row: Record<string, string>, line: number) {
    const problems: string[] = [];
    for (const key of importColumns) if (!row[key]?.trim()) problems.push(`${labels[key]} is required`);
    for (const key of ['opening_bid_amount', 'minimum_bid_increment']) if (row[key] && (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(row[key]) || (key === 'minimum_bid_increment' && Number(row[key]) <= 0))) problems.push(`${labels[key]} must be a valid amount${key === 'minimum_bid_increment' ? ' greater than zero' : ''}`);
    for (const key of ['scheduled_close_at', 'effective_close_at']) if (row[key] && (!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(row[key]) || !Number.isFinite(Date.parse(row[key])))) problems.push(`${labels[key]} must be an ISO date and time with offset`);
    if (Date.parse(row.effective_close_at) < Date.parse(row.scheduled_close_at)) problems.push('Effective close must not precede scheduled close');
    if ((row.lot_number?.length || 0) > 50 || (row.title?.length || 0) > 200) problems.push('Lot number or title is too long');
    return problems.map(problem => `Row ${line}: ${problem}.`);
  }
  function validateCsv() {
    setValidated(false); setRows([]);
    if (new TextEncoder().encode(csv).length > 48 * 1024) { setErrors(['File exceeds the 48 KiB limit.']); return; }
    try {
      const records = parse(csv, { bom: true, skip_empty_lines: true, trim: true }) as string[][];
      const headers = records.shift() || [];
      const missing = importColumns.filter(key => !headers.includes(key));
      const invalid = headers.filter(key => ![...importColumns, 'description', 'category'].includes(key));
      const problems: string[] = [];
      if (missing.length) problems.push(`Missing columns: ${missing.join(', ')}.`);
      if (invalid.length || new Set(headers).size !== headers.length) problems.push('Remove unexpected or duplicate columns.');
      if (!records.length) problems.push('The file contains no data rows.');
      if (records.length > 100) problems.push('The file exceeds 100 data rows.');
      const seen = new Set<string>();
      const parsed = records.map((record, index) => {
        if (record.length !== headers.length) problems.push(`Row ${index + 2}: column count does not match the header.`);
        const row = Object.fromEntries(headers.map((header, i) => [header, record[i] || '']));
        problems.push(...rowErrors(row, index + 2));
        if (row.lot_number && seen.has(row.lot_number)) problems.push(`Row ${index + 2}: duplicate lot number in file.`);
        seen.add(row.lot_number); return row;
      });
      setErrors(problems); setRows(parsed); setValidated(problems.length === 0);
    } catch { setErrors(['Could not parse the CSV file. Check quoting and column counts.']); }
  }
  return <SpaceBetween size="m"><SpaceBetween direction="horizontal" size="xs"><Button onClick={() => { setMode('single'); setMessage(''); setErrors([]); }}>Create lot</Button><Button onClick={() => { setMode('csv'); setMessage(''); setErrors([]); setImageStep(false); }}>Import lots from CSV</Button></SpaceBetween>{message && <Alert type="success" dismissible onDismiss={() => setMessage('')}>{message}</Alert>}{mode !== 'none' && <Container header={<Header variant="h2">{mode === 'single' ? 'Create draft lot' : 'Import draft lots'}</Header>}><SpaceBetween size="m"><Alert type="info">Imports are validated against the auction and create every row as a draft, or none.</Alert>{mode === 'csv' && imageStep ? <LotImageReview rows={rows} onBack={() => setImageStep(false)} onDone={() => { setMode('none'); setImageStep(false); setValidated(false); }} /> : mode === 'single' ? <SpaceBetween size="l">{importColumns.map(key => <FormField key={key} label={labels[key]}><Input value={values[key]} onChange={({ detail }) => setValues(current => ({ ...current, [key]: detail.value }))} /></FormField>)}<Button variant="primary" onClick={() => { const problems = rowErrors(values, 1); setErrors(problems); if (!problems.length) { setMessage(`Draft preview for lot ${values.lot_number} is ready.`); setMode('none'); } }}>Preview draft</Button></SpaceBetween> : <SpaceBetween size="m"><Button onClick={downloadLotTemplate}>Download CSV template</Button><Box>Required columns: {importColumns.join(', ')}. Optional: description, category. Maximum 100 rows and 48 KiB.</Box><FormField label="CSV file"><input type="file" accept=".csv,text/csv" onChange={event => { const file = event.target.files?.[0]; setValidated(false); setRows([]); setErrors([]); setCsv(''); setFileName(file?.name || ''); if (file) { if (file.size > 48 * 1024) { setErrors(['File exceeds the 48 KiB limit.']); return; } void file.text().then(setCsv); } }} /></FormField><Button disabled={!csv} onClick={validateCsv}>Validate file</Button>{validated && <Alert type="success">{rows.length} rows passed preview checks. The server also checks for existing lot numbers and revalidates at import.</Alert>}{rows.length > 0 && <Table items={rows} header={<Header variant="h3">Validation preview · {fileName}</Header>} columnDefinitions={[{ id: 'lot', header: 'Lot', cell: item => item.lot_number }, { id: 'title', header: 'Title', cell: item => item.title }, { id: 'opening', header: 'Opening bid', cell: item => item.opening_bid_amount }]} />}<Button variant="primary" disabled={!validated} onClick={() => setImageStep(true)}>Review lot images</Button></SpaceBetween>}{errors.length > 0 && <Alert type="error" header="Check the following">{errors.map((error, index) => <div key={index}>{error}</div>)}</Alert>}<Button onClick={() => { setMode('none'); setErrors([]); setValidated(false); }}>Cancel</Button></SpaceBetween></Container>}</SpaceBetween>;
}
function downloadLotTemplate() {
  const csv = `${[...importColumns, 'description', 'category'].join(',')}\n001,Example lot,50.00,5.00,2027-01-01T18:00:00Z,2027-01-01T18:00:00Z,,\n`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'auctionpro-lot-template.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function LotImageReview({ rows, onBack, onDone }: { rows: Record<string, string>[]; onBack: () => void; onDone: () => void }) {
  const [images, setImages] = useState<ImageMatch[]>([]);
  const lotNumbers = rows.map(row => row.lot_number);
  const options = [{ label: 'Unmatched', value: '' }, ...rows.map(row => ({ label: `${row.lot_number} · ${row.title}`, value: row.lot_number }))];
  const supportedImage = (item: ImageMatch) => /\.(?:jpe?g|png|webp)$/i.test(item.fileName);
  const unresolved = images.filter(item => !supportedImage(item) || !item.lotNumber || item.sequence === null || imageConflict(item, images));
  const covered = new Set(images.filter(item => supportedImage(item) && item.lotNumber && item.sequence !== null && !imageConflict(item, images)).map(item => item.lotNumber));
  return <SpaceBetween size="l">
    <Header variant="h3" description="Select image files and review their lot assignments.">Match images to lots</Header>
    <Box>Select multiple images for a lot to create its gallery. Name them with the lot number and image order, for example: 001-1.jpg, 001-2.jpg, and 001-3.jpg for lot 001. Lot numbers must match exactly, including leading zeroes. Image 1 is intended as the catalogue thumbnail; the gallery follows the image order. You can change the lot or order below. Each image for a lot needs a different order.</Box>
    <FormField label="Image files" description="Select JPEG, PNG or WebP files."><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={event => { const files = Array.from(event.target.files || []); setImages(files.map(file => matchImageName(file.name, lotNumbers))); }} /></FormField>
    {images.length > 0 && <Table items={images.map((item, index) => ({ ...item, index }))} header={<Header variant="h3" counter={`(${images.length})`} description="Check which lot each file belongs to and its position in that lot's image gallery.">Image assignments</Header>} columnDefinitions={[
      { id: 'file', header: 'File', isRowHeader: true, cell: item => item.fileName },
      { id: 'lot', header: 'Lot', cell: item => <Select ariaLabel={`Lot for ${item.fileName}`} expandToViewport filteringType="auto" selectedOption={options.find(option => option.value === item.lotNumber) || options[0]} options={options} onChange={({ detail }) => setImages(current => current.map((image, index) => index === item.index ? { ...image, lotNumber: detail.selectedOption.value || '' } : image))} /> },
      { id: 'order', header: 'Image order', cell: item => <Input ariaLabel={`Image order for ${item.fileName}`} inputMode="numeric" value={item.sequence === null ? '' : String(item.sequence)} onChange={({ detail }) => setImages(current => current.map((image, index) => index === item.index ? { ...image, sequence: /^[1-9]\d*$/.test(detail.value) && Number.isSafeInteger(Number(detail.value)) ? Number(detail.value) : null } : image))} /> },
      { id: 'status', header: 'Status', cell: item => !supportedImage(item) ? <StatusIndicator type="warning">Unsupported file</StatusIndicator> : !item.lotNumber || item.sequence === null ? <StatusIndicator type="warning">Needs assignment</StatusIndicator> : imageConflict(item, images) ? <StatusIndicator type="warning">Duplicate order</StatusIndicator> : <StatusIndicator type="success">Matched</StatusIndicator> },
    ]} />}
    {unresolved.length > 0 && <Alert type="warning">Use supported image files and assign a lot and unique image order to each file.</Alert>}
    <Table items={rows} header={<Header variant="h3">Lot image coverage</Header>} columnDefinitions={[
      { id: 'lot', header: 'Lot', isRowHeader: true, cell: item => `${item.lot_number} · ${item.title}` },
      { id: 'images', header: 'Images', cell: item => covered.has(item.lot_number) ? `${images.filter(image => supportedImage(image) && image.lotNumber === item.lot_number && image.sequence !== null && !imageConflict(image, images)).length} matched` : 'No matched images' },
    ]} />
    <SpaceBetween direction="horizontal" size="xs"><Button onClick={onBack}>Back to CSV</Button><Button onClick={onDone}>Close review</Button></SpaceBetween>
  </SpaceBetween>;
}
function AuctionWorkspace({ auction, tab, setTab, query, setQuery, onRegistration, onLot, lotDrafts }: { lotDrafts: Record<string, LotDraft>; auction: Auction; tab: AuctionTab; setTab: (tab: AuctionTab) => void; query: string; setQuery: (value: string) => void; onRegistration: (item: typeof registrations[number]) => void; onLot: (item: typeof lots[number]) => void }) {
  const [refreshState, setRefreshState] = useState('current');
  const refreshOptions = [{ label: 'Current', value: 'current' }, { label: 'Stale / retrying', value: 'stale' }];
  return <Tabs activeTabId={tab} onChange={({ detail }) => { setTab(detail.activeTabId as AuctionTab); setQuery(''); }} tabs={[
    { id: 'overview', label: 'Overview', content: <SpaceBetween size="l"><LiveStatus state={refreshState} setState={setRefreshState} options={refreshOptions} /><Container header={<Header variant="h2">Auction summary</Header>}><ColumnLayout columns={4} variant="text-grid"><Metric label="Status" value={auction.status} detail="Current status" /><Metric label="Lots" value={String(auction.lots)} detail="In this auction" /><Metric label="Registered bidders" value={String(auction.bidders)} detail="In this auction" /><div><Box variant="awsui-key-label">Scheduled close</Box><p>{auction.closes}</p></div></ColumnLayout></Container><AuctionDayOperations key={auction.id} auction={auction} onLot={onLot} onRegistration={(item, proof) => { setTab(proof ? 'proofs' : 'bidders'); onRegistration(item); }} onTab={setTab} /></SpaceBetween> },
    { id: 'lots', label: 'Lots', content: <SpaceBetween size="m"><LotSetup key={auction.id} /><LiveStatus state={refreshState} setState={setRefreshState} options={refreshOptions} />{auction.id === 'spring' && <Alert type="warning" header="Lot 003 is stuck finalizing">Its final outcome is delayed. Investigate the close worker using operational monitoring.</Alert>}<TextFilter filteringText={query} filteringPlaceholder="Find lots" onChange={({ detail }) => setQuery(detail.filteringText)} /><Table items={(auction.id === 'spring' ? lots : []).filter(item => `${item.number} ${(lotDrafts[`${auction.id}-${item.number}`] || initialLotDraft(item)).title}`.toLowerCase().includes(query.toLowerCase()))} header={<Header variant="h2">Lots</Header>} empty={<Box textAlign="center">No lots found.</Box>} columnDefinitions={[{ id: 'number', header: 'Lot', cell: item => item.number }, { id: 'title', header: 'Title', cell: item => <Link href="#" onFollow={event => { event.preventDefault(); onLot(item); }}>{(lotDrafts[`${auction.id}-${item.number}`] || initialLotDraft(item)).title}</Link>, isRowHeader: true }, { id: 'completeness', header: 'Missing information', cell: item => missingLotInfo(lotDrafts[`${auction.id}-${item.number}`] || initialLotDraft(item)) || 'Complete' }, { id: 'status', header: 'Status', cell: item => <StatusIndicator type={item.status === 'Finalizing' ? 'pending' : item.status === 'Open' ? 'in-progress' : item.status === 'Sold' ? 'success' : 'stopped'}>{item.status}</StatusIndicator> }, { id: 'current', header: 'Current bid', cell: item => item.current }, { id: 'next', header: 'Next bid', cell: item => item.next }, { id: 'effective', header: 'Effective close', cell: item => item.effective }, { id: 'extension', header: 'Extension', cell: item => item.extension }, { id: 'bids', header: 'Bids', cell: item => item.bids }]} /></SpaceBetween> },
    { id: 'bidders', label: 'Bidders', content: <RegistrationList title="Auction registrations" rows={registrations.filter(item => item.auction === auction.name)} query={query} setQuery={setQuery} onRegistration={onRegistration} /> },
    { id: 'proofs', label: 'Payment proofs', content: <RegistrationList title="Payment proofs awaiting review" rows={registrations.filter(item => item.auction === auction.name && item.proof === 'Pending review')} query={query} setQuery={setQuery} onRegistration={onRegistration} /> },
    { id: 'notifications', label: 'Email notifications', content: <Notifications key={auction.id} auction={auction} /> },
    { id: 'activity', label: 'Bids & activity', content: <BidActivity key={auction.id} auction={auction} /> }, { id: 'reports', label: 'Reports & audit', content: <AuctionReports key={auction.id} auction={auction} /> }, { id: 'settlement', label: 'Settlement', content: <SettlementWorkspace key={auction.id} auction={auction} onTab={setTab} /> }, { id: 'settings', label: 'Settings', content: <AuctionSettings key={auction.id} auction={auction} /> },
  ]} />;
}
function AuctionDayOperations({ auction, onLot, onRegistration, onTab }: { auction: Auction; onLot: (lot: typeof lots[number]) => void; onRegistration: (registration: typeof registrations[number], proof: boolean) => void; onTab: (tab: AuctionTab) => void }) {
  const [lotFilter, setLotFilter] = useState('attention');
  const options = [{ label: 'Open and finalizing', value: 'attention' }, { label: 'Open', value: 'open' }, { label: 'Finalizing', value: 'finalizing' }, { label: 'Stuck finalizing', value: 'stuck' }];
  const auctionLots = auction.id === 'spring' ? lots : [];
  const rows = auctionLots.filter(lot => lotFilter === 'stuck' ? lot.status === 'Finalizing' && lot.stuck : lotFilter === 'finalizing' ? lot.status === 'Finalizing' : lotFilter === 'open' ? lot.status === 'Open' : lot.status === 'Open' || lot.status === 'Finalizing').sort((a, b) => Number(b.stuck) - Number(a.stuck) || Number(b.status === 'Finalizing') - Number(a.status === 'Finalizing') || Date.parse(a.effective.replace(' · ', ' ')) - Date.parse(b.effective.replace(' · ', ' ')));
  const pending = registrations.filter(item => item.auction === auction.name && (item.readiness === 'Awaiting approval' || item.proof === 'Pending review'));
  const bids = auction.id === 'spring' ? sampleAcceptedBids : [];
  return <SpaceBetween size="l">
    <Table items={rows} header={<Header variant="h2" counter={`(${rows.length})`} description="Open lots and outcomes awaiting confirmation." actions={<Button onClick={() => onTab('lots')}>View all lots</Button>}>Auction-day operations</Header>} filter={<FormField label="Lot status"><Select selectedOption={options.find(option => option.value === lotFilter) || null} options={options} onChange={({ detail }) => setLotFilter(detail.selectedOption.value || 'attention')} /></FormField>} empty={<Box textAlign="center">No lots match this status.</Box>} columnDefinitions={[
      { id: 'lot', header: 'Lot', isRowHeader: true, cell: item => <Link href="#" onFollow={event => { event.preventDefault(); onLot(item); }}>{item.number} · {item.title}</Link> },
      { id: 'status', header: 'Status', cell: item => <StatusIndicator type={item.stuck ? 'warning' : item.status === 'Finalizing' ? 'pending' : 'in-progress'}>{item.stuck ? 'Stuck finalizing' : item.status}</StatusIndicator> },
      { id: 'close', header: 'Effective close', cell: item => item.effective }, { id: 'extension', header: 'Extension', cell: item => item.extension }, { id: 'bid', header: 'Current bid', cell: item => item.current },
    ]} />
    {rows.some(item => item.stuck) && <Alert type="warning" header="A lot is stuck finalizing">Investigate the close worker using operational monitoring. Bidding remains closed while the outcome is pending.</Alert>}
    <Table items={pending} header={<Header variant="h2" counter={`(${pending.length})`} description="Registrations and payment proofs awaiting review.">Bidder reviews</Header>} empty={<Box textAlign="center">No registrations or proofs are awaiting review.</Box>} columnDefinitions={[
      { id: 'bidder', header: 'Bidder', isRowHeader: true, cell: item => <Link href="#" onFollow={event => { event.preventDefault(); onRegistration(item, item.proof === 'Pending review'); }}>{item.name}</Link> }, { id: 'registration', header: 'Registration', cell: item => item.readiness }, { id: 'proof', header: 'Payment proof', cell: item => item.proof }, { id: 'action', header: 'Review', cell: item => <Button onClick={() => onRegistration(item, item.proof === 'Pending review')}>{item.proof === 'Pending review' ? 'Review proof' : 'Review registration'}</Button> },
    ]} />
    <Table items={bids} header={<Header variant="h2" counter={`(${bids.length})`} actions={<Button onClick={() => onTab('activity')}>View bids & activity</Button>}>Recent accepted bids</Header>} empty={<Box textAlign="center">No recent accepted bids.</Box>} columnDefinitions={[
      { id: 'time', header: 'Accepted', cell: item => item.time }, { id: 'lot', header: 'Lot', isRowHeader: true, cell: item => { const lot = auctionLots.find(candidate => candidate.number === item.lot); return lot ? <Link href="#" onFollow={event => { event.preventDefault(); onLot(lot); }}>{item.lot} · {item.title}</Link> : item.lot; } }, { id: 'bidder', header: 'Bidder', cell: item => item.bidder }, { id: 'amount', header: 'Amount', cell: item => item.amount },
    ]} />
  </SpaceBetween>;
}
type PreviewInvoice = { id: string; bidder: string; status: 'Draft' | 'Approved' | 'Voided'; hammer: number; premium: number; tax: number; delivery: string };
function SettlementWorkspace({ auction, onTab }: { auction: Auction; onTab: (tab: AuctionTab) => void }) {
  const [invoices, setInvoices] = useState<PreviewInvoice[]>([
    { id: 'INV-2026-000018', bidder: 'Sam Patel', status: 'Draft', hammer: 500, premium: 50, tax: 27.5, delivery: 'Not queued' },
    { id: 'INV-2026-000019', bidder: 'Jordan Miller', status: 'Approved', hammer: 250, premium: 25, tax: 13.75, delivery: 'Accepted by provider' },
  ]);
  const [selected, setSelected] = useState<string>();
  const [view, setView] = useState('followup');
  const [jobState, setJobState] = useState('completed');
  const [outcomeFilter, setOutcomeFilter] = useState('all');
  const [decision, setDecision] = useState<'approve' | 'void'>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const invoice = invoices.find(item => item.id === selected);
  const money = (amount: number) => `$${amount.toFixed(2)}`;
  function confirm() {
    if (!invoice || !decision || (decision === 'void' && !reason.trim())) return;
    const voiding = decision === 'void';
    setInvoices(current => current.map(item => item.id === invoice.id ? { ...item, status: voiding ? 'Voided' : 'Approved', delivery: voiding ? (item.delivery === 'Accepted by provider' ? item.delivery : 'Pending dispatch cancelled') : 'Queued' } : item));
    setNotice(voiding ? 'Invoice voided. Email already accepted by the provider cannot be recalled.' : 'Invoice approved and notification queued.');
    setDecision(undefined); setReason('');
  }
  if (auction.status !== 'Closed') return <Container header={<Header variant="h2">Settlement</Header>}><SpaceBetween size="m"><StatusIndicator type="pending">Awaiting auction close</StatusIndicator><p>Invoices become available after the auction closes and settlement has run.</p></SpaceBetween></Container>;
  const outcomes = [
    { number: '014', title: 'Antique oak writing desk', status: 'Sold', amount: '$500.00', invoiceId: 'INV-2026-000018' },
    { number: '027', title: 'Silver tea service', status: 'Sold', amount: '$250.00', invoiceId: 'INV-2026-000019' },
    { number: '031', title: 'Framed botanical print', status: 'Passed', amount: '—', invoiceId: '' },
  ].filter(item => outcomeFilter === 'all' || item.status.toLowerCase() === outcomeFilter);
  const jobOptions = [{ label: 'Completed', value: 'completed' }, { label: 'Processing', value: 'processing' }, { label: 'Failed', value: 'failed' }, { label: 'No invoices', value: 'empty' }];
  const outcomeOptions = [{ label: 'All outcomes', value: 'all' }, { label: 'Sold', value: 'sold' }, { label: 'Passed', value: 'passed' }];
  return <SpaceBetween size="l"><Alert type="warning" header="Settlement automation is not yet accepted">Settlement remains under review; verification is incomplete.</Alert>{notice && <Alert type="success" dismissible onDismiss={() => setNotice('')}>{notice}</Alert>}<Container header={<Header variant="h2">Settlement job</Header>}><SpaceBetween size="m"><FormField label="Job state"><Select selectedOption={jobOptions.find(option => option.value === jobState) || null} options={jobOptions} onChange={({ detail }) => { setJobState(detail.selectedOption.value || 'completed'); setView('followup'); setSelected(undefined); }} /></FormField><StatusIndicator type={jobState === 'failed' ? 'error' : jobState === 'processing' ? 'pending' : 'success'}>{jobState === 'failed' ? 'Failed' : jobState === 'processing' ? 'Processing' : 'Completed'}</StatusIndicator>{jobState === 'failed' ? <Alert type="error" header="Settlement needs attention">Invoice generation did not complete. Check operational monitoring for the failure before taking further action.</Alert> : jobState === 'processing' ? <Box>Invoice generation is in progress. Check again for the completed results.</Box> : <Box>Invoice generation completed after auction close.</Box>}</SpaceBetween></Container><Tabs activeTabId={view} onChange={({ detail }) => setView(detail.activeTabId)} tabs={[
    { id: 'followup', label: 'Follow-up', content: <SpaceBetween size="l"><Table items={outcomes} header={<Header variant="h2" counter={`(${outcomes.length})`} actions={<Button onClick={() => onTab('reports')}>View audit history</Button>}>Lot outcomes</Header>} filter={<FormField label="Outcome"><Select selectedOption={outcomeOptions.find(option => option.value === outcomeFilter) || null} options={outcomeOptions} onChange={({ detail }) => setOutcomeFilter(detail.selectedOption.value || 'all')} /></FormField>} empty={<Box textAlign="center">No lots match this outcome.</Box>} columnDefinitions={[
      { id: 'lot', header: 'Lot', isRowHeader: true, cell: item => `${item.number} · ${item.title}` }, { id: 'status', header: 'Outcome', cell: item => <StatusIndicator type={item.status === 'Sold' ? 'success' : 'stopped'}>{item.status}</StatusIndicator> }, { id: 'amount', header: 'Hammer', cell: item => item.amount }, { id: 'invoice', header: 'Invoice', cell: item => { const linked = jobState === 'completed' ? invoices.find(candidate => candidate.id === item.invoiceId) : undefined; return linked ? <Link href="#" onFollow={event => { event.preventDefault(); setSelected(linked.id); setView('detail'); }}>{linked.id} · {linked.status}</Link> : item.status === 'Passed' ? 'Not applicable' : jobState === 'processing' ? 'Processing' : jobState === 'failed' ? 'Unavailable' : 'No invoice'; } }, { id: 'email', header: 'Invoice email', cell: item => jobState === 'completed' ? invoices.find(candidate => candidate.id === item.invoiceId)?.delivery || '—' : '—' },
    ]} />{jobState === 'empty' && <Alert type="info">No invoices were generated. Review the lot outcomes and settlement job details.</Alert>}<Button onClick={() => setView('invoices')}>View invoices</Button></SpaceBetween> },
    { id: 'invoices', label: 'Invoices', content: <Table items={jobState === 'completed' ? invoices : []} header={<Header variant="h2" counter={`(${invoices.length})`}>Invoices</Header>} empty={<Box textAlign="center">{jobState === 'processing' ? 'Invoice generation is in progress.' : jobState === 'failed' ? 'Invoices are unavailable because settlement failed.' : 'No invoices have been generated.'}</Box>} columnDefinitions={[
      { id: 'id', header: 'Invoice', cell: item => <Link href="#" onFollow={event => { event.preventDefault(); setSelected(item.id); setView('detail'); }}>{item.id}</Link>, isRowHeader: true }, { id: 'bidder', header: 'Bidder', cell: item => item.bidder }, { id: 'status', header: 'Status', cell: item => <StatusIndicator type={item.status === 'Approved' ? 'success' : item.status === 'Voided' ? 'stopped' : 'pending'}>{item.status}</StatusIndicator> }, { id: 'total', header: 'Total', cell: item => money(item.hammer + item.premium + item.tax) }, { id: 'delivery', header: 'Email', cell: item => item.delivery }, { id: 'actions', header: 'Actions', cell: item => <Button onClick={() => { setSelected(item.id); setView('email'); }}>Email preview</Button> },
    ]} /> },
    { id: 'detail', label: 'Invoice detail', content: invoice ? <Container header={<Header variant="h2" description={invoice.bidder}>{invoice.id}</Header>}><SpaceBetween size="m"><ColumnLayout columns={2} variant="text-grid"><div><Box variant="awsui-key-label">Status</Box>{invoice.status}</div><div><Box variant="awsui-key-label">Email status</Box>{invoice.delivery}</div><div><Box variant="awsui-key-label">Hammer total</Box>{money(invoice.hammer)}</div><div><Box variant="awsui-key-label">Buyer premium</Box>{money(invoice.premium)}</div><div><Box variant="awsui-key-label">Tax</Box>{money(invoice.tax)}</div><div><Box variant="awsui-key-label">Total</Box>{money(invoice.hammer + invoice.premium + invoice.tax)}</div></ColumnLayout><SpaceBetween direction="horizontal" size="xs">{invoice.status === 'Draft' && <Button variant="primary" onClick={() => setDecision('approve')}>Approve invoice</Button>}{invoice.status === 'Approved' && <Button onClick={() => setDecision('void')}>Void invoice</Button>}<Button onClick={() => setView('email')}>Email preview</Button></SpaceBetween></SpaceBetween></Container> : <Container><p>Select an invoice to see its details.</p></Container> },
    { id: 'email', label: 'Email preview', content: invoice ? <Container header={<Header variant="h2">Invoice email · {invoice.id}</Header>}><SpaceBetween size="m"><div><Box variant="awsui-key-label">Delivery status</Box>{invoice.delivery}</div><Alert type="info">Provider acceptance does not confirm inbox delivery.</Alert><div><Box variant="awsui-key-label">Subject</Box>Your auction invoice for {auction.name}</div><div><Box variant="awsui-key-label">Message</Box><p>Hello {invoice.bidder},</p><p>Your invoice total is {money(invoice.hammer + invoice.premium + invoice.tax)}. Please refer to your invoice for payment terms.</p></div></SpaceBetween></Container> : <Container><p>Select an invoice to preview its email.</p></Container> },
  ]} /><Modal visible={!!decision} onDismiss={() => { setDecision(undefined); setReason(''); }} header={decision === 'approve' ? 'Approve invoice' : 'Void invoice'} footer={<SpaceBetween direction="horizontal" size="xs"><Button onClick={() => { setDecision(undefined); setReason(''); }}>Cancel</Button><Button variant="primary" disabled={decision === 'void' && !reason.trim()} onClick={confirm}>{decision === 'approve' ? 'Approve' : 'Void invoice'}</Button></SpaceBetween>}><SpaceBetween size="m"><p>{decision === 'approve' ? `Approve ${invoice?.id} and queue the invoice email?` : `Void ${invoice?.id}? Pending dispatch may be cancelled; email already sent cannot be recalled.`}</p>{decision === 'void' && <FormField label="Reason for voiding" constraintText="Required"><Textarea value={reason} onChange={({ detail }) => setReason(detail.value)} /></FormField>}</SpaceBetween></Modal></SpaceBetween>;
}
const sampleAudit = [
  { time: 'May 24, 2026 · 5:50 PM', action: 'bid.accepted', actor: 'Bidder', subject: 'Lot 001', detail: 'An accepted bid was recorded.' },
  { time: 'May 24, 2026 · 5:45 PM', action: 'lot.sold', actor: 'System worker', subject: 'Lot 004', detail: 'The lot outcome was recorded.' },
  { time: 'May 24, 2026 · 5:35 PM', action: 'proof.verified', actor: 'Staff user', subject: 'Sam Patel', detail: 'A payment proof was verified.' },
  { time: 'May 24, 2026 · 5:20 PM', action: 'registration.approved', actor: 'Staff user', subject: 'Sam Patel', detail: 'A registration was approved.' },
  { time: 'May 24, 2026 · 5:10 PM', action: 'lot.created', actor: 'Staff user', subject: 'Lot 001', detail: 'A draft lot was created.' },
];
const winterAudit = [
  { time: 'Mar 15, 2026 · 6:10 PM', action: 'invoice.approved', actor: 'Staff user', subject: 'INV-2026-000019', detail: 'The invoice was approved.' },
  { time: 'Mar 15, 2026 · 6:05 PM', action: 'lot.passed', actor: 'System worker', subject: 'Lot 031', detail: 'The lot outcome was recorded.' },
  { time: 'Mar 15, 2026 · 6:04 PM', action: 'lot.sold', actor: 'System worker', subject: 'Lot 014', detail: 'The lot outcome was recorded.' },
];
function AuctionReports({ auction }: { auction: Auction }) {
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('all');
  const [page, setPage] = useState(1);
  const [role, setRole] = useState('auction_manager');
  const [selected, setSelected] = useState<typeof sampleAudit[number]>();
  const roles = [{ label: 'Auction manager', value: 'auction_manager' }, { label: 'Account owner', value: 'account_owner' }, { label: 'Finance staff', value: 'finance_staff' }, { label: 'Support operator', value: 'support_operator' }];
  const actors = [{ label: 'All actors', value: 'all' }, { label: 'Staff user', value: 'Staff user' }, { label: 'Bidder', value: 'Bidder' }, { label: 'System worker', value: 'System worker' }];
  const rows = (auction.id === 'spring' ? sampleAudit : auction.id === 'winter' ? winterAudit : []).filter(item => item.action.toLowerCase().includes(action.trim().toLowerCase()) && (actor === 'all' || item.actor === actor));
  const pages = Math.max(1, Math.ceil(rows.length / 3));
  const currentPage = Math.min(page, pages);
  const allowed = role === 'account_owner' || role === 'auction_manager';
  return <SpaceBetween size="l"><Tabs tabs={[
    { id: 'audit', label: 'Audit history', content: <SpaceBetween size="m"><ColumnLayout columns={2}><FormField label="Action" description="Filter by action name."><Input value={action} onChange={({ detail }) => { setAction(detail.value); setPage(1); setSelected(undefined); }} /></FormField><FormField label="Actor type"><Select selectedOption={actors.find(item => item.value === actor) || null} options={actors} onChange={({ detail }) => { setActor(detail.selectedOption.value || 'all'); setPage(1); setSelected(undefined); }} /></FormField></ColumnLayout><Table items={rows.slice((currentPage - 1) * 3, currentPage * 3)} header={<Header variant="h2" counter={`(${rows.length})`} description="Newest events first.">Audit history</Header>} empty={<Box textAlign="center">No audit events match these filters.</Box>} columnDefinitions={[
      { id: 'time', header: 'Time', cell: item => item.time }, { id: 'action', header: 'Action', cell: item => <Link href="#" onFollow={event => { event.preventDefault(); setSelected(item); }}>{item.action}</Link>, isRowHeader: true }, { id: 'actor', header: 'Actor type', cell: item => item.actor }, { id: 'subject', header: 'Subject', cell: item => item.subject },
    ]} /><SpaceBetween direction="horizontal" size="xs"><Button disabled={currentPage <= 1} onClick={() => { setPage(currentPage - 1); setSelected(undefined); }}>Previous</Button><Box>Page {currentPage} of {pages}</Box><Button disabled={currentPage >= pages} onClick={() => { setPage(currentPage + 1); setSelected(undefined); }}>Next</Button></SpaceBetween>{selected && <Container header={<Header variant="h3" actions={<Button onClick={() => setSelected(undefined)}>Close</Button>}>Event details</Header>}><ColumnLayout columns={2} variant="text-grid"><div><Box variant="awsui-key-label">Auction</Box>{auction.name}</div><div><Box variant="awsui-key-label">Action</Box>{selected.action}</div><div><Box variant="awsui-key-label">Actor type</Box>{selected.actor}</div><div><Box variant="awsui-key-label">Subject</Box>{selected.subject}</div><div><Box variant="awsui-key-label">Time</Box>{selected.time}</div><div><Box variant="awsui-key-label">Details</Box>{selected.detail}</div></ColumnLayout></Container>}</SpaceBetween> },
    { id: 'exports', label: 'CSV exports', content: <SpaceBetween size="l"><Container header={<Header variant="h2" description="Export records for this auction.">CSV exports</Header>}><SpaceBetween size="m"><FormField label="Preview staff role" description="Explore access states; this does not change your permissions."><Select selectedOption={roles.find(item => item.value === role) || null} options={roles} onChange={({ detail }) => setRole(detail.selectedOption.value || '')} /></FormField>{!allowed && <Alert type="warning">Only account owners and auction managers can export these reports.</Alert>}<Alert type="info">Downloads are disabled in this preview. The connected app exports the selected auction's data and records an audit event.</Alert><SpaceBetween direction="horizontal" size="xs"><Button disabled>Auction results CSV</Button><Button disabled>Registrations CSV</Button><Button disabled>Lot results CSV</Button></SpaceBetween></SpaceBetween></Container></SpaceBetween> },
  ]} /></SpaceBetween>;
}
const sampleAcceptedBids = [
  { lot: '001', title: 'Vintage ceramic vessel', bidder: 'Sam Patel', amount: '$120.00', time: 'May 24, 2026 · 5:50 PM' },
  { lot: '002', title: 'Oak side table', bidder: 'Jordan Miller', amount: '$275.00', time: 'May 24, 2026 · 5:47 PM' },
  { lot: '003', title: 'Framed landscape painting', bidder: 'Sam Patel', amount: '$180.00', time: 'May 24, 2026 · 5:43 PM' },
];
const sampleAttempts = [
  { lot: '001', title: 'Vintage ceramic vessel', bidder: 'Jordan Miller', amount: '$110.00', reason: 'BID_TOO_LOW', time: 'May 24, 2026 · 5:51 PM' },
  { lot: '003', title: 'Framed landscape painting', bidder: 'Maya Chen', amount: '$190.00', reason: 'LOT_CLOSED', time: 'May 24, 2026 · 5:46 PM' },
  { lot: '002', title: 'Oak side table', bidder: 'Alex Morgan', amount: '$300.00', reason: 'WINNING_LOT_LIMIT_REACHED', time: 'May 24, 2026 · 5:45 PM' },
];
function BidActivity({ auction }: { auction: Auction }) {
  const [lot, setLot] = useState('');
  const [bidder, setBidder] = useState('');
  const [reason, setReason] = useState('');
  const [selected, setSelected] = useState<typeof sampleAttempts[number]>();
  const matching = (item: { lot: string; title: string; bidder: string }) => `${item.lot} ${item.title}`.toLowerCase().includes(lot.trim().toLowerCase()) && item.bidder.toLowerCase().includes(bidder.trim().toLowerCase());
  const bids = auction.id === 'spring' ? sampleAcceptedBids.filter(matching) : [];
  const attempts = auction.id === 'spring' ? sampleAttempts.filter(item => matching(item) && (!reason || item.reason === reason)) : [];
  const reasons = [{ label: 'All reasons', value: '' }, { label: 'Bid too low', value: 'BID_TOO_LOW' }, { label: 'Lot closed', value: 'LOT_CLOSED' }, { label: 'Winning-lot limit reached', value: 'WINNING_LOT_LIMIT_REACHED' }];
  const filters = <ColumnLayout columns={2}><FormField label="Lot" description="Filter by lot number or title."><Input value={lot} onChange={({ detail }) => setLot(detail.value)} /></FormField><FormField label="Bidder" description="Filter by bidder."><Input value={bidder} onChange={({ detail }) => setBidder(detail.value)} /></FormField></ColumnLayout>;
  return <SpaceBetween size="l"><Tabs tabs={[
    { id: 'accepted', label: 'Accepted bids', content: <SpaceBetween size="m">{filters}<Table items={bids} header={<Header variant="h2" counter={`(${bids.length})`} description="Recent accepted bids for this auction.">Accepted bids</Header>} empty={<Box textAlign="center">No accepted bids match these filters.</Box>} columnDefinitions={[
      { id: 'time', header: 'Accepted', cell: item => item.time }, { id: 'lot', header: 'Lot', cell: item => `${item.lot} · ${item.title}`, isRowHeader: true }, { id: 'bidder', header: 'Bidder', cell: item => item.bidder }, { id: 'amount', header: 'Amount', cell: item => item.amount },
    ]} /></SpaceBetween> },
    { id: 'attempts', label: 'Retained rejected attempts', content: <SpaceBetween size="m"><Alert type="info">Only selected rejected attempts are retained. This is not a complete history of every rejected request.</Alert>{filters}<FormField label="Rejection reason"><Select selectedOption={reasons.find(item => item.value === reason) || null} options={reasons} onChange={({ detail }) => { setReason(detail.selectedOption.value || ''); setSelected(undefined); }} /></FormField><Table items={attempts} header={<Header variant="h2" counter={`(${attempts.length})`}>Retained rejected attempts</Header>} empty={<Box textAlign="center">No retained attempts match these filters.</Box>} columnDefinitions={[
      { id: 'time', header: 'Attempted', cell: item => item.time }, { id: 'lot', header: 'Lot', cell: item => <Link href="#" onFollow={event => { event.preventDefault(); setSelected(item); }}>{item.lot} · {item.title}</Link>, isRowHeader: true }, { id: 'bidder', header: 'Bidder', cell: item => item.bidder }, { id: 'amount', header: 'Attempted amount', cell: item => item.amount }, { id: 'reason', header: 'Reason', cell: item => item.reason.replaceAll('_', ' ').toLowerCase() },
    ]} />{selected && attempts.includes(selected) && <Container header={<Header variant="h3" actions={<Button onClick={() => setSelected(undefined)}>Close</Button>}>Attempt details</Header>}><ColumnLayout columns={2} variant="text-grid"><div><Box variant="awsui-key-label">Auction</Box>{auction.name}</div><div><Box variant="awsui-key-label">Lot</Box>{selected.lot} · {selected.title}</div><div><Box variant="awsui-key-label">Bidder</Box>{selected.bidder}</div><div><Box variant="awsui-key-label">Attempted amount</Box>{selected.amount}</div><div><Box variant="awsui-key-label">Rejection reason</Box>{selected.reason}</div><div><Box variant="awsui-key-label">Attempted</Box>{selected.time}</div></ColumnLayout></Container>}</SpaceBetween> },
  ]} /><Box color="text-body-secondary">Retained-attempt access is restricted to authorized staff roles.</Box></SpaceBetween>;
}
function LiveStatus({ state, setState, options }: { state: string; setState: (value: string) => void; options: { label: string; value: string }[] }) {
  return <Container><SpaceBetween size="s"><ColumnLayout columns={2}><div><Box variant="awsui-key-label">Last updated</Box><div>May 24, 2026 · 5:52 PM</div><StatusIndicator type={state === 'stale' ? 'warning' : 'success'}>{state === 'stale' ? 'Connection interrupted; retrying' : 'Up to date'}</StatusIndicator></div><FormField label="Preview refresh state" description="Explore how a delayed refresh is shown."><Select selectedOption={options.find(option => option.value === state) || null} options={options} onChange={({ detail }) => setState(detail.selectedOption.value || 'current')} /></FormField></ColumnLayout>{state === 'stale' && <Alert type="warning">Information may be out of date. Retrying updates; the last known values remain visible.</Alert>}</SpaceBetween></Container>;
}
function AuctionSettings({ auction, onCreate, onCancel }: { auction: Auction; onCreate?: (name: string) => void; onCancel?: () => void }) {
  const fieldId = useId();
  const [error, setError] = useState('');
  const [values, setValues] = useState<Record<string, string>>({ name: auction.name, description: onCreate ? '' : 'A curated selection of items offered in an online timed auction.', timezone: 'America/Edmonton', currency: 'CAD', preview: '', opens: '', closes: '', deposit: '', payment: '', pickup: '', shipping: '', terms: '', trigger: '120', extension: '120', max: '', premium: '10', tax: '5', paymentTerms: '', footer: '' });
  const [depositRequired, setDepositRequired] = useState(false);
  const [mode, setMode] = useState('lot');
  const [taxBase, setTaxBase] = useState('hammer_plus_premium');
  const [approval, setApproval] = useState('approval_required');
  const field = (key: string, label: string, description?: string, type?: string) => <FormField label={label} description={description} controlId={type === 'datetime-local' ? `${fieldId}-${key}` : undefined}>{type === 'datetime-local' ? <input id={`${fieldId}-${key}`} className="prototype-datetime" type="datetime-local" value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} /> : <Input type="text" inputMode={type === 'numeric' ? 'decimal' : undefined} value={values[key]} onChange={({ detail }) => setValues(current => ({ ...current, [key]: detail.value }))} />}</FormField>;
  const area = (key: string, label: string) => <FormField label={label}><Textarea rows={3} value={values[key]} onChange={({ detail }) => setValues(current => ({ ...current, [key]: detail.value }))} /></FormField>;
  const modes = [{ label: 'Lot soft close', value: 'lot' }, { label: 'Auction trailing close', value: 'auction' }, { label: 'No extension', value: 'none' }];
  const taxes = [{ label: 'Hammer price', value: 'hammer' }, { label: 'Buyer premium', value: 'premium' }, { label: 'Hammer price and buyer premium', value: 'hammer_plus_premium' }];
  const approvals = [{ label: 'Staff approval required', value: 'approval_required' }, { label: 'Automatic approval', value: 'automatic' }];
  function createDraft() {
    let validZone = true;
    try { new Intl.DateTimeFormat('en', { timeZone: values.timezone }); } catch { validZone = false; }
    if (!values.name.trim() || values.name.trim().length > 200 || !validZone || !/^[A-Z]{3}$/.test(values.currency) || !values.opens || !values.closes || !Number.isFinite(Date.parse(values.opens)) || !Number.isFinite(Date.parse(values.closes)) || Date.parse(values.closes) <= Date.parse(values.opens)) {
      setError('Enter an auction name (up to 200 characters), a valid time zone and currency, and a close time after the open time.'); return;
    }
    setError(''); onCreate?.(values.name.trim());
  }
  return <SpaceBetween size="l">
    {error && <Alert type="error">{error}</Alert>}
    <Container header={<Header variant="h2" description="Details displayed in the auction catalogue.">Auction information</Header>}><SpaceBetween size="l">
      {field('name', 'Auction name')}{area('description', 'Description')}<ColumnLayout columns={2}>{field('timezone', 'Time zone', 'IANA time zone, for example America/Edmonton.')}{field('currency', 'Currency', 'Three-letter currency code.')}</ColumnLayout><div><Box variant="awsui-key-label">Current status</Box><div>{auction.status}</div></div>
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Times are shown in the auction time zone.">Schedule</Header>}><SpaceBetween size="l">
      {field('preview', 'Preview starts', 'Optional.', 'datetime-local')}<ColumnLayout columns={2}>{field('opens', 'Bidding opens', undefined, 'datetime-local')}{field('closes', 'Bidding closes', 'Individual lots can have their own scheduled close.', 'datetime-local')}</ColumnLayout>
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Instructions and terms presented to bidders.">Bidder requirements and instructions</Header>}><SpaceBetween size="l">
      <Toggle checked={depositRequired} onChange={({ detail }) => setDepositRequired(detail.checked)}>Require a deposit</Toggle>{depositRequired ? area('deposit', 'Deposit instructions') : null}{area('terms', 'Terms and conditions')}{area('payment', 'Payment instructions')}{area('pickup', 'Pickup instructions')}{area('shipping', 'Shipping notes')}
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Choose how accepted late bids affect closing times.">Closing behavior</Header>}><SpaceBetween size="l">
      <FormField label="Closing mode"><Select selectedOption={modes.find(option => option.value === mode) || null} options={modes} onChange={({ detail }) => setMode(detail.selectedOption.value || 'none')} /></FormField>
      <Box color="text-body-secondary">{mode === 'lot' ? 'A qualifying bid extends the closing time of that lot.' : mode === 'auction' ? 'A qualifying bid extends the shared auction closing time. Lots use the auction close.' : 'Accepted bids do not extend closing times.'}</Box>
      {mode !== 'none' ? <SpaceBetween size="l"><ColumnLayout columns={2}>{field('trigger', 'Trigger window (seconds)', 'An accepted bid within this window may extend the close.', 'numeric')}{field('extension', 'Extension (seconds)', 'Added to the existing closing time.', 'numeric')}</ColumnLayout>{field('max', 'Maximum extensions', 'Leave blank for no maximum.', 'numeric')}</SpaceBetween> : null}
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Auction-specific invoice configuration.">Settlement and invoices</Header>}><SpaceBetween size="l">
      <ColumnLayout columns={2}>{field('premium', 'Buyer premium (%)', undefined, 'numeric')}{field('tax', 'Tax rate (%)', undefined, 'numeric')}</ColumnLayout>
      <FormField label="Tax applies to"><Select selectedOption={taxes.find(option => option.value === taxBase) || null} options={taxes} onChange={({ detail }) => setTaxBase(detail.selectedOption.value || 'hammer_plus_premium')} /></FormField>
      <FormField label="Invoice approval"><Select selectedOption={approvals.find(option => option.value === approval) || null} options={approvals} onChange={({ detail }) => setApproval(detail.selectedOption.value || 'approval_required')} /></FormField>{area('paymentTerms', 'Invoice payment terms')}{area('footer', 'Invoice footer')}
    </SpaceBetween></Container>
    {onCreate && <SpaceBetween direction="horizontal" size="xs"><Button variant="primary" onClick={createDraft}>Preview draft</Button><Button onClick={onCancel}>Cancel</Button></SpaceBetween>}
  </SpaceBetween>;
}
function StaffAccess() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const staff = [
    { name: 'Morgan Ellis', email: 'morgan@example.com', role: 'Account owner', status: 'Active', invitation: 'Accepted' },
    { name: 'Taylor Brooks', email: 'taylor@example.com', role: 'Auction manager', status: 'Active', invitation: 'Accepted' },
    { name: 'Riley James', email: 'riley@example.com', role: 'Finance staff', status: 'Active', invitation: 'Accepted' },
    { name: 'Casey Bell', email: 'casey@example.com', role: 'Auction manager', status: 'Invited', invitation: 'Pending' },
  ];
  const options = [{ label: 'All staff', value: 'all' }, { label: 'Active', value: 'Active' }, { label: 'Invited', value: 'Invited' }];
  const rows = staff.filter(item => (filter === 'all' || item.status === filter) && `${item.name} ${item.email} ${item.role}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <SpaceBetween size="l"><Container header={<Header variant="h2">Staff and account access</Header>}><p>Review the people who have access to this account and their roles.</p></Container><Table items={rows} header={<Header variant="h2" counter={`(${rows.length})`}>Staff members</Header>} filter={<SpaceBetween size="m"><TextFilter filteringText={query} filteringPlaceholder="Search staff by name, email, or role" onChange={({ detail }) => setQuery(detail.filteringText)} /><FormField label="Access status"><Select selectedOption={options.find(option => option.value === filter) || null} options={options} onChange={({ detail }) => setFilter(detail.selectedOption.value || 'all')} /></FormField></SpaceBetween>} empty={<Box textAlign="center">No staff members match these filters.</Box>} columnDefinitions={[
    { id: 'name', header: 'Name', isRowHeader: true, cell: item => item.name }, { id: 'email', header: 'Email', cell: item => item.email }, { id: 'role', header: 'Role', cell: item => item.role }, { id: 'status', header: 'Access status', cell: item => <StatusIndicator type={item.status === 'Active' ? 'success' : 'pending'}>{item.status}</StatusIndicator> }, { id: 'invitation', header: 'Invitation', cell: item => item.invitation },
  ]} /></SpaceBetween>;
}
function BidderLookup({ query, setQuery, selectedBidder, setSelectedBidder, onRegistration }: { query: string; setQuery: (value: string) => void; selectedBidder?: string; setSelectedBidder: (id: string | undefined) => void; onRegistration: (registration: typeof registrations[number], proof: boolean) => void }) {
  const bidders = Array.from(new Map(registrations.map(item => [item.bidderId, { id: item.bidderId, name: item.name }])).values()).filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));
  const matching = registrations.filter(item => item.bidderId === selectedBidder);
  if (selectedBidder) return <SpaceBetween size="l"><Button onClick={() => setSelectedBidder(undefined)}>Back to bidders</Button><Table items={matching} header={<Header variant="h2" counter={`(${matching.length})`} description="Registrations across auctions.">{matching[0]?.name}</Header>} empty={<Box textAlign="center">No registrations found.</Box>} columnDefinitions={[
    { id: 'auction', header: 'Auction', isRowHeader: true, cell: item => <Link href="#" onFollow={event => { event.preventDefault(); onRegistration(item, false); }}>{item.auction}</Link> }, { id: 'readiness', header: 'Readiness', cell: item => <StatusIndicator type={item.readiness === 'Ready to bid' ? 'success' : 'pending'}>{item.readiness}</StatusIndicator> }, { id: 'proof', header: 'Payment proof', cell: item => item.proof }, { id: 'date', header: 'Registered', cell: item => item.date }, { id: 'action', header: 'Review', cell: item => <SpaceBetween direction="horizontal" size="xs"><Button onClick={() => onRegistration(item, false)}>Registration</Button>{item.proof !== 'Not required' && <Button onClick={() => onRegistration(item, true)}>Proof</Button>}</SpaceBetween> },
  ]} /></SpaceBetween>;
  return <SpaceBetween size="m"><TextFilter filteringText={query} filteringPlaceholder="Search bidders by name" onChange={({ detail }) => setQuery(detail.filteringText)} /><Table items={bidders} header={<Header variant="h2" counter={`(${bidders.length})`}>Bidders</Header>} empty={<Box textAlign="center">No bidders match your search.</Box>} columnDefinitions={[
    { id: 'name', header: 'Bidder', isRowHeader: true, cell: item => <Link href="#" onFollow={event => { event.preventDefault(); setSelectedBidder(item.id); }}>{item.name}</Link> }, { id: 'registrations', header: 'Auction registrations', cell: item => registrations.filter(registration => registration.bidderId === item.id).length },
  ]} /></SpaceBetween>;
}
function RegistrationList({ title, rows, query, setQuery, onRegistration }: { title: string; rows: typeof registrations; query: string; setQuery: (value: string) => void; onRegistration: (item: typeof registrations[number]) => void }) {
  const filtered = rows.filter(item => `${item.name} ${item.auction} ${item.readiness}`.toLowerCase().includes(query.toLowerCase()));
  return <SpaceBetween size="m"><TextFilter filteringText={query} filteringPlaceholder="Find a bidder" onChange={({ detail }) => setQuery(detail.filteringText)} /><Table items={filtered} header={<Header variant="h2" counter={`(${filtered.length})`}>{title}</Header>} empty={<Box textAlign="center">No registrations found.</Box>} columnDefinitions={[
    { id: 'name', header: 'Bidder', cell: item => <Link href="#" onFollow={event => { event.preventDefault(); onRegistration(item); }}>{item.name}</Link>, isRowHeader: true }, { id: 'auction', header: 'Auction', cell: item => item.auction }, { id: 'readiness', header: 'Readiness', cell: item => <StatusIndicator type={item.readiness === 'Ready to bid' ? 'success' : 'pending'}>{item.readiness}</StatusIndicator> }, { id: 'proof', header: 'Payment proof', cell: item => item.proof }, { id: 'date', header: 'Registered', cell: item => item.date },
  ]} /></SpaceBetween>;
}
function LotDetail({ lot, auction, saved, onSave, onBack }: { lot: typeof lots[number]; auction: Auction; saved: LotDraft; onSave: (draft: LotDraft) => void; onBack: () => void }) {
  const [draft, setDraft] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [draggedImage, setDraggedImage] = useState<string>();
  const update = (key: keyof LotDraft, value: string) => { setDraft(current => ({ ...current, [key]: value })); setFeedback(''); };
  const validAmount = (value: string) => /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value);
  function save() {
    if (!draft.title.trim() || !validAmount(draft.opening) || !validAmount(draft.increment) || Number(draft.increment) <= 0) { setError('Enter a title, a valid opening bid, and an increment greater than zero.'); return; }
    onSave(draft); setEditing(false); setError(''); setFeedback('Changes saved for this session.');
  }
  function addImages(files: FileList | null) {
    if (!files) return;
    const selected = Array.from(files);
    const valid = selected.filter(file => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.size <= 5 * 1024 * 1024);
    setError(valid.length === selected.length ? '' : 'Choose JPG, PNG, or WebP images up to 5 MB each.');
    Promise.all(valid.map(file => new Promise<LotImage | null>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve({ id: crypto.randomUUID(), name: file.name, src: String(reader.result) });
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    }))).then(results => { const images = results.filter((image): image is LotImage => image !== null); if (images.length !== valid.length) setError('Some images could not be read. Select them again to retry.'); setDraft(current => ({ ...current, images: [...current.images, ...images] })); });
  }
  function moveImage(id: string, target: number) { setDraft(current => { const images = [...current.images]; const index = images.findIndex(image => image.id === id); if (index < 0 || target < 0 || target >= images.length || index === target) return current; const [image] = images.splice(index, 1); images.splice(target, 0, image); return { ...current, images }; }); }

  const recentBids = auction.id === 'spring' ? sampleAcceptedBids.filter(item => item.lot === lot.number) : [];
  const attempts = auction.id === 'spring' ? sampleAttempts.filter(item => item.lot === lot.number) : [];
  return <SpaceBetween size="l"><Button onClick={onBack}>Back to lots</Button><Tabs tabs={[
    { id: 'details', label: 'Details', content: <SpaceBetween size="l">
      {feedback && <Alert type="success" dismissible onDismiss={() => setFeedback('')}>{feedback}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError('')}>{error}</Alert>}
      <Container header={<Header variant="h2" actions={!editing ? <Button onClick={() => { setEditing(true); setFeedback(''); }}>Edit lot</Button> : undefined}>Lot details</Header>}><SpaceBetween size="l">
        {editing ? <><FormField label="Title" constraintText="Required"><Input value={draft.title} onChange={({ detail }) => update('title', detail.value)} /></FormField><FormField label="Description"><Textarea value={draft.description} onChange={({ detail }) => update('description', detail.value)} /></FormField><FormField label="Category"><Input value={draft.category} onChange={({ detail }) => update('category', detail.value)} /></FormField><ColumnLayout columns={2}><FormField label="Opening bid" description="Amount in the auction currency"><Input inputMode="decimal" value={draft.opening} onChange={({ detail }) => update('opening', detail.value)} /></FormField><FormField label="Minimum bid increment"><Input inputMode="decimal" value={draft.increment} onChange={({ detail }) => update('increment', detail.value)} /></FormField></ColumnLayout></> : <ColumnLayout columns={2} variant="text-grid"><div><Box variant="awsui-key-label">Auction</Box>{auction.name}</div><div><Box variant="awsui-key-label">Lot number</Box>{lot.number}</div><div><Box variant="awsui-key-label">Title</Box>{saved.title}</div><div><Box variant="awsui-key-label">Status</Box>{lot.status}</div><div><Box variant="awsui-key-label">Description</Box>{saved.description || 'Not provided'}</div><div><Box variant="awsui-key-label">Category</Box>{saved.category || 'Not provided'}</div><div><Box variant="awsui-key-label">Opening bid</Box>{saved.opening}</div><div><Box variant="awsui-key-label">Minimum bid increment</Box>{saved.increment}</div></ColumnLayout>}
      </SpaceBetween></Container>
      <Container header={<Header variant="h2" description="The first image is the cover image.">Image gallery</Header>}><SpaceBetween size="m">
        {editing && <FormField label="Add images" description="JPG, PNG or WebP, up to 5 MB per image."><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={event => { addImages(event.currentTarget.files); event.currentTarget.value = ''; }} /></FormField>}
        {editing && draft.images.length > 1 && <Box color="text-body-secondary">Drag images to reorder them, or choose a position for each image.</Box>}
        {draft.images.length === 0 ? <Box color="text-body-secondary">No images added.</Box> : <div className="lot-gallery">{draft.images.map((image, index) => <div className={`lot-gallery-item${draggedImage === image.id ? ' lot-gallery-dragging' : ''}`} key={image.id} draggable={editing} onDragStart={event => { if (!editing) return; setDraggedImage(image.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', image.id); }} onDragOver={event => { if (editing && draggedImage && draggedImage !== image.id) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }} onDrop={event => { event.preventDefault(); if (draggedImage) moveImage(draggedImage, index); setDraggedImage(undefined); }} onDragEnd={() => setDraggedImage(undefined)}><img src={image.src} alt={image.name} draggable={false} /><div>{index === 0 ? 'Cover · ' : ''}{image.name}</div>{editing && <SpaceBetween size="xs"><label>Position <select aria-label={`Position for ${image.name}`} value={index} onChange={event => moveImage(image.id, Number(event.target.value))}>{draft.images.map((_, position) => <option key={position} value={position}>{position + 1}{position === 0 ? ' (cover)' : ''}</option>)}</select></label><Button onClick={() => setDraft(current => ({ ...current, images: current.images.filter(item => item.id !== image.id) }))} ariaLabel={`Remove ${image.name}`}>Remove</Button></SpaceBetween>}</div>)}</div>}
      </SpaceBetween></Container>
      {editing && <SpaceBetween direction="horizontal" size="xs"><Button variant="primary" onClick={save}>Save changes</Button><Button onClick={() => { setDraft(saved); setEditing(false); setError(''); }}>Cancel</Button></SpaceBetween>}
      {lot.status === 'Finalizing' && <Alert type={lot.stuck ? 'warning' : 'info'} header={lot.stuck ? 'Stuck finalizing' : 'Finalizing'}>Bidding has closed and the final outcome is pending.{lot.stuck ? ' The outcome is delayed; investigate the close worker using operational monitoring.' : ''}</Alert>}
    </SpaceBetween> },
    { id: 'bidding', label: 'Bidding', content: <SpaceBetween size="l"><Container header={<Header variant="h2">Bidding summary</Header>}><ColumnLayout columns={2} variant="text-grid"><div><Box variant="awsui-key-label">Current bid</Box><div>{lot.current}</div></div><div><Box variant="awsui-key-label">Next required bid</Box><div>{lot.next}</div></div><div><Box variant="awsui-key-label">Opening bid</Box><div>{lot.opening}</div></div><div><Box variant="awsui-key-label">Current increment</Box><div>{lot.increment}</div></div><div><Box variant="awsui-key-label">Scheduled close</Box><div>{lot.scheduled}</div></div><div><Box variant="awsui-key-label">Effective close</Box><div>{lot.effective}</div></div><div><Box variant="awsui-key-label">Extension</Box><div>{lot.extension}</div></div><div><Box variant="awsui-key-label">Bids</Box><div>{lot.bids}</div></div></ColumnLayout></Container><Table items={recentBids} header={<Header variant="h2" counter={`(${recentBids.length})`} description="Recent accepted bids; the total is shown in the bidding summary.">Recent accepted bids</Header>} empty={<Box textAlign="center">No recent accepted bids to show.</Box>} columnDefinitions={[{ id: 'time', header: 'Accepted', cell: item => item.time, isRowHeader: true }, { id: 'bidder', header: 'Bidder', cell: item => item.bidder }, { id: 'amount', header: 'Amount', cell: item => item.amount }]} /></SpaceBetween> },
    { id: 'activity', label: 'Activity', content: <SpaceBetween size="l"><Alert type="info">Only selected rejected attempts are retained; this is not a complete history of rejected requests.</Alert><Table items={attempts} header={<Header variant="h2" counter={`(${attempts.length})`}>Retained rejected attempts</Header>} empty={<Box textAlign="center">No retained rejected attempts for this lot.</Box>} columnDefinitions={[{ id: 'time', header: 'Attempted', cell: item => item.time, isRowHeader: true }, { id: 'bidder', header: 'Bidder', cell: item => item.bidder }, { id: 'amount', header: 'Attempted amount', cell: item => item.amount }, { id: 'reason', header: 'Reason', cell: item => item.reason.replaceAll('_', ' ').toLowerCase() }]} /></SpaceBetween> },
  ]} /></SpaceBetween>;
}
function contrastColor(hex: string) {
  const rgb = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}
function GlobalSettings({ saved, onSave }: { saved: typeof initialBusinessSettings; onSave: (settings: typeof initialBusinessSettings) => void }) {
  const [values, setValues] = useState(saved);
  const [logoError, setLogoError] = useState('');
  const [heroError, setHeroError] = useState('');
  const [feedback, setFeedback] = useState('');
  const update = (key: keyof typeof initialBusinessSettings, value: string) => { setValues(current => ({ ...current, [key]: value })); setFeedback(''); };
  const invalidRate = (value: string) => value !== '' && (!/^(?:\d+)(?:\.\d{1,4})?$/.test(value) || Number(value) > 100);
  const invalidEmail = values.email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email);
  const invalidWebsite = values.website !== '' && !/^https?:\/\/[^\s]+$/i.test(values.website);
  const invalidUrl = (value: string) => value !== '' && !/^https?:\/\/[^\s]+$/i.test(value);
  const invalidDisplayUrl = [values.helpUrl, values.termsUrl, values.privacyUrl, values.instagramUrl, values.facebookUrl].some(invalidUrl);
  let invalidTimezone = false;
  try { new Intl.DateTimeFormat('en', { timeZone: values.timezone }); } catch { invalidTimezone = true; }
  const timezones = Array.from(new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), values.timezone])).filter(Boolean).sort().map(value => ({ label: value, value }));
  const currencyNames = new Intl.DisplayNames(['en'], { type: 'currency' });
  const currencies = Array.from(new Set([...Intl.supportedValuesOf('currency'), values.currency])).filter(Boolean).sort().map(value => ({ label: `${value} — ${currencyNames.of(value) || value}`, value }));
  const validColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);
  const colorsValid = [values.siteHeaderColor, values.siteAccentColor, values.siteBackgroundColor].every(validColor);
  const invalid = !colorsValid || invalidDisplayUrl || (!!values.heroImage && !values.heroAlt.trim()) || !values.businessName.trim() || invalidEmail || invalidWebsite || invalidTimezone || !/^[A-Z]{3}$/.test(values.currency) || invalidRate(values.premium) || invalidRate(values.tax) || (values.tax !== '' && !values.base) || (values.terms !== '' && !values.terms.trim());
  const complete = values.premium !== '' && values.tax !== '' && values.base !== '' && values.approval !== '' && values.terms.trim() !== '';
  const bases = [{ label: 'Hammer', value: 'hammer' }, { label: 'Buyer premium', value: 'premium' }, { label: 'Hammer and buyer premium', value: 'hammer_plus_premium' }];
  const approvals = [{ label: 'Staff approval required', value: 'approval_required' }, { label: 'Automatic approval', value: 'automatic' }];
  const aiOptions = [{ label: 'Everyone', value: 'everyone' }, { label: 'Signed-in bidders only', value: 'signed_in' }, { label: 'Signed-out visitors only', value: 'signed_out' }, { label: 'Off', value: 'off' }];
  const sortOptions = [{ label: 'Lot number', value: 'lot_number' }, { label: 'Closing soonest', value: 'closing' }, { label: 'Title', value: 'title' }];
  return <SpaceBetween size="l">
    <Tabs tabs={[{ id: 'business', label: 'Business', content: <SpaceBetween size="l">
    <Container header={<Header variant="h2" description="Identify your auction business to bidders.">Business identity</Header>}><SpaceBetween size="l">
      <FormField label="Auctioneer name" errorText={!values.businessName.trim() ? 'Enter an auctioneer name.' : undefined}><Input value={values.businessName} onChange={({ detail }) => update('businessName', detail.value)} /></FormField>
      <FormField label="Tagline" description="Optional short description of your business."><Input value={values.tagline} onChange={({ detail }) => update('tagline', detail.value)} /></FormField>
      <FormField label="Legal business name" description="Optional; use when different from your public name."><Input value={values.legalName} onChange={({ detail }) => update('legalName', detail.value)} /></FormField>
      <FormField label="Logo" description="PNG, JPEG or WebP, up to 2 MiB." errorText={logoError}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { setLogoError('Choose a PNG, JPEG or WebP image up to 2 MiB.'); return; } setLogoError(''); const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === 'string') update('logo', reader.result); }; reader.onerror = () => setLogoError('The image could not be read.'); reader.readAsDataURL(file); }} /></FormField>
      {values.logo && <SpaceBetween size="s"><img src={values.logo} alt="Auctioneer logo" className="business-logo" /><Button onClick={() => { update('logo', ''); setLogoError(''); }}>Remove logo</Button></SpaceBetween>}
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Contact information and location for bidders.">Contact and location</Header>}><SpaceBetween size="l">
      <ColumnLayout columns={2}><FormField label="Public email" errorText={invalidEmail ? 'Enter a valid email address.' : undefined}><Input type="email" value={values.email} onChange={({ detail }) => update('email', detail.value)} /></FormField><FormField label="Public phone"><Input inputMode="tel" value={values.phone} onChange={({ detail }) => update('phone', detail.value)} /></FormField></ColumnLayout>
      <FormField label="Website" description="Include https:// or http://." errorText={invalidWebsite ? 'Enter a complete website address.' : undefined}><Input value={values.website} onChange={({ detail }) => update('website', detail.value)} /></FormField>
      <FormField label="Business address"><Textarea value={values.address} onChange={({ detail }) => update('address', detail.value)} /></FormField>
      <FormField label="Default pickup instructions" description="Use for recurring pickup arrangements; auction-specific instructions can differ."><Textarea value={values.pickup} onChange={({ detail }) => update('pickup', detail.value)} /></FormField>
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Preferred time zone and currency.">Regional defaults</Header>}><ColumnLayout columns={2}>
      <FormField label="Time zone" errorText={invalidTimezone ? 'Select a valid time zone.' : undefined}><Select filteringType="auto" filteringPlaceholder="Search time zones" selectedOption={timezones.find(option => option.value === values.timezone) || null} options={timezones} onChange={({ detail }) => update('timezone', detail.selectedOption.value || '')} /></FormField>
      <FormField label="Currency" errorText={!/^[A-Z]{3}$/.test(values.currency) ? 'Select a currency.' : undefined}><Select filteringType="auto" filteringPlaceholder="Search currencies" selectedOption={currencies.find(option => option.value === values.currency) || null} options={currencies} onChange={({ detail }) => update('currency', detail.selectedOption.value || '')} /></FormField>
    </ColumnLayout></Container>
    </SpaceBetween> }, { id: 'bidder-site', label: 'Bidder website', content: <SpaceBetween size="l">
    <Container header={<Header variant="h2" description="Choose colors for the public bidder website.">Colors</Header>}><SpaceBetween size="l">
      <ColumnLayout columns={3}>{([['siteHeaderColor', 'Header'], ['siteAccentColor', 'Buttons'], ['siteBackgroundColor', 'Page background']] as const).map(([key, label]) => <FormField key={key} label={label} description="Six-digit hex color, for example #34473a." errorText={!validColor(values[key]) ? 'Enter a color in the format #RRGGBB.' : undefined}><div className="site-color-control"><input type="color" aria-label={`${label} color picker`} value={validColor(values[key]) ? values[key] : '#000000'} onChange={event => update(key, event.target.value)} /><Input ariaLabel={`${label} hex color`} value={values[key]} onChange={({ detail }) => update(key, detail.value)} /></div></FormField>)}</ColumnLayout>
      {colorsValid && <div className="site-theme-preview" style={{ backgroundColor: values.siteBackgroundColor, color: contrastColor(values.siteBackgroundColor) }}><div className="site-theme-preview-header" style={{ backgroundColor: values.siteHeaderColor, color: contrastColor(values.siteHeaderColor) }}>{values.businessName || 'Auction house'} <span>Auctions · About · Contact</span></div><div className="site-theme-preview-content"><strong>Discover our auctions</strong><p>Preview of your bidder website colors.</p><span className="site-theme-preview-button" style={{ backgroundColor: values.siteAccentColor, color: contrastColor(values.siteAccentColor) }}>View lots</span></div></div>}
      <Box color="text-body-secondary">Preview text switches between light and dark for readability. Review all website content for contrast before publishing.</Box>
      <Button onClick={() => { setValues(current => ({ ...current, siteHeaderColor: initialBusinessSettings.siteHeaderColor, siteAccentColor: initialBusinessSettings.siteAccentColor, siteBackgroundColor: initialBusinessSettings.siteBackgroundColor })); setFeedback(''); }}>Reset colors</Button>
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Choose who can see the bidder assistant when it becomes available.">AI assistant</Header>}><SpaceBetween size="l">
      <FormField label="AI availability"><Select selectedOption={aiOptions.find(option => option.value === values.aiVisibility) || null} options={aiOptions} onChange={({ detail }) => update('aiVisibility', detail.selectedOption.value || 'off')} /></FormField>
      {values.aiVisibility !== 'off' && <FormField label="Welcome message" description="Optional greeting shown when the assistant opens."><Textarea value={values.aiGreeting} onChange={({ detail }) => update('aiGreeting', detail.value)} /></FormField>}
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Set the first impression and default lot order.">Browsing</Header>}><SpaceBetween size="l">
      <FormField label="Announcement" description="Optional short message for visitors, such as a pickup reminder."><Input value={values.siteAnnouncement} onChange={({ detail }) => update('siteAnnouncement', detail.value)} /></FormField>
      <FormField label="Default lot order"><Select selectedOption={sortOptions.find(option => option.value === values.catalogueSort) || null} options={sortOptions} onChange={({ detail }) => update('catalogueSort', detail.selectedOption.value || 'lot_number')} /></FormField>
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Content for the auction catalogue home page.">Home page</Header>}><SpaceBetween size="l">
      <FormField label="Home page heading" description="Leave blank to use the featured auction title."><Input value={values.homeHeading} onChange={({ detail }) => update('homeHeading', detail.value)} /></FormField>
      <FormField label="Introduction" description="Leave blank to use the featured auction description."><Textarea value={values.homeIntro} onChange={({ detail }) => update('homeIntro', detail.value)} /></FormField>
      <FormField label="Home page image" description="PNG, JPEG or WebP, up to 2 MiB." errorText={heroError}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { setHeroError('Choose a PNG, JPEG or WebP image up to 2 MiB.'); return; } setHeroError(''); const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === 'string') update('heroImage', reader.result); }; reader.onerror = () => setHeroError('The image could not be read.'); reader.readAsDataURL(file); }} /></FormField>
      {values.heroImage && <SpaceBetween size="s"><img src={values.heroImage} alt={values.heroAlt || 'Selected home page image'} className="business-hero-image" /><FormField label="Image description" description="Describe the image for people who cannot see it." errorText={!values.heroAlt.trim() ? 'Enter an image description.' : undefined}><Input value={values.heroAlt} onChange={({ detail }) => update('heroAlt', detail.value)} /></FormField><Button onClick={() => { update('heroImage', ''); setHeroError(''); }}>Remove image</Button></SpaceBetween>}
    </SpaceBetween></Container>
    <Container header={<Header variant="h2" description="Introduce your business and provide useful links to bidders.">About and footer</Header>}><SpaceBetween size="l">
      <FormField label="About your auction house"><Textarea value={values.about} onChange={({ detail }) => update('about', detail.value)} /></FormField>
      <FormField label="Footer message"><Textarea value={values.footerMessage} onChange={({ detail }) => update('footerMessage', detail.value)} /></FormField>
      {([['helpUrl', 'Bidding help URL'], ['termsUrl', 'Terms of service URL'], ['privacyUrl', 'Privacy policy URL'], ['instagramUrl', 'Instagram URL'], ['facebookUrl', 'Facebook URL']] as const).map(([key, label]) => <FormField key={key} label={label} description="Optional. Include https:// or http://." errorText={invalidUrl(values[key]) ? 'Enter a complete website address.' : undefined}><Input value={values[key]} onChange={({ detail }) => update(key, detail.value)} /></FormField>)}
      <Box color="text-body-secondary">The auctioneer name, tagline, logo, and public contact details are managed under Business.</Box>
    </SpaceBetween></Container>
    </SpaceBetween> }, { id: 'settlement', label: 'Settlement', content: <SpaceBetween size="l">
    <Container header={<Header variant="h2" description="Settlement preferences for new auctions.">Settlement defaults</Header>}><SpaceBetween size="l">
      <StatusIndicator type={complete ? 'success' : 'pending'}>{complete ? 'Example configuration complete' : 'Configuration incomplete'}</StatusIndicator>
      <ColumnLayout columns={2}><FormField label="Buyer premium (%)" description="Leave blank if not configured." errorText={invalidRate(values.premium) ? 'Enter a rate from 0 to 100 with up to four decimal places.' : undefined}><Input value={values.premium} inputMode="decimal" onChange={({ detail }) => update('premium', detail.value)} /></FormField><FormField label="Tax rate (%)" description="Zero is different from an unconfigured rate." errorText={invalidRate(values.tax) ? 'Enter a rate from 0 to 100 with up to four decimal places.' : undefined}><Input value={values.tax} inputMode="decimal" onChange={({ detail }) => update('tax', detail.value)} /></FormField></ColumnLayout>
      <FormField label="Tax applies to" errorText={values.tax !== '' && !values.base ? 'Select a tax base.' : undefined}><Select placeholder="Not configured" selectedOption={bases.find(item => item.value === values.base) || null} options={bases} onChange={({ detail }) => update('base', detail.selectedOption.value || '')} /></FormField>
      <FormField label="Invoice approval"><Select placeholder="Not configured" selectedOption={approvals.find(item => item.value === values.approval) || null} options={approvals} onChange={({ detail }) => update('approval', detail.selectedOption.value || '')} /></FormField>
      <FormField label="Payment terms" description="Required for a ready auction." errorText={values.terms !== '' && !values.terms.trim() ? 'Payment terms cannot contain only spaces.' : undefined}><Textarea value={values.terms} onChange={({ detail }) => update('terms', detail.value)} /></FormField>
      <FormField label="Invoice footer" description="Optional."><Textarea value={values.footer} onChange={({ detail }) => update('footer', detail.value)} /></FormField>
    </SpaceBetween></Container>
    </SpaceBetween> }]} />
    {invalid && <Alert type="warning">Check the highlighted fields in each settings tab before saving.</Alert>}
    {feedback && <Alert type="success">{feedback}</Alert>}<SpaceBetween direction="horizontal" size="xs"><Button variant="primary" disabled={invalid} onClick={() => { onSave(values); setFeedback('Settings saved for this visit.'); }}>Save settings</Button><Button onClick={() => { setValues(saved); setLogoError(''); setHeroError(''); setFeedback('Changes discarded.'); }}>Discard changes</Button></SpaceBetween>
  </SpaceBetween>;
}
function RegistrationDetail({ registration, initialTab, onBack }: { registration: typeof registrations[number]; initialTab: string; onBack: () => void }) {
  const [detailTab, setDetailTab] = useState(initialTab);
  const [status, setStatus] = useState(registration.readiness === 'Awaiting approval' ? 'Pending approval' : 'Approved');
  const [previousStatus, setPreviousStatus] = useState(status);
  const [proof, setProof] = useState(registration.proof);
  const [limit, setLimit] = useState('Unlimited');
  const [limitInput, setLimitInput] = useState('');
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const ready = status === 'Approved' && (proof === 'Verified' || proof === 'Not required') && limit !== '0';
  const readiness = ready ? 'Ready to bid' : status !== 'Approved' ? status : limit === '0' ? 'Winning-lot limit reached' : proof === 'Pending review' ? 'Awaiting proof review' : 'Awaiting proof';
  const record = (description: string) => { setHistory(current => [description, ...current]); setMessage(description + '.'); setReason(''); };
  const decide = (next: string) => { if ((next === 'Rejected' || next === 'Blocked') && !reason.trim()) { setMessage('Enter a reason before continuing.'); return; } if (next === 'Blocked') setPreviousStatus(status); setStatus(next); record(`Registration ${next.toLowerCase()}${reason.trim() ? `: ${reason.trim()}` : ''}`); };
  const review = (next: string) => { if (next !== 'Verified' && !reason.trim()) { setMessage('Enter a reason before continuing.'); return; } setProof(next); record(`Proof ${next.toLowerCase()}${reason.trim() ? `: ${reason.trim()}` : ''}`); };
  return <SpaceBetween size="l"><Button onClick={onBack}>Back to list</Button>
    {message && <Alert type={message.startsWith('Enter') ? 'error' : 'success'} dismissible onDismiss={() => setMessage('')}>{message}</Alert>}
    <Container header={<Header variant="h2" description="Registration for this auction">Bidder readiness</Header>}><SpaceBetween size="m"><StatusIndicator type={ready ? 'success' : 'pending'}>{readiness}</StatusIndicator><Box color="text-body-secondary">{ready ? 'All illustrated requirements are met.' : `Not ready: ${readiness.toLowerCase()}.`}</Box><ColumnLayout columns={2} variant="text-grid"><div><Box variant="awsui-key-label">Auction</Box>{registration.auction}</div><div><Box variant="awsui-key-label">Registered</Box>{registration.date}</div><div><Box variant="awsui-key-label">Payment proof</Box>{proof}</div><div><Box variant="awsui-key-label">Winning lots / limit</Box>0 / {limit}</div></ColumnLayout></SpaceBetween></Container>
    <Tabs activeTabId={detailTab} onChange={({ detail }) => setDetailTab(detail.activeTabId)} tabs={[
      { id: 'registration', label: 'Registration', content: <Container header={<Header variant="h2">Registration decisions</Header>}><SpaceBetween size="m"><div><Box variant="awsui-key-label">Status</Box>{status}</div><FormField label="Reason" description="Required when rejecting or blocking."><Textarea value={reason} onChange={({ detail }) => setReason(detail.value)} /></FormField><SpaceBetween direction="horizontal" size="xs"><Button disabled={status === 'Approved' || status === 'Blocked'} onClick={() => decide('Approved')}>Approve</Button><Button disabled={status === 'Rejected' || status === 'Blocked'} onClick={() => decide('Rejected')}>Reject</Button><Button disabled={status === 'Blocked'} onClick={() => decide('Blocked')}>Block</Button><Button disabled={status !== 'Blocked'} onClick={() => { setStatus(previousStatus); record('Registration unblocked'); }}>Unblock</Button></SpaceBetween><FormField label="Winning-lot limit" description="Enter a non-negative whole number, including zero, or leave blank for unlimited."><Input inputMode="numeric" value={limitInput} placeholder="Unlimited" onChange={({ detail }) => setLimitInput(detail.value)} /></FormField><Button disabled={limitInput !== '' && !/^\d+$/.test(limitInput)} onClick={() => { const next = limitInput === '' ? 'Unlimited' : String(Number(limitInput)); setLimit(next); record(`Winning-lot limit changed to ${next}`); }}>Update limit</Button></SpaceBetween></Container> },
      { id: 'proof', label: 'Payment proof', content: <Container header={<Header variant="h2" description="Review proof in the context of this auction registration.">Payment proof</Header>}><SpaceBetween size="m"><div><Box variant="awsui-key-label">Proof status</Box>{proof}</div><Button disabled>View proof</Button><Box color="text-body-secondary">An authorized document view opens the private proof.</Box>{proof === 'Pending review' && <SpaceBetween size="m"><FormField label="Review reason" description="Required for rejection or resubmission."><Textarea value={reason} onChange={({ detail }) => setReason(detail.value)} /></FormField><SpaceBetween direction="horizontal" size="xs"><Button onClick={() => review('Verified')}>Verify</Button><Button onClick={() => review('Rejected')}>Reject</Button><Button onClick={() => review('Resubmission requested')}>Request resubmission</Button></SpaceBetween></SpaceBetween>}<Header variant="h3">Review history</Header>{history.filter(item => item.startsWith('Proof')).length ? history.filter(item => item.startsWith('Proof')).map((item, index) => <div key={index}>{item}</div>) : <Box color="text-body-secondary">No review decisions.</Box>}</SpaceBetween></Container> },
      { id: 'activity', label: 'Activity', content: <Container header={<Header variant="h2">Registration activity</Header>}>{history.length ? <SpaceBetween size="s">{history.map((item, index) => <div key={index}>{item}</div>)}</SpaceBetween> : <p>No actions yet.</p>}</Container> },
    ]} /></SpaceBetween>;
}
function Metric({ label, value, detail }: { label: string; value: string; detail: string }) { return <div><Box variant="awsui-key-label">{label}</Box><div className="metric-value">{value}</div><Box color="text-body-secondary">{detail}</Box></div>; }
function ReviewItem({ title, count, description, onClick }: { title: string; count: string; description: string; onClick: () => void }) { return <div className="review-item"><div><Link href="#" onFollow={event => { event.preventDefault(); onClick(); }}>{title}</Link><Box color="text-body-secondary">{description}</Box></div><span className="review-count">{count}</span></div>; }
ReactDOM.createRoot(document.getElementById('root')!).render(<Prototype />);
