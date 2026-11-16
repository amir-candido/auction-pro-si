import { useEffect, useState } from 'react';
import { Alert, Box, Button, ColumnLayout, Container, Header, Link, SpaceBetween, Spinner, Table, TextFilter } from '@cloudscape-design/components';
import { safeApiErrorMessage, type StaffApiClient } from './api-client.ts';
import { auctionTime, loadAuction, loadAuctions, type StaffAuction } from './auctions-contract.ts';

type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

export function AuctionsPage({ api, tenantId }: { api: StaffApiClient; tenantId: string }) {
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
    {selected && <Button onClick={() => { setState({ status: 'loading' }); setSelected(undefined); }}>Back to auctions</Button>}
    {state.status === 'loading' ? <Container><SpaceBetween direction="horizontal" size="s"><Spinner /><span>Loading {selected ? 'auction' : 'auctions'}</span></SpaceBetween></Container> : state.status === 'error' ? <Alert type="error" action={<Button onClick={() => setRetry(value => value + 1)}>Retry</Button>}>{state.message}</Alert> : Array.isArray(state.data) ? <SpaceBetween size="l">
      <TextFilter filteringText={query} filteringPlaceholder="Find auctions" onChange={({ detail }) => setQuery(detail.filteringText)} />
      <Table items={state.data.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()))} header={<Header variant="h1">Auctions</Header>} empty={<Box textAlign="center">{query.trim() ? 'No auctions match your search.' : 'No auctions found.'}</Box>} columnDefinitions={[
        { id: 'title', header: 'Auction', isRowHeader: true, cell: item => <Link href="#" onFollow={event => { event.preventDefault(); setState({ status: 'loading' }); setSelected(item.auctionId); }}>{item.title}</Link> },
        { id: 'status', header: 'Status', cell: item => item.status },
        { id: 'opens', header: 'Bidding opens', cell: item => `${auctionTime(item.biddingOpensAt, item.timezone)} (${item.timezone})` },
        { id: 'closes', header: 'Scheduled close', cell: item => `${auctionTime(item.biddingClosesAt, item.timezone)} (${item.timezone})` },
      ]} />
    </SpaceBetween> : <Container header={<Header variant="h1" description={state.data.description || undefined}>{state.data.title}</Header>}><ColumnLayout columns={2} variant="text-grid">
      <div><Box variant="awsui-key-label">Status</Box>{state.data.status}</div><div><Box variant="awsui-key-label">Currency</Box>{state.data.currency}</div>
      <div><Box variant="awsui-key-label">Bidding opens</Box>{auctionTime(state.data.biddingOpensAt, state.data.timezone)} ({state.data.timezone})</div><div><Box variant="awsui-key-label">Scheduled close</Box>{auctionTime(state.data.biddingClosesAt, state.data.timezone)} ({state.data.timezone})</div>
      <div><Box variant="awsui-key-label">Effective close</Box>{state.data.effectiveCloseAt ? `${auctionTime(state.data.effectiveCloseAt, state.data.timezone)} (${state.data.timezone})` : '—'}</div>
    </ColumnLayout></Container>}
  </SpaceBetween>;
}
