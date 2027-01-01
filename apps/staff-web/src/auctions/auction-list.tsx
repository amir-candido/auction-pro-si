import { useState } from 'react';
import {
  Box,
  Header,
  Link,
  SpaceBetween,
  StatusIndicator,
  Table,
  TextFilter,
} from '@cloudscape-design/components';
import type { StaffAuction } from '../../../../contracts/auctions.ts';

export function AuctionList({
  auctions,
  busy,
  onSelect,
}: {
  auctions: StaffAuction[];
  busy: boolean;
  onSelect: (auction: StaffAuction) => void;
}) {
  const [query, setQuery] = useState('');
  const rows = auctions.filter((auction) =>
    (auction.title || 'Untitled draft').toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <SpaceBetween size="m">
      <TextFilter
        filteringText={query}
        filteringPlaceholder="Find auctions"
        onChange={({ detail }) => setQuery(detail.filteringText)}
      />
      <Table
        items={rows}
        header={
          <Header variant="h2" counter={`(${rows.length})`}>
            All auctions
          </Header>
        }
        empty={<Box textAlign="center">No auctions found.</Box>}
        columnDefinitions={[
          {
            id: 'title',
            header: 'Auction',
            isRowHeader: true,
            cell: (item) => (
              <Link
                href="#"
                onFollow={(event) => {
                  event.preventDefault();
                  if (!busy) onSelect(item);
                }}
              >
                {item.title || 'Untitled draft'}
              </Link>
            ),
          },
          {
            id: 'status',
            header: 'Status',
            cell: (item) => (
              <StatusIndicator type={item.status === 'published' ? 'success' : 'stopped'}>
                {item.status === 'published' ? 'Published' : 'Draft'}
              </StatusIndicator>
            ),
          },
          {
            id: 'close',
            header: 'Scheduled close',
            cell: (item) => {
              if (!item.closesAt) return '—';
              const timeZone = item.timeZone || 'UTC';
              const date = new Intl.DateTimeFormat('en-CA', {
                dateStyle: 'long',
                timeStyle: 'short',
                timeZone,
              }).format(new Date(item.closesAt));
              return `${date} (${timeZone})`;
            },
          },
        ]}
      />
    </SpaceBetween>
  );
}
