import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Container,
  FormField,
  Header,
  Input,
  SpaceBetween,
  Textarea,
} from '@cloudscape-design/components';
import type { StaffRequest } from '../staff-session.ts';

type Lot = {
  id: string;
  number: number;
  version: number;
  title: string;
  description: string | null;
  openingBidCents: string;
  incrementCents: string;
};

export function Lots({
  auctionId,
  currency,
  defaultOpeningBidCents,
  defaultBidIncrementCents,
  request,
  onBack,
  onDirtyChange,
  onBusyChange,
}: {
  auctionId: string;
  currency: string;
  defaultOpeningBidCents: string | null;
  defaultBidIncrementCents: string | null;
  request: StaffRequest;
  onBack: () => void;
  onDirtyChange: (value: boolean) => void;
  onBusyChange: (value: boolean) => void;
}) {
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Lot>();
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [opening, setOpening] = useState('');
  const [increment, setIncrement] = useState('');
  const path = `/staff/auctions/${encodeURIComponent(auctionId)}/lots`;
  useEffect(() => {
    onDirtyChange(adding);
    return () => onDirtyChange(false);
  }, [adding, onDirtyChange]);
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  async function load() {
    const response = await request(path);
    if (!response.ok) throw new Error('Unable to load lots.');
    return response.json() as Promise<Lot[]>;
  }
  async function reloadAfterConflict() {
    try {
      setLots(await load());
      setConflict(false);
      setError('');
    } catch {
      setError('Unable to load lots. Reload before continuing.');
    }
  }
  useEffect(() => {
    let active = true;
    load()
      .then((result) => {
        if (active) setLots(result);
      })
      .catch(() => {
        if (active) setError('Unable to load lots.');
      });
    return () => {
      active = false;
    };
  }, [auctionId, request]);
  async function save() {
    if (busyRef.current) return;
    if (!title.trim() || !/^(0|[1-9][0-9]*)$/.test(opening) || !/^[1-9][0-9]*$/.test(increment)) {
      setError('Enter a title, an opening bid and a positive increment in cents.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let response: Response;
      try {
        response = await request(editing ? `${path}/${encodeURIComponent(editing.id)}` : path, {
          method: editing ? 'PUT' : 'POST',
          body: JSON.stringify({
            ...(editing ? { version: editing.version } : {}),
            title,
            description: description || null,
            openingBidCents: opening,
            incrementCents: increment,
          }),
        });
      } catch {
        setConflict(true);
        throw new Error(
          'We could not confirm whether the lot was saved. Cancel and reload the lots before retrying.',
        );
      }
      if (response.status >= 500) {
        setConflict(true);
        throw new Error(
          'We could not confirm whether the lot was saved. Cancel and reload the lots before retrying.',
        );
      }
      if (response.status === 409) {
        setConflict(true);
        throw new Error(
          'This lot changed or is unavailable. Cancel and reload the lots before editing again.',
        );
      }
      if (!response.ok)
        throw new Error(
          response.status === 403
            ? 'Your staff account is not active.'
            : response.status === 400
              ? 'Check the lot details.'
              : 'Unable to save the lot.',
        );
      setAdding(false);
      setTitle('');
      setDescription('');
      setOpening('');
      setIncrement('');
      setEditing(undefined);
      try {
        setLots(await load());
        setNotice('Lot saved.');
      } catch {
        setError('The lot was saved, but the list could not be refreshed.');
      }
    } catch (error) {
      setError((error as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return (
    <Container header={<Header variant="h2">Lots</Header>}>
      <SpaceBetween size="m">
        <Button
          disabled={busy}
          onClick={() => {
            if (!adding || window.confirm('Discard your unsaved changes?')) onBack();
          }}
        >
          Back to auction
        </Button>
        <p>Amounts are in {currency} cents.</p>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {lots.map((lot) => (
          <div key={lot.id}>
            {lot.number}. {lot.title}{' '}
            <Button
              disabled={busy || adding || conflict}
              onClick={() => {
                setEditing(lot);
                setTitle(lot.title);
                setDescription(lot.description ?? '');
                setOpening(lot.openingBidCents);
                setIncrement(lot.incrementCents);
                setAdding(true);
                setError('');
                setNotice('');
              }}
            >
              Edit {lot.title}
            </Button>
          </div>
        ))}
        {!adding && (
          <Button disabled={busy || conflict || defaultOpeningBidCents == null || defaultBidIncrementCents == null} onClick={() => { setOpening(defaultOpeningBidCents ?? ''); setIncrement(defaultBidIncrementCents ?? ''); setAdding(true); }}>
            Add lot
          </Button>
        )}
        {!adding && (defaultOpeningBidCents == null || defaultBidIncrementCents == null) && <p>Set and save the auction bid defaults before adding a lot.</p>}
        {conflict && !adding && (
          <Button onClick={() => void reloadAfterConflict()}>Reload lots</Button>
        )}
        {adding && (
          <SpaceBetween size="s">
            <FormField label="Title">
              <Input
                placeholder="Lot title"
                value={title}
                onChange={({ detail }) => setTitle(detail.value)}
                disabled={busy}
              />
            </FormField>
            <FormField label="Description">
              <Textarea
                value={description}
                onChange={({ detail }) => setDescription(detail.value)}
                disabled={busy}
              />
            </FormField>
            <FormField label="Opening bid (cents)">
              <Input
                placeholder="Opening bid in cents"
                value={opening}
                onChange={({ detail }) => setOpening(detail.value)}
                disabled={busy}
              />
            </FormField>
            <FormField label="Increment (cents)">
              <Input
                placeholder="Increment in cents"
                value={increment}
                onChange={({ detail }) => setIncrement(detail.value)}
                disabled={busy}
              />
            </FormField>
            <SpaceBetween size="s" direction="horizontal">
              <Button disabled={busy || conflict} onClick={() => void save()}>
                Save lot
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  setAdding(false);
                  setEditing(undefined);
                  setTitle('');
                  setDescription('');
                  setOpening('');
                  setIncrement('');
                  if (conflict) {
                    void reloadAfterConflict();
                  }
                }}
              >
                Cancel
              </Button>
            </SpaceBetween>
          </SpaceBetween>
        )}
      </SpaceBetween>
    </Container>
  );
}
