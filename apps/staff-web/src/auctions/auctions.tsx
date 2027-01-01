import { Notification as Alert } from '../notification.tsx';
import { useEffect, useRef, useState } from 'react';
import {
  Button,
  BreadcrumbGroup,
  Container,
  ContentLayout,
  FormField,
  Header,
  Input,
  Select,
  SpaceBetween,
  Textarea,
} from '@cloudscape-design/components';
import '@cloudscape-design/global-styles/index.css';
import { applyMode, Mode } from '@cloudscape-design/global-styles';
import '../prototype.css';

applyMode(Mode.Dark);

import type { StaffAuction as Draft, CreateAuctionRequest } from '../../../../contracts/auctions.ts';

import { auctionClient, AuctionError } from './auction-client.ts';
import type { StaffRequest } from '../staff-session.ts';
import { writeThenRefresh } from './auction-workflow.ts';
import { publicationProblems } from './publication-validation.ts';
import { StaffFooter, StaffLayout, type View } from '../staff-layout.tsx';
import { useNavigationGuard } from '../use-navigation-guard.ts';
import { AuctionList } from './auction-list.tsx';
import { AuctionDatePicker } from './auction-date-picker.tsx';
import { Lots } from '../lots/lots.tsx';
import { useLocation, useNavigate } from 'react-router-dom';

export function Auctions({
  request,
  businessName,
  onSettings,
  onSellers,
}: {
  request: StaffRequest;
  businessName: string;
  onSettings: () => void;
  onSellers: () => void;
}) {
  const client = auctionClient(request);
  const location = useLocation();
  const routeNavigate = useNavigate();
  const allowNavigation = useRef(false);
  const auctionMatch = /^\/staff\/auctions\/([0-9a-f-]{36})\/(edit|lots(?:\/new|\/[0-9a-f-]{36}\/edit)?)$/i.exec(location.pathname);
  const auctionId = auctionMatch?.[1];
  const lotsRoute = !!auctionMatch?.[2].startsWith('lots');
  function go(path: string, replace = false) {
    allowNavigation.current = true;
    void routeNavigate(path, { replace });
    allowNavigation.current = false;
  }
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [sellers, setSellers] = useState<Array<{ id: string; name: string }>>([]);
  const [defaults, setDefaults] = useState<{
    timezone?: string; currency?: string; defaultBuyerPremiumPercent?: string; defaultTerms?: string;
    defaultCollectionLocation?: string;
    defaultClosingType?: 'hard' | 'soft';
    defaultSoftCloseWindowSeconds?: string; defaultSoftCloseDurationSeconds?: string; defaultSoftCloseCap?: string;
  }>({});
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [draft, setDraft] = useState<Draft>();
  const [imageUrl, setImageUrl] = useState('');
  const imageAuctionId = useRef<string | undefined>(undefined);
  const [pendingImage, setPendingImage] = useState<string | null | undefined>();
  const imageInput = useRef<HTMLInputElement>(null);
  const managingLots = lotsRoute;
  const [lotDirty, setLotDirty] = useState(false);
  const [lotBusy, setLotBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [invalidTimes, setInvalidTimes] = useState({ startsAt: false, closesAt: false });
  const [listStatus, setListStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<'none' | 'needs-reload' | 'reloaded'>('none');
  const busyRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    let url = '';
    if (imageAuctionId.current !== draft?.id) {
      imageAuctionId.current = draft?.id;
      setImageUrl('');
    }
    if (draft?.id) {
      void request(`/staff/auctions/${encodeURIComponent(draft.id)}/featured-image`).then(async (response) => {
        if (!response.ok) return;
        const blob = await response.blob();
        if (!cancelled) { url = URL.createObjectURL(blob); setImageUrl(url); }
      }).catch(() => {});
    }
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [draft?.id, draft?.version, request]);
  useEffect(() => {
    void request('/staff/sellers').then(async (response) => {
      if (!response.ok) throw new Error('unavailable');
      setSellers(await response.json() as Array<{ id: string; name: string }>);
    }).catch(() => setError('Could not load sellers.'));
  }, [request]);
  useEffect(() => {
    void request('/staff/settings').then(async (response) => {
      if (!response.ok) throw new Error('unavailable');
      setDefaults(await response.json());
    }).catch(() => setError('Could not load auction defaults.')).finally(() => setSettingsLoading(false));
  }, [request]);
  function begin() {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    return true;
  }
  function end() {
    busyRef.current = false;
    setBusy(false);
  }
  function writeFailed(error: unknown) {
    if (error instanceof AuctionError && error.status === 409) setConflict('needs-reload');
    setError((error as Error).message);
  }
  function canDiscard() {
    return (!dirty && !lotDirty) || window.confirm('Discard your unsaved changes?');
  }
  useNavigationGuard(dirty || lotDirty, busy || lotBusy, allowNavigation);
  function refreshResult(refresh: { status: 'loaded'; value: Draft[] } | { status: 'failed' }) {
    if (refresh.status === 'loaded') {
      setDrafts(refresh.value);
      setListStatus('loaded');
    } else {
      setListStatus('failed');
      setError(
        'The action succeeded, but the auction list could not be refreshed. Return to auctions and try again.',
      );
    }
  }
  async function load() {
    if (!begin()) return;
    setListStatus('loading');
    try {
      setDrafts(await client.listAuctions());
      setListStatus('loaded');
      setConflict((current) => (current === 'needs-reload' ? 'reloaded' : current));
    } catch (e) {
      setListStatus('failed');
      setError((e as Error).message);
    } finally {
      end();
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (location.pathname === '/staff/auctions') {
      setDraft(undefined); setDirty(false); setLotDirty(false); setPendingImage(undefined);
      return;
    }
    if (location.pathname === '/staff/auctions/new') {
      if (!settingsLoading && (!draft || draft.id)) create();
      return;
    }
    if (!auctionId || listStatus !== 'loaded') return;
    if (draft?.id === auctionId) return;
    const selected = drafts.find((item) => item.id === auctionId);
    if (!selected) { setDraft(undefined); setError('This auction is unavailable.'); return; }
    setDraft(selected); setDirty(false); setConflict('none'); setPendingImage(undefined);
    // A list refresh alone must not replace or reset the active editor.
  }, [location.pathname, listStatus, settingsLoading]);
  useEffect(() => {
    if (!dirty && !lotDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, lotDirty]);
  function create() {
    if (busy || !canDiscard()) return;
    setError('');
    setNotice('');
    setConflict('none');
    setDirty(false);
    setPendingImage(undefined);
    setInvalidTimes({ startsAt: false, closesAt: false });
    setDraft({
      id: '',
      sellerId: null,
      version: 0,
      status: 'draft',
      currency: defaults.currency || '',
      title: null,
      description: null,
      closesAt: null,
      collectionLocation: defaults.defaultCollectionLocation || null,
      collectionInstructions: null,
      startsAt: null,
      timeZone: defaults.timezone || null,
      terms: defaults.defaultTerms || null,
      buyerPremiumPercent: defaults.defaultBuyerPremiumPercent || null,
      depositRequired: false,
      depositAmountCents: null,
      defaultOpeningBidCents: null,
      defaultBidIncrementCents: null,
      closingType: defaults.defaultClosingType ?? 'soft',
      closingScope: defaults.defaultClosingType === 'hard' ? null : 'auction',
      softCloseWindowSeconds: defaults.defaultSoftCloseWindowSeconds || null,
      softCloseDurationSeconds: defaults.defaultSoftCloseDurationSeconds || null,
      softCloseCap: defaults.defaultSoftCloseCap || null,
    });
  }
  async function save() {
    if (draft && !draft.id && !draft.currency) {
      setError('Select a currency for the auction.');
      return;
    }
    if (draft && draft.closingType !== 'hard') {
      const window = draft.softCloseWindowSeconds || '';
      const duration = draft.softCloseDurationSeconds || '';
      const cap = draft.softCloseCap || '';
      if ((window || duration || cap || draft.softCloseCap === '') && (!/^[1-9][0-9]*$/.test(window) || !/^[1-9][0-9]*$/.test(duration) || (draft.softCloseCap != null && !/^[1-9][0-9]*$/.test(cap)))) {
        setError('Enter positive whole numbers for the trigger window, extension duration and optional limit.');
        return;
      }
      if (window && duration && BigInt(duration) < BigInt(window)) {
        setError('Extension duration must be at least the trigger window.');
        return;
      }
    }
    if (draft && (!draft.id || draft.defaultOpeningBidCents || draft.defaultBidIncrementCents) && (!/^(0|[1-9][0-9]*)$/.test(draft.defaultOpeningBidCents ?? '') ||
        !/^[1-9][0-9]*$/.test(draft.defaultBidIncrementCents ?? ''))) {
      setError('Enter a nonnegative default opening bid and a positive default bid increment in cents.');
      return;
    }
    if (!draft || conflict !== 'none' || invalidTimes.startsAt || invalidTimes.closesAt || !begin())
      return;
    try {
      const {
        version,
        sellerId,
        title,
        description,
        closesAt,
        collectionLocation,
        collectionInstructions,
        startsAt,
        timeZone,
        terms,
        buyerPremiumPercent,
        depositRequired,
        depositAmountCents,
        defaultOpeningBidCents,
        defaultBidIncrementCents,
        softCloseWindowSeconds,
        softCloseDurationSeconds,
        softCloseCap,
        closingType,
        closingScope,
      } = draft;
      const body: CreateAuctionRequest = {
        ...(!draft.id ? { currency: draft.currency } : {}),
        version,
        sellerId: sellerId ?? null,
        title,
        description,
        closesAt,
        collectionLocation,
        collectionInstructions,
        startsAt,
        timeZone,
        terms,
        buyerPremiumPercent,
        depositRequired,
        depositAmountCents,
        defaultOpeningBidCents,
        defaultBidIncrementCents,
        closingType: closingType ?? null,
        closingScope: closingType === 'soft' ? closingScope ?? 'auction' : null,
        softCloseWindowSeconds: closingType === 'hard' ? null : softCloseWindowSeconds || null,
        softCloseDurationSeconds: closingType === 'hard' ? null : softCloseDurationSeconds || null,
        softCloseCap: closingType === 'hard' ? null : softCloseCap || null,
      };
      const outcome = await writeThenRefresh(
        () =>
          draft.id
            ? client.saveAuction(draft.id, body).then((result) => ({ ...result, id: draft.id }))
            : client.createWithDetails(body),
        () => client.listAuctions(),
      );
      const saved =
        outcome.refresh.status === 'loaded'
          ? outcome.refresh.value.find((row) => row.id === outcome.result.id)
          : undefined;
      let savedDraft = saved ?? { ...draft, id: outcome.result.id, version: outcome.result.version };
      savedDraft = { ...savedDraft, version: outcome.result.version };
      setDraft(savedDraft);
      setDirty(false);
      if (!draft.id) go(`/staff/auctions/${outcome.result.id}/edit`, true);
      setNotice(draft.status === 'draft' ? 'Draft saved.' : 'Auction changes saved.');
      refreshResult(outcome.refresh);
      if (pendingImage !== undefined) {
        try {
          const response = await request(`/staff/auctions/${encodeURIComponent(savedDraft.id)}/featured-image`, {
            method: pendingImage === null ? 'DELETE' : 'PUT',
            body: JSON.stringify(pendingImage === null ? { version: savedDraft.version } : { version: savedDraft.version, image: pendingImage }),
          });
          if (!response.ok) throw new AuctionError(response.status, response.status === 409 ? 'This auction changed. Reload it before trying again.' : 'Could not save the featured image.');
          const result = await response.json() as { version: number };
          setDraft({ ...savedDraft, version: result.version });
          setDrafts((items) => items.map((item) => item.id === savedDraft.id ? { ...item, version: result.version } : item));
          imageAuctionId.current = savedDraft.id;
          setImageUrl(pendingImage ?? '');
          setPendingImage(undefined);
        } catch (imageError) {
          setDirty(true);
          if (imageError instanceof AuctionError && imageError.status === 409) setConflict('needs-reload');
          const retry = imageError instanceof AuctionError && imageError.status === 409 ? '' : ' Save again to retry.';
          setError(`Auction saved, but the featured image save could not be confirmed. ${(imageError as Error).message}${retry}`);
        }
      }
    } catch (e) {
      writeFailed(e);
    } finally {
      end();
    }
  }
  async function publish() {
    if (!draft || conflict !== 'none') return;
    const missing = publicationProblems(draft);
    if (missing.length) {
      setError(`Complete or correct: ${missing.join(', ')}.`);
      return;
    }
    if (!begin()) return;
    try {
      const outcome = await writeThenRefresh(
        () => client.publishAuction(draft.id, draft.version),
        () => client.listAuctions(),
      );
      go('/staff/auctions');
      setNotice('Auction published.');
      refreshResult(outcome.refresh);
    } catch (e) {
      writeFailed(e);
    } finally {
      end();
    }
  }
  async function deleteDraft() {
    if (!draft?.id || draft.status !== 'draft' || conflict !== 'none' || busyRef.current) return;
    if (
      !window.confirm('Permanently delete this draft, its lots, photos, registrations and all related audit history? This cannot be undone.')
    )
      return;
    if (!begin()) return;
    try {
      const outcome = await writeThenRefresh(
        () => client.deleteDraft(draft.id, draft.version),
        () => client.listAuctions(),
      );
      go('/staff/auctions');
      setDirty(false);
      setNotice('Draft deleted.');
      refreshResult(outcome.refresh);
    } catch (e) {
      writeFailed(e);
    } finally {
      end();
    }
  }
  function update(value: Partial<Draft>) {
    if (draft && !busyRef.current) {
      setDraft({ ...draft, ...value });
      setDirty(true);
    }
  }
  async function resetClosingRules() {
    if (!draft || conflict !== 'none' || busyRef.current ||
        !window.confirm('Replace the closing rules in this form with the current auction defaults?')) return;
    if (!begin()) return;
    try {
      const response = await request('/staff/settings');
      if (!response.ok) throw new Error('Could not load the current closing defaults.');
      const current = await response.json() as {
        defaultClosingType?: 'hard' | 'soft';
        defaultSoftCloseWindowSeconds: string;
        defaultSoftCloseDurationSeconds: string;
        defaultSoftCloseCap: string;
      };
      setDraft((previous) => previous && ({
        ...previous,
        closingType: current.defaultClosingType ?? 'soft',
        closingScope: current.defaultClosingType === 'hard' ? null : 'auction',
        softCloseWindowSeconds: current.defaultSoftCloseWindowSeconds || null,
        softCloseDurationSeconds: current.defaultSoftCloseDurationSeconds || null,
        softCloseCap: current.defaultSoftCloseCap || null,
      }));
      setDirty(true);
    } catch {
      setError('Could not load the current closing defaults. Try again.');
    } finally { end(); }
  }
  async function changeImage(file?: File) {
    if (!draft || conflict !== 'none' || !begin()) return;
    try {
      let image: string | null = null;
      if (file) {
        if (file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          throw new Error('Choose a PNG, JPEG or WebP image of at most 2 MiB.');
        }
        image = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Could not read the image.'));
          reader.readAsDataURL(file);
        });
      }
      setPendingImage(image === null && !imageUrl ? undefined : image);
      setDirty(true);
      setError('');
    } catch (error) { writeFailed(error); } finally { end(); }
  }
  function navigate(view: View) {
    if (view === 'settings') { if (!lotBusy && (!managingLots || canDiscard())) onSettings(); }
    else if (view === 'sellers') { if (!lotBusy && (!managingLots || canDiscard())) onSellers(); }
    else if (draft && !busy && !lotBusy && canDiscard()) {
      setDraft(undefined);
      setDirty(false);
      go('/staff/auctions');
    }
  }
  const closingLocked = draft?.status === 'published' && !!draft.startsAt && Date.parse(draft.startsAt) <= Date.now();
  return (
    <StaffLayout view="auctions" businessName={businessName} onNavigate={navigate}>
      <ContentLayout header={draft ? undefined : <Header variant="h1">Auctions</Header>}>
        <SpaceBetween size="l">
          {error && (
            <Alert type="error" dismissible onDismiss={() => setError('')}>
              {error}
            </Alert>
          )}
          {notice && (
            <Alert type="success" dismissible onDismiss={() => setNotice('')}>
              {notice}
            </Alert>
          )}
          {conflict !== 'none' && (
            <Alert type="warning">
              Reload the list and select an auction again before saving or publishing. Unsaved
              changes remain here until you select another auction.{' '}
              <Button disabled={busy} onClick={() => void load()}>
                Refresh auctions
              </Button>
            </Alert>
          )}
          <SpaceBetween size="m">
            {!draft && (
              <SpaceBetween direction="horizontal" size="s">
                <Button disabled={busy || settingsLoading} variant="primary" onClick={() => { create(); go('/staff/auctions/new'); }}>
                  Create auction
                </Button>
              </SpaceBetween>
            )}
            {!draft &&
              (listStatus === 'loading' ? (
                'Loading auctions…'
              ) : listStatus === 'failed' ? (
                <Alert type="error">
                  Auction list unavailable.{' '}
                  <Button disabled={busy} onClick={() => void load()}>
                    Try again
                  </Button>
                </Alert>
              ) : (
                <AuctionList
                  auctions={drafts}
                  busy={busy || conflict === 'needs-reload'}
                  onSelect={(item) => {
                    setConflict('none');
                    setDraft(item);
                    go(`/staff/auctions/${item.id}/edit`);
                    setDirty(false);
                    setInvalidTimes({ startsAt: false, closesAt: false });
                    setError('');
                  }}
                />
              ))}
            {draft && managingLots && <Lots auctionId={draft.id} auctionTitle={draft.title || ''} currency={draft.currency} defaultOpeningBidCents={draft.defaultOpeningBidCents} defaultBidIncrementCents={draft.defaultBidIncrementCents} request={request} onBack={() => go(`/staff/auctions/${draft.id}/edit`)} onAuctions={() => { setDraft(undefined); setDirty(false); go('/staff/auctions'); }} onDirtyChange={setLotDirty} onBusyChange={setLotBusy} onRoute={go} />}
            {draft && !managingLots && (
              <SpaceBetween size="m">
                <BreadcrumbGroup
                  ariaLabel="Breadcrumbs"
                  items={[
                    { text: 'Auctions', href: '/staff/auctions' },
                    { text: draft.id ? draft.title || 'Untitled draft' : 'Create auction', href: location.pathname },
                  ]}
                  onFollow={(event) => {
                    event.preventDefault();
                    if (event.detail.href === '/staff/auctions') navigate('auctions');
                  }}
                />
                <Container
                  header={
                    draft.id ? (
                      <Header variant="h2">
                        {draft.status === 'draft' ? 'Edit draft' : 'Edit published auction'}
                      </Header>
                    ) : undefined
                  }
                >
                  <SpaceBetween size="m">
                    <FormField label="Title">
                      <Input
                        disabled={busy}
                        value={draft.title || ''}
                        onChange={({ detail }) => update({ title: detail.value })}
                      />
                    </FormField>
                    <FormField label="Featured image" description="PNG, JPEG or WebP, up to 2 MiB.">
                      <SpaceBetween size="s">
                        {(pendingImage === undefined ? imageUrl : pendingImage) && <img src={(pendingImage === undefined ? imageUrl : pendingImage) || ''} alt={pendingImage ? 'Selected auction featured image' : 'Current auction featured image'} style={{ maxWidth: '20rem', maxHeight: '15rem' }} />}
                        <input ref={imageInput} hidden aria-label="Choose featured image" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || conflict !== 'none'} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void changeImage(file); }} />
                        <SpaceBetween direction="horizontal" size="s">
                          <Button disabled={busy || conflict !== 'none'} onClick={() => imageInput.current?.click()}>{(pendingImage === undefined ? imageUrl : pendingImage) ? 'Replace image' : 'Choose file'}</Button>
                          {(pendingImage === undefined ? imageUrl : pendingImage) && <Button disabled={busy || conflict !== 'none'} onClick={() => void changeImage()}>Remove image</Button>}
                        </SpaceBetween>
                      </SpaceBetween>
                    </FormField>
                    <FormField label="Seller" description="A seller is required before publishing.">
                      <Select disabled={busy || draft.status === 'published'} filteringType="auto" filteringPlaceholder="Search sellers" placeholder="Select a seller" selectedOption={draft.sellerId ? { value: draft.sellerId, label: sellers.find((seller) => seller.id === draft.sellerId)?.name ?? 'Selected seller' } : null} options={[{ value: '', label: 'No seller' }, ...sellers.map((seller) => ({ value: seller.id, label: seller.name }))]} onChange={({ detail }) => update({ sellerId: detail.selectedOption.value || null })} />
                    </FormField>
                    <FormField label="Description">
                      <Textarea
                        disabled={busy}
                        value={draft.description || ''}
                        onChange={({ detail }) => update({ description: detail.value })}
                      />
                    </FormField>
                    <FormField
                      label="Time zone"
                      description="Bidding dates use the selected time zone."
                    >
                      <Select
                        disabled={busy}
                        filteringType="auto"
                        filteringPlaceholder="Search time zones"
                        placeholder="Select a time zone"
                        selectedOption={
                          draft.timeZone ? { label: draft.timeZone, value: draft.timeZone } : null
                        }
                        options={Array.from(
                          new Set([
                            'UTC',
                            ...Intl.supportedValuesOf('timeZone'),
                            ...(draft.timeZone ? [draft.timeZone] : []),
                          ]),
                        )
                          .sort()
                          .map((zone) => ({ label: zone, value: zone }))}
                        onChange={({ detail }) => {
                          setInvalidTimes({ startsAt: false, closesAt: false });
                          update({ timeZone: detail.selectedOption.value || null });
                        }}
                      />
                    </FormField>
                    {(['startsAt', 'closesAt'] as const).map((field) => (
                      <AuctionDatePicker
                        key={`${draft.id}-${draft.timeZone}-${field}`}
                        label={field === 'startsAt' ? 'Bidding start' : 'Bidding close'}
                        value={draft[field]}
                        timeZone={draft.timeZone}
                        disabled={busy || (field === 'startsAt' && closingLocked)}
                        onChange={(value) => update({ [field]: value })}
                        onInvalid={(invalid) => {
                          setInvalidTimes((current) => ({ ...current, [field]: invalid }));
                          if (invalid) update({ [field]: null });
                        }}
                      />
                    ))}
                    <Header variant="h2">Closing rules</Header>
                    <p>All lots begin with the same closing time.</p>
                    <FormField label="Closing type"><Select disabled={busy || closingLocked} placeholder="Select a closing type" selectedOption={draft.closingType ? { value: draft.closingType, label: draft.closingType === 'hard' ? 'Hard close' : 'Soft close' } : null} options={[{ value: 'hard', label: 'Hard close' }, { value: 'soft', label: 'Soft close' }]} onChange={({ detail }) => update({ closingType: detail.selectedOption.value as 'hard' | 'soft', closingScope: detail.selectedOption.value === 'soft' ? draft.closingScope || 'auction' : draft.closingScope })} /></FormField>
                    {draft.closingType === 'hard' && <p>Bids do not extend closing.</p>}
                    {draft.closingType === 'soft' && <FormField label="Extension scope" description="Whole auction extends all open lots; individual lot extends only the lot receiving the bid."><Select disabled={busy || closingLocked} selectedOption={{ value: draft.closingScope || 'auction', label: draft.closingScope === 'lot' ? 'Individual lot' : 'Whole auction' }} options={[{ value: 'auction', label: 'Whole auction' }, { value: 'lot', label: 'Individual lot' }]} onChange={({ detail }) => update({ closingScope: detail.selectedOption.value as 'auction' | 'lot' })} /></FormField>}
                    {draft.closingType !== 'hard' && draft.softCloseWindowSeconds && draft.softCloseDurationSeconds && <p>Planned rule: a qualifying bid in the final {draft.softCloseWindowSeconds} seconds can extend the {draft.closingScope === 'lot' ? 'lot' : 'shared'} deadline to {draft.softCloseDurationSeconds} seconds after the bid, if later. {draft.softCloseCap ? `Limit: ${draft.softCloseCap} extensions.` : 'Extensions are unlimited.'}</p>}
                    {closingLocked && <p>Closing rules and the bidding start cannot be changed after bidding opens.</p>}
                    {draft.closingType !== 'hard' && <><FormField label="Trigger window (seconds)" description="An accepted bid in this period before the deadline can trigger an extension.">
                      <Input disabled={busy || closingLocked} value={draft.softCloseWindowSeconds ?? ''} onChange={({ detail }) => update({ softCloseWindowSeconds: detail.value })} />
                    </FormField>
                    <FormField label="Extension duration (seconds)" description="A qualifying bid can move the deadline to this long after the bid.">
                      <Input disabled={busy || closingLocked} value={draft.softCloseDurationSeconds ?? ''} onChange={({ detail }) => update({ softCloseDurationSeconds: detail.value })} />
                    </FormField>
                    <FormField label="Extensions">
                      <Select disabled={busy || closingLocked} selectedOption={draft.softCloseCap == null ? { label: 'Unlimited extensions', value: 'unlimited' } : { label: 'Limit extensions', value: 'limited' }} options={[{ label: 'Unlimited extensions', value: 'unlimited' }, { label: 'Limit extensions', value: 'limited' }]} onChange={({ detail }) => update({ softCloseCap: detail.selectedOption.value === 'limited' ? '' : null })} />
                    </FormField>
                    {draft.softCloseCap != null && <FormField label="Extension limit"><Input disabled={busy || closingLocked} value={draft.softCloseCap} onChange={({ detail }) => update({ softCloseCap: detail.value })} /></FormField>}</>}
                    <Button disabled={busy || closingLocked || conflict !== 'none'} onClick={() => void resetClosingRules()}>Reset closing rules to defaults</Button>
                    {draft.id ? <p>Currency: {draft.currency || 'Available after refresh'}</p> : <FormField label="Currency" description="Currency is fixed after the first save. Changing it clears the entered deposit, opening bid and increment amounts.">
                      <select aria-label="Currency" className="auction-currency-select" disabled={busy} value={draft.currency} onChange={(event) => update({ currency: event.currentTarget.value, depositAmountCents: null, defaultOpeningBidCents: null, defaultBidIncrementCents: null })}>
                        <option value="">Select a currency</option>
                        {Intl.supportedValuesOf('currency').filter((currency) => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits === 2).map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                      </select>
                    </FormField>}
                    <FormField label="Default opening bid (cents)">
                      <Input disabled={busy} value={draft.defaultOpeningBidCents ?? ''} onChange={({ detail }) => update({ defaultOpeningBidCents: detail.value })} />
                    </FormField>
                    <FormField label="Default bid increment (cents)">
                      <Input disabled={busy} value={draft.defaultBidIncrementCents ?? ''} onChange={({ detail }) => update({ defaultBidIncrementCents: detail.value })} />
                    </FormField>
                    <FormField label="Collection location">
                      <Input
                        disabled={busy}
                        value={draft.collectionLocation || ''}
                        onChange={({ detail }) => update({ collectionLocation: detail.value })}
                      />
                    </FormField>
                    <FormField label="Collection instructions">
                      <Textarea
                        disabled={busy}
                        value={draft.collectionInstructions || ''}
                        onChange={({ detail }) => update({ collectionInstructions: detail.value })}
                      />
                    </FormField>
                    <FormField label="Terms">
                      <Textarea
                        disabled={busy}
                        value={draft.terms || ''}
                        onChange={({ detail }) => update({ terms: detail.value })}
                      />
                    </FormField>
                    <FormField label="Buyer premium (%)">
                      <Input
                        disabled={busy}
                        value={draft.buyerPremiumPercent || ''}
                        onChange={({ detail }) => update({ buyerPremiumPercent: detail.value })}
                      />
                    </FormField>
                    <FormField label="Deposit requirement">
                      <Select
                        disabled={busy}
                        selectedOption={
                          draft.depositRequired === null
                            ? null
                            : {
                                label: draft.depositRequired ? 'Deposit required' : 'No deposit',
                                value: String(draft.depositRequired),
                              }
                        }
                        options={[
                          { label: 'No deposit', value: 'false' },
                          { label: 'Deposit required', value: 'true' },
                        ]}
                        onChange={({ detail }) =>
                          update({
                            depositRequired: detail.selectedOption.value === 'true',
                            depositAmountCents: null,
                          })
                        }
                      />
                    </FormField>
                    {draft.depositRequired && (
                      <FormField
                        label={
                          draft.currency
                            ? `Deposit amount (${draft.currency} cents)`
                            : 'Deposit amount (hundredths of the default currency)'
                        }
                      >
                        <Input
                          disabled={busy}
                          value={draft.depositAmountCents || ''}
                          onChange={({ detail }) => update({ depositAmountCents: detail.value })}
                        />
                      </FormField>
                    )}
                    <SpaceBetween direction="horizontal" size="s">
                      <Button
                        disabled={
                          busy ||
                          conflict !== 'none' ||
                          invalidTimes.startsAt ||
                          invalidTimes.closesAt
                        }
                        onClick={() => void save()}
                      >
                        {draft.status === 'draft' ? 'Save draft' : 'Save changes'}
                      </Button>
                      {draft.status === 'draft' && (
                        <Button
                          disabled={!draft.id || dirty || busy || conflict !== 'none'}
                          variant="primary"
                          onClick={() => void publish()}
                        >
                          Publish saved draft
                        </Button>
                      )}
                      {draft.status === 'draft' && draft.id && (
                        <Button disabled={busy || dirty || conflict !== 'none'} onClick={() => go(`/staff/auctions/${draft.id}/lots`)}>
                          Manage lots
                        </Button>
                      )}
                      {draft.status === 'draft' && draft.id && (
                        <Button
                          disabled={busy || conflict !== 'none'}
                          onClick={() => void deleteDraft()}
                        >
                          Delete draft
                        </Button>
                      )}
                      {draft.status === 'draft' && dirty && (
                        <span>Save changes before publishing.</span>
                      )}
                    </SpaceBetween>
                  </SpaceBetween>
                </Container>
              </SpaceBetween>
            )}
          </SpaceBetween>
        </SpaceBetween>
        <StaffFooter onNavigate={navigate} />
      </ContentLayout>
    </StaffLayout>
  );
}
