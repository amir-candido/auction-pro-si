import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Container, FormField, Header, Input, SpaceBetween, Spinner, StatusIndicator, Table, Textarea, TextFilter } from '@cloudscape-design/components';
import { safeApiErrorMessage, type StaffApiClient } from './api-client.ts';
import { auctionTime } from './auctions-contract.ts';
import { createDraftLot, lotCreateFailure, lotDraftPayload, startLotLoad, type LotDraft, type StaffLot } from './lots-contract.ts';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; lots: StaffLot[] };

export function LotsPage({ api, tenantId, auctionId, timezone, currency, auctionStatus }: { api: StaffApiClient; tenantId: string; auctionId: string; timezone: string; currency: string; auctionStatus: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ message: string; uncertain: boolean }>();
  const cancel = useRef<() => void>(() => {});
  useEffect(() => {
    setState({ status: 'loading' });
    const stop = startLotLoad(api, tenantId, auctionId,
      lots => setState({ status: 'ready', lots }),
      error => setState({ status: 'error', message: safeApiErrorMessage(error) }));
    cancel.current = stop;
    return stop;
  }, [api, tenantId, auctionId, revision]);
  const refresh = () => { cancel.current(); setState({ status: 'loading' }); setRevision(value => value + 1); };
  if (state.status === 'loading') return <Container><SpaceBetween direction="horizontal" size="s"><Spinner /><span>Loading lots</span></SpaceBetween></Container>;
  if (state.status === 'error') return <Alert type="error" action={<Button onClick={refresh}>Retry</Button>}>{state.message}</Alert>;
  const lots = state.lots.filter(lot => `${lot.lotNumber} ${lot.title}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <SpaceBetween size="m">
    {notice && <Alert type={notice.uncertain ? 'warning' : 'success'} dismissible onDismiss={() => setNotice(undefined)}>{notice.message}</Alert>}
    {creating && <LotForm api={api} tenantId={tenantId} auctionId={auctionId} onCancel={() => setCreating(false)} onFinished={result => { setCreating(false); setQuery(''); setNotice(result); refresh(); }} />}
    <Table
    header={<Header variant="h2" counter={`(${lots.length})`} actions={<SpaceBetween direction="horizontal" size="xs"><Button onClick={refresh}>Refresh</Button>{auctionStatus === 'draft' && !creating && <Button variant="primary" onClick={() => setCreating(true)}>Create draft lot</Button>}</SpaceBetween>}>Lots</Header>}
    filter={<TextFilter filteringText={query} filteringPlaceholder="Find lots" onChange={({ detail }) => setQuery(detail.filteringText)} />}
    items={lots}
    empty={<Box textAlign="center">{query.trim() ? 'No lots match your search.' : 'No lots found.'}</Box>}
    columnDefinitions={[
      { id: 'number', header: 'Lot', cell: lot => lot.lotNumber },
      { id: 'title', header: 'Title', isRowHeader: true, cell: lot => lot.title },
      { id: 'status', header: 'Status', cell: lot => <StatusIndicator type={lot.status === 'open' ? 'in-progress' : lot.status === 'draft' ? 'pending' : 'stopped'}>{lot.status}</StatusIndicator> },
      { id: 'opening', header: 'Opening bid', cell: lot => `${lot.openingBidAmount} ${currency}` },
      { id: 'increment', header: 'Minimum increment', cell: lot => `${lot.minimumBidIncrement} ${currency}` },
      { id: 'scheduled', header: 'Scheduled close', cell: lot => `${auctionTime(lot.scheduledCloseAt, timezone)} (${timezone})` },
      { id: 'effective', header: 'Effective close', cell: lot => `${auctionTime(lot.effectiveCloseAt, timezone)} (${timezone})` },
    ]}
  /></SpaceBetween>;
}

function LotForm({ api, tenantId, auctionId, onCancel, onFinished }: { api: StaffApiClient; tenantId: string; auctionId: string; onCancel: () => void; onFinished: (result: { message: string; uncertain: boolean }) => void }) {
  const [input, setInput] = useState<LotDraft>({ lotNumber: '', title: '', description: '', category: '', opening: '', increment: '', scheduled: '', effective: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const field = (name: keyof LotDraft, value: string) => setInput(current => ({ ...current, [name]: value }));
  async function submit() {
    if (submitting.current) return;
    try { lotDraftPayload(input); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Check the lot details.'); return; }
    submitting.current = true; setPending(true); setError('');
    try {
      const result = await createDraftLot(api, tenantId, auctionId, input);
      if (!result.lot?.lotId) throw new Error('Invalid response');
      onFinished({ message: 'Draft lot created.', uncertain: false });
    } catch (failure) {
      const result = lotCreateFailure(failure);
      if (result.uncertain) onFinished(result); else setError(result.message);
    } finally { submitting.current = false; setPending(false); }
  }
  return <Container header={<Header variant="h2" description="Enter close times in UTC.">Create draft lot</Header>}><SpaceBetween size="m">
    {error && <Alert type="error">{error}</Alert>}
    {([['lotNumber', 'Lot number'], ['title', 'Title'], ['category', 'Category (optional)'], ['opening', 'Opening bid'], ['increment', 'Minimum bid increment']] as const).map(([name, label]) => <FormField key={name} label={label}><Input value={input[name]} onChange={({ detail }) => field(name, detail.value)} disabled={pending} /></FormField>)}
    <FormField label="Description (optional)"><Textarea value={input.description} onChange={({ detail }) => field('description', detail.value)} disabled={pending} /></FormField>
    {([['scheduled', 'Scheduled close (UTC)'], ['effective', 'Effective close (UTC)']] as const).map(([name, label]) => <div key={name}><label htmlFor={`lot-${name}`}>{label}</label><br /><input id={`lot-${name}`} type="datetime-local" value={input[name]} onChange={event => field(name, event.target.value)} disabled={pending} /></div>)}
    <SpaceBetween direction="horizontal" size="xs"><Button onClick={onCancel} disabled={pending}>Cancel</Button><Button variant="primary" loading={pending} disabled={pending} onClick={() => void submit()}>Create draft lot</Button></SpaceBetween>
  </SpaceBetween></Container>;
}
