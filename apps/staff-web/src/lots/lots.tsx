import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Box,
  BreadcrumbGroup,
  Container,
  FormField,
  Header,
  Input,
  Pagination,
  SpaceBetween,
  Table,
  TextFilter,
  Textarea,
} from '@cloudscape-design/components';
import type { StaffRequest } from '../staff-session.ts';
import { useLocation } from 'react-router-dom';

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
  auctionTitle,
  currency,
  defaultOpeningBidCents,
  defaultBidIncrementCents,
  request,
  onBack,
  onAuctions,
  onDirtyChange,
  onBusyChange,
  onRoute,
}: {
  auctionId: string;
  auctionTitle: string;
  currency: string;
  defaultOpeningBidCents: string | null;
  defaultBidIncrementCents: string | null;
  request: StaffRequest;
  onBack: () => void;
  onAuctions: () => void;
  onDirtyChange: (value: boolean) => void;
  onBusyChange: (value: boolean) => void;
  onRoute: (path: string, replace?: boolean) => void;
}) {
  const location = useLocation();
  const handledPath = useRef('');
  const [loaded, setLoaded] = useState(false);
  const [lots, setLots] = useState<Lot[]>([]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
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
  const dirty = adding && (
    title !== (editing?.title ?? '') ||
    description !== (editing?.description ?? '') ||
    opening !== (editing?.openingBidCents ?? defaultOpeningBidCents ?? '') ||
    increment !== (editing?.incrementCents ?? defaultBidIncrementCents ?? '')
  );
  const path = `/staff/auctions/${encodeURIComponent(auctionId)}/lots`;
  const filtered = lots.filter((lot) => lot.title.toLowerCase().includes(query.trim().toLowerCase()) || String(lot.number).includes(query.trim()));
  const pageSize = 25;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const first = (currentPage - 1) * pageSize;
  const amount = (cents: string) => `${currency} ${new Intl.NumberFormat('en').format(BigInt(cents) / 100n)}.${(BigInt(cents) % 100n).toString().padStart(2, '0')}`;
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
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
        if (active) { setLots(result); setLoaded(true); }
      })
      .catch(() => {
        if (active) setError('Unable to load lots.');
      });
    return () => {
      active = false;
    };
  }, [auctionId, request]);
  useEffect(() => {
    if (!loaded || handledPath.current === location.pathname) return;
    handledPath.current = location.pathname;
    if (location.pathname === path) { setAdding(false); setEditing(undefined); return; }
    if (location.pathname === `${path}/new`) {
      setEditing(undefined); setTitle(''); setDescription('');
      setOpening(defaultOpeningBidCents ?? ''); setIncrement(defaultBidIncrementCents ?? ''); setAdding(true);
      return;
    }
    const match = new RegExp(`^${path}/([0-9a-f-]{36})/edit$`, 'i').exec(location.pathname);
    const selected = lots.find((item) => item.id === match?.[1]);
    if (!selected) { setAdding(false); setEditing(undefined); setError('This lot is unavailable.'); return; }
    setEditing(selected); setTitle(selected.title); setDescription(selected.description ?? '');
    setOpening(selected.openingBidCents); setIncrement(selected.incrementCents); setAdding(true);
  }, [location.pathname, loaded, lots]);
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
      handledPath.current = path; onRoute(path);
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
  function returnToLots() {
    setAdding(false); setEditing(undefined); handledPath.current = path; onRoute(path);
    setTitle(''); setDescription(''); setOpening(''); setIncrement('');
    if (conflict) void reloadAfterConflict();
  }
  return (
    <SpaceBetween size="l">
        <BreadcrumbGroup
          ariaLabel="Breadcrumbs"
          items={[
            { text: 'Auctions', href: '/staff/auctions' },
            { text: auctionTitle || 'Untitled draft', href: `/staff/auctions/${encodeURIComponent(auctionId)}/edit` },
            { text: 'Lots', href: path },
            ...(adding ? [{ text: editing ? `Edit lot ${editing.number}` : 'Add lot', href: location.pathname }] : []),
          ]}
          onFollow={(event) => {
            event.preventDefault();
            const target = event.detail.href;
            if (busy || target === location.pathname || (dirty && !window.confirm('Discard your unsaved changes?'))) return;
            if (target === '/staff/auctions') onAuctions();
            else if (target === path) returnToLots();
            else onBack();
          }}
        />
      <Container header={<Header variant="h2">{adding ? (editing ? `Edit lot ${editing.number}` : 'Add lot') : 'Lots'}</Header>}>
      <SpaceBetween size="m">
        {adding && <p>Amounts are in {currency} cents.</p>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {!adding && (
          <Button disabled={busy || conflict || defaultOpeningBidCents == null || defaultBidIncrementCents == null} onClick={() => { setOpening(defaultOpeningBidCents ?? ''); setIncrement(defaultBidIncrementCents ?? ''); setAdding(true); handledPath.current = `${path}/new`; onRoute(handledPath.current); }}>
            Add lot
          </Button>
        )}
        {!adding && loaded && <>
          <TextFilter filteringText={query} filteringPlaceholder="Find lots" onChange={({ detail }) => { setQuery(detail.filteringText); setPage(1); }} />
          <Table
            items={filtered.slice(first, first + pageSize)}
            trackBy="id"
            empty={<Box textAlign="center">{query.trim() ? 'No lots found.' : 'No lots yet.'}</Box>}
            columnDefinitions={[
              { id: 'number', header: 'Lot', cell: (lot) => lot.number },
              { id: 'title', header: 'Title', isRowHeader: true, cell: (lot) => lot.title },
              { id: 'opening', header: 'Opening bid', cell: (lot) => amount(lot.openingBidCents) },
              { id: 'increment', header: 'Increment', cell: (lot) => amount(lot.incrementCents) },
              { id: 'action', header: 'Action', cell: (lot) => <Button disabled={busy || conflict} onClick={() => {
                setEditing(lot);
                handledPath.current = `${path}/${lot.id}/edit`; onRoute(handledPath.current);
                setTitle(lot.title); setDescription(lot.description ?? '');
                setOpening(lot.openingBidCents); setIncrement(lot.incrementCents);
                setAdding(true); setError(''); setNotice('');
              }}>Edit {lot.title}</Button> },
            ]}
            pagination={<Pagination currentPageIndex={currentPage} pagesCount={Math.max(1, Math.ceil(filtered.length / pageSize))} onChange={({ detail }) => setPage(detail.currentPageIndex)} ariaLabels={{ nextPageLabel: 'Next page', previousPageLabel: 'Previous page', pageLabel: (pageNumber) => `Page ${pageNumber}` }} />}
          />
          <p>{filtered.length ? `${first + 1}–${Math.min(first + pageSize, filtered.length)}` : '0'} of {filtered.length}</p>
        </>}
        {!adding && !loaded && !error && <p>Loading lots...</p>}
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
            {editing ? <LotPhotos lot={editing} path={`${path}/${encodeURIComponent(editing.id)}/photos`} request={request} onBusyChange={setBusy} onVersion={(version) => { setEditing((item) => item ? { ...item, version } : item); setLots((items) => items.map((item) => item.id === editing.id ? { ...item, version } : item)); }} onConflict={() => setConflict(true)} /> : <p>Save the lot before adding photos.</p>}
            <SpaceBetween size="s" direction="horizontal">
              <Button disabled={busy || conflict} onClick={() => void save()}>
                Save lot
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  returnToLots();
                }}
              >
                Cancel
              </Button>
            </SpaceBetween>
          </SpaceBetween>
        )}
      </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

type Photo = { id: string; ordinal: number };

function PhotoPreview({ path, request }: { path: string; request: StaffRequest }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    void request(path).then(async (response) => {
      if (!response.ok) throw new Error('Image unavailable');
      const blob = await response.blob();
      if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
    }).catch(() => {});
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path, request]);
  return url ? <img src={url} alt="Lot photo" style={{ maxWidth: '12rem', maxHeight: '9rem' }} /> : <span>Photo preview unavailable</span>;
}

function LotPhotos({ lot, path, request, onBusyChange, onVersion, onConflict }: {
  lot: Lot; path: string; request: StaffRequest; onBusyChange: (busy: boolean) => void;
  onVersion: (version: number) => void; onConflict: () => void;
}) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [blocked, setBlocked] = useState(false);
  async function load() {
    const response = await request(path);
    if (!response.ok) throw new Error('Unable to load photos.');
    return response.json() as Promise<Photo[]>;
  }
  useEffect(() => { let active = true; void load().then((items) => { if (active) setPhotos(items); }).catch(() => { if (active) setError('Unable to load photos.'); }); return () => { active = false; }; }, [path, request]);
  async function confirmedVersion(response: Response): Promise<number> {
    try {
      const result = await response.json() as { version?: unknown };
      if (typeof result.version === 'number' && Number.isInteger(result.version) && result.version > 0) return result.version;
    } catch { /* Treat an unreadable successful response as an uncertain write. */ }
    setBlocked(true); onConflict();
    throw new Error('Could not confirm the photo change. Cancel and reload the lot.');
  }
  async function change(method: 'PATCH' | 'DELETE', photo: string, direction?: number) {
    if (busyRef.current || blocked) return;
    busyRef.current = true; setBusy(true); onBusyChange(true); setError('');
    try {
      const body = direction === undefined ? { version: lot.version } : { version: lot.version, direction };
      let response: Response;
      try { response = await request(`${path}/${encodeURIComponent(photo)}`, { method, body: JSON.stringify(body) }); }
      catch { setBlocked(true); onConflict(); throw new Error('Could not confirm the photo change. Cancel and reload the lot.'); }
      if (response.status === 409 || response.status >= 500) { setBlocked(true); onConflict(); throw new Error('The photo change could not be confirmed. Cancel and reload the lot.'); }
      if (!response.ok) throw new Error(response.status === 403 ? 'Your staff account is not active.' : 'Unable to save the photo.');
      onVersion(await confirmedVersion(response));
      try { setPhotos(await load()); } catch { setBlocked(true); onConflict(); throw new Error('The photo was saved, but the list could not be refreshed. Cancel and reload the lot.'); }
    } catch (error) { setError((error as Error).message); }
    finally { busyRef.current = false; setBusy(false); onBusyChange(false); }
  }
  async function upload(files: File[]) {
    if (busyRef.current || blocked || files.length === 0) return;
    if (files.some((file) => file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))) {
      setError('Choose PNG, JPEG or WebP images of at most 2 MiB each.'); return;
    }
    busyRef.current = true; setBusy(true); onBusyChange(true); setError('');
    let version = lot.version;
    let uploaded = 0;
    try {
      for (const file of files) {
        const image = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Could not read a photo.')); reader.readAsDataURL(file);
        });
        let response: Response;
        try { response = await request(path, { method: 'POST', body: JSON.stringify({ version, image }) }); }
        catch { setBlocked(true); onConflict(); throw new Error('Could not confirm the next upload. Cancel and reload the lot.'); }
        if (response.status === 409 || response.status >= 500) { setBlocked(true); onConflict(); throw new Error('Could not confirm the next upload. Cancel and reload the lot.'); }
        if (!response.ok) throw new Error(response.status === 403 ? 'Your staff account is not active.' : 'Unable to upload a photo.');
        version = await confirmedVersion(response); uploaded++; onVersion(version);
      }
    } catch (error) { setError(`${uploaded} of ${files.length} photos uploaded. ${(error as Error).message}`); }
    finally {
      try { setPhotos(await load()); } catch { setBlocked(true); onConflict(); setError('The photo list could not be refreshed. Cancel and reload the lot.'); }
      busyRef.current = false; setBusy(false); onBusyChange(false);
    }
  }
  return <SpaceBetween size="s">
    <p>Photos are saved immediately and shown in this order. The first is the main photo.</p>
    {error && <p role="alert">{error}</p>}
    {photos.map((photo, index) => <div key={photo.id}>
      <PhotoPreview path={`${path}/${encodeURIComponent(photo.id)}`} request={request} />
      <span> Photo {index + 1}{index === 0 ? ' (main)' : ''} </span>
      <Button disabled={busy || blocked || index === 0} onClick={() => void change('PATCH', photo.id, -1)}>Move up</Button>{' '}
      <Button disabled={busy || blocked || index === photos.length - 1} onClick={() => void change('PATCH', photo.id, 1)}>Move down</Button>{' '}
      <Button disabled={busy || blocked} onClick={() => void change('DELETE', photo.id)}>Remove photo</Button>
    </div>)}
    <label>Add photos <input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={busy || blocked} onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; void upload(files); }} /></label>
    <p>PNG, JPEG or WebP, up to 2 MiB per photo.</p>
  </SpaceBetween>;
}
