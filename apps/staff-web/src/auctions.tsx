import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, ColumnLayout, Container, FormField, Header, Input, Link, SpaceBetween, Textarea, Spinner, StatusIndicator, Table, Tabs, TextFilter } from '@cloudscape-design/components';
import { LotsPage } from './lots.tsx';
import { Publication } from './publication.tsx';
import { safeApiErrorMessage, type StaffApiClient } from './api-client.ts';
import { auctionTime, createDraftAuction, draftCreateError, draftPayload, startAuctionLoad, type DraftAuctionInput, type StaffAuction } from './auctions-contract.ts';

type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

export function AuctionsPage({ api, tenantId, role }: { api: StaffApiClient; tenantId: string; role: string }) {
  const canPublish = role === 'account_owner' || role === 'auction_manager';
  const [publicationNotice, setPublicationNotice] = useState('');
  const cancelLoad = useRef<() => void>(() => {});
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState('');
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<LoadState<StaffAuction[] | StaffAuction>>({ status: 'loading' });

  useEffect(() => {
    setState({ status: 'loading' });
    cancelLoad.current = startAuctionLoad(api, tenantId, selected,
      data => setState({ status: 'ready', data }),
      error => setState({ status: 'error', message: safeApiErrorMessage(error) }));
    return () => cancelLoad.current();
  }, [api, tenantId, selected, retry]);

  return <SpaceBetween size="l">
    {publicationNotice && <Alert type="info" dismissible onDismiss={() => setPublicationNotice('')}>{publicationNotice}</Alert>}
    {editing && state.status === 'ready' && !Array.isArray(state.data) && <DraftForm api={api} tenantId={tenantId} auction={state.data} onCancel={() => setEditing(false)} onCreated={() => { setEditing(false); setRetry(value => value + 1); }} />}
    {creating && <DraftForm api={api} tenantId={tenantId} onCancel={() => { setCreating(false); setRetry(value => value + 1); }} onCreated={id => { setCreating(false); setSelected(id); }} />}
    {!creating && !editing && selected && <Button onClick={() => { cancelLoad.current(); setState({ status: 'loading' }); setSelected(undefined); }}>Back to auctions</Button>}
    {!creating && !editing && (state.status === 'loading' ? <Container><SpaceBetween direction="horizontal" size="s"><Spinner /><span>Loading {selected ? 'auction' : 'auctions'}</span></SpaceBetween></Container> : state.status === 'error' ? <Alert type="error" action={<Button onClick={() => { cancelLoad.current(); setState({ status: 'loading' }); setRetry(value => value + 1); }}>Retry</Button>}>{state.message}</Alert> : Array.isArray(state.data) ? <SpaceBetween size="l">
      <Header variant="h1" actions={<SpaceBetween direction="horizontal" size="xs"><Button onClick={() => { cancelLoad.current(); setState({ status: 'loading' }); setRetry(value => value + 1); }}>Refresh</Button><Button variant="primary" onClick={() => setCreating(true)}>Create draft auction</Button></SpaceBetween>}>Auctions</Header>
      <Table filter={<TextFilter filteringText={query} filteringPlaceholder="Find auctions" onChange={({ detail }) => setQuery(detail.filteringText)} />} items={state.data.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()))} header={<Header variant="h2" counter={`(${state.data.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase())).length})`}>All auctions</Header>} empty={<Box textAlign="center">{query.trim() ? 'No auctions match your search.' : 'No auctions found.'}</Box>} columnDefinitions={[
        { id: 'title', header: 'Auction', isRowHeader: true, cell: item => <Link href="#" onFollow={event => { event.preventDefault(); cancelLoad.current(); setState({ status: 'loading' }); setSelected(item.auctionId); }}>{item.title}</Link> },
        { id: 'status', header: 'Status', cell: item => <StatusIndicator type={item.status === 'open' ? 'in-progress' : item.status === 'draft' ? 'pending' : 'stopped'}>{item.status}</StatusIndicator> },
        { id: 'opens', header: 'Bidding opens', cell: item => `${auctionTime(item.biddingOpensAt, item.timezone)} (${item.timezone})` },
        { id: 'closes', header: 'Scheduled close', cell: item => `${auctionTime(item.biddingClosesAt, item.timezone)} (${item.timezone})` },
      ]} />
    </SpaceBetween> : <SpaceBetween size="l"><Header variant="h1" description={state.data.description || undefined} actions={<SpaceBetween direction="horizontal" size="xs"><Button onClick={() => { cancelLoad.current(); setState({ status: 'loading' }); setRetry(value => value + 1); }}>Refresh</Button>{state.data.status === 'draft' && <Button onClick={() => setEditing(true)}>Edit draft</Button>}</SpaceBetween>}>{state.data.title}</Header><Tabs tabs={[{ id: 'overview', label: 'Overview', content: <Container header={<Header variant="h2">Auction information</Header>}><ColumnLayout columns={2} variant="text-grid">
      <div><Box variant="awsui-key-label">Status</Box>{state.data.status}</div><div><Box variant="awsui-key-label">Currency</Box>{state.data.currency}</div>
      <div><Box variant="awsui-key-label">Bidding opens</Box>{auctionTime(state.data.biddingOpensAt, state.data.timezone)} ({state.data.timezone})</div><div><Box variant="awsui-key-label">Scheduled close</Box>{auctionTime(state.data.biddingClosesAt, state.data.timezone)} ({state.data.timezone})</div>
      <div><Box variant="awsui-key-label">Effective close</Box>{state.data.effectiveCloseAt ? `${auctionTime(state.data.effectiveCloseAt, state.data.timezone)} (${state.data.timezone})` : '—'}</div>
    </ColumnLayout></Container> }, ...(canPublish ? [{ id: 'publication', label: 'Publication', content: <Publication api={api} tenantId={tenantId} auctionId={state.data.auctionId} status={state.data.status} onPublished={message => { setPublicationNotice(message); setRetry(value => value + 1); }} /> }] : []), { id: 'lots', label: 'Lots', content: <LotsPage key={`${tenantId}:${state.data.auctionId}`} api={api} tenantId={tenantId} auctionId={state.data.auctionId} timezone={state.data.timezone} currency={state.data.currency} auctionStatus={state.data.status} canPublish={canPublish} /> }, { id: 'bidders', label: 'Bidders', disabled: true }, { id: 'activity', label: 'Bids & activity', disabled: true }, { id: 'settings', label: 'Settings', disabled: true }]} /></SpaceBetween>)}
  </SpaceBetween>;
}

function DraftForm({ api, tenantId, auction, onCancel, onCreated }: { api: StaffApiClient; tenantId: string; auction?: StaffAuction; onCancel: () => void; onCreated: (id: string) => void }) {
  const [input, setInput] = useState<DraftAuctionInput>(auction ? { title: auction.title, description: auction.description || '', currency: auction.currency, opens: auction.biddingOpensAt.slice(0, 23), closes: auction.biddingClosesAt.slice(0, 23) } : { title: '', description: '', currency: '', opens: '', closes: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const field = (name: keyof DraftAuctionInput, value: string) => setInput(current => ({ ...current, [name]: value }));
  async function submit() {
    if (submitting.current) return;
    try { draftPayload(input); } catch (error) { setError(error instanceof Error ? error.message : 'Check the draft details.'); return; }
    submitting.current = true;
    setPending(true);
    setError('');
    try {
      if (auction) {
        await api.put(`/staff/tenants/${encodeURIComponent(tenantId)}/auctions/${encodeURIComponent(auction.auctionId)}`, { ...draftPayload(input), expectedVersion: auction.editVersion });
        onCreated(auction.auctionId); return;
      }
      const result = await createDraftAuction(api, tenantId, input);
      if (!result.auction?.auctionId) throw new Error('Invalid response');
      onCreated(result.auction.auctionId);
    } catch (error) { setError(auction ? 'Save failed or its result is uncertain. Return to the auction and refresh before trying again.' : draftCreateError(error)); }
    finally { submitting.current = false; setPending(false); }
  }
  return <Container header={<Header variant="h1" description="Times are entered in UTC.">{auction ? 'Edit draft auction' : 'Create draft auction'}</Header>}><SpaceBetween size="m">
    {error && <Alert type="error">{error}</Alert>}
    <FormField label="Title"><Input value={input.title} onChange={({ detail }) => field('title', detail.value)} disabled={pending} /></FormField>
    <FormField label="Description (optional)"><Textarea value={input.description} onChange={({ detail }) => field('description', detail.value)} disabled={pending} /></FormField>
    <FormField label="Currency" description="Three uppercase letters, for example CAD."><Input value={input.currency} onChange={({ detail }) => field('currency', detail.value)} disabled={pending} /></FormField>
    <div><label htmlFor="draft-opens">Bidding opens (UTC)</label><br /><input id="draft-opens" type="datetime-local" step="0.001" value={input.opens} onChange={event => field('opens', event.target.value)} disabled={pending} /></div>
    <div><label htmlFor="draft-closes">Bidding closes (UTC)</label><br /><input id="draft-closes" type="datetime-local" step="0.001" value={input.closes} onChange={event => field('closes', event.target.value)} disabled={pending} />{auction && <div>Changing this time also sets the auction's effective close to that time. Existing lot schedules stay unchanged.</div>}</div>
    <SpaceBetween direction="horizontal" size="xs"><Button onClick={onCancel} disabled={pending}>Check existing drafts</Button><Button variant="primary" loading={pending} disabled={pending} onClick={() => void submit()}>{auction ? 'Save changes' : 'Create draft'}</Button></SpaceBetween>
  </SpaceBetween></Container>;
}
