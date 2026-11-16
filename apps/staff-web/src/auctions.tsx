import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, ColumnLayout, Container, FormField, Header, Input, Link, SpaceBetween, Textarea, Spinner, Table, TextFilter } from '@cloudscape-design/components';
import { safeApiErrorMessage, type StaffApiClient } from './api-client.ts';
import { auctionTime, createDraftAuction, draftCreateError, draftPayload, loadAuction, loadAuctions, type DraftAuctionInput, type StaffAuction } from './auctions-contract.ts';

type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

export function AuctionsPage({ api, tenantId }: { api: StaffApiClient; tenantId: string }) {
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState('');
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<LoadState<StaffAuction[] | StaffAuction>>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    const request = selected ? loadAuction(api, tenantId, selected).then(result => result.auction) : loadAuctions(api, tenantId).then(result => result.auctions);
    void request.then(data => { if (active) setState({ status: 'ready', data }); }).catch((error: unknown) => { if (active) setState({ status: 'error', message: safeApiErrorMessage(error) }); });
    return () => { active = false; };
  }, [api, tenantId, selected, retry]);

  return <SpaceBetween size="l">
    {creating && <DraftForm api={api} tenantId={tenantId} onCancel={() => { setCreating(false); setRetry(value => value + 1); }} onCreated={id => { setCreating(false); setSelected(id); }} />}
    {!creating && selected && <Button onClick={() => { setState({ status: 'loading' }); setSelected(undefined); }}>Back to auctions</Button>}
    {!creating && (state.status === 'loading' ? <Container><SpaceBetween direction="horizontal" size="s"><Spinner /><span>Loading {selected ? 'auction' : 'auctions'}</span></SpaceBetween></Container> : state.status === 'error' ? <Alert type="error" action={<Button onClick={() => setRetry(value => value + 1)}>Retry</Button>}>{state.message}</Alert> : Array.isArray(state.data) ? <SpaceBetween size="l">
      <TextFilter filteringText={query} filteringPlaceholder="Find auctions" onChange={({ detail }) => setQuery(detail.filteringText)} />
      <Table items={state.data.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()))} header={<Header variant="h1" actions={<Button variant="primary" onClick={() => setCreating(true)}>Create draft auction</Button>}>Auctions</Header>} empty={<Box textAlign="center">{query.trim() ? 'No auctions match your search.' : 'No auctions found.'}</Box>} columnDefinitions={[
        { id: 'title', header: 'Auction', isRowHeader: true, cell: item => <Link href="#" onFollow={event => { event.preventDefault(); setState({ status: 'loading' }); setSelected(item.auctionId); }}>{item.title}</Link> },
        { id: 'status', header: 'Status', cell: item => item.status },
        { id: 'opens', header: 'Bidding opens', cell: item => `${auctionTime(item.biddingOpensAt, item.timezone)} (${item.timezone})` },
        { id: 'closes', header: 'Scheduled close', cell: item => `${auctionTime(item.biddingClosesAt, item.timezone)} (${item.timezone})` },
      ]} />
    </SpaceBetween> : <Container header={<Header variant="h1" description={state.data.description || undefined}>{state.data.title}</Header>}><ColumnLayout columns={2} variant="text-grid">
      <div><Box variant="awsui-key-label">Status</Box>{state.data.status}</div><div><Box variant="awsui-key-label">Currency</Box>{state.data.currency}</div>
      <div><Box variant="awsui-key-label">Bidding opens</Box>{auctionTime(state.data.biddingOpensAt, state.data.timezone)} ({state.data.timezone})</div><div><Box variant="awsui-key-label">Scheduled close</Box>{auctionTime(state.data.biddingClosesAt, state.data.timezone)} ({state.data.timezone})</div>
      <div><Box variant="awsui-key-label">Effective close</Box>{state.data.effectiveCloseAt ? `${auctionTime(state.data.effectiveCloseAt, state.data.timezone)} (${state.data.timezone})` : '—'}</div>
    </ColumnLayout></Container>)}
  </SpaceBetween>;
}

function DraftForm({ api, tenantId, onCancel, onCreated }: { api: StaffApiClient; tenantId: string; onCancel: () => void; onCreated: (id: string) => void }) {
  const [input, setInput] = useState<DraftAuctionInput>({ title: '', description: '', currency: '', opens: '', closes: '' });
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
      const result = await createDraftAuction(api, tenantId, input);
      if (!result.auction?.auctionId) throw new Error('Invalid response');
      onCreated(result.auction.auctionId);
    } catch (error) { setError(draftCreateError(error)); }
    finally { submitting.current = false; setPending(false); }
  }
  return <Container header={<Header variant="h1" description="Create a draft. Times are entered in UTC.">Create draft auction</Header>}><SpaceBetween size="m">
    {error && <Alert type="error">{error}</Alert>}
    <FormField label="Title"><Input value={input.title} onChange={({ detail }) => field('title', detail.value)} disabled={pending} /></FormField>
    <FormField label="Description (optional)"><Textarea value={input.description} onChange={({ detail }) => field('description', detail.value)} disabled={pending} /></FormField>
    <FormField label="Currency" description="Three uppercase letters, for example CAD."><Input value={input.currency} onChange={({ detail }) => field('currency', detail.value)} disabled={pending} /></FormField>
    <div><label htmlFor="draft-opens">Bidding opens (UTC)</label><br /><input id="draft-opens" type="datetime-local" value={input.opens} onChange={event => field('opens', event.target.value)} disabled={pending} /></div>
    <div><label htmlFor="draft-closes">Bidding closes (UTC)</label><br /><input id="draft-closes" type="datetime-local" value={input.closes} onChange={event => field('closes', event.target.value)} disabled={pending} /></div>
    <SpaceBetween direction="horizontal" size="xs"><Button onClick={onCancel} disabled={pending}>Check existing drafts</Button><Button variant="primary" loading={pending} disabled={pending} onClick={() => void submit()}>Create draft</Button></SpaceBetween>
  </SpaceBetween></Container>;
}
