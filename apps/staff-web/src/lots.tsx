import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Container, Header, SpaceBetween, Spinner, StatusIndicator, Table, TextFilter } from '@cloudscape-design/components';
import { safeApiErrorMessage, type StaffApiClient } from './api-client.ts';
import { auctionTime } from './auctions-contract.ts';
import { startLotLoad, type StaffLot } from './lots-contract.ts';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; lots: StaffLot[] };

export function LotsPage({ api, tenantId, auctionId, timezone, currency }: { api: StaffApiClient; tenantId: string; auctionId: string; timezone: string; currency: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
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
  return <Table
    header={<Header variant="h2" counter={`(${lots.length})`} actions={<Button onClick={refresh}>Refresh</Button>}>Lots</Header>}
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
  />;
}
