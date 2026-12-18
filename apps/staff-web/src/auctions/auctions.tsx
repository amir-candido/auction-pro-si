import { Notification as Alert } from '../notification.tsx';
import { useEffect, useRef, useState } from 'react';
import {
  Button,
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

import type { StaffAuction as Draft, SaveAuctionRequest } from '../../../../contracts/auctions.ts';

import { auctionClient, AuctionError } from './auction-client.ts';
import type { StaffRequest } from '../staff-session.ts';
import { writeThenRefresh } from './auction-workflow.ts';
import { publicationProblems } from './publication-validation.ts';
import { StaffFooter, StaffLayout, type View } from '../staff-layout.tsx';
import { useNavigationGuard } from '../use-navigation-guard.ts';
import { AuctionList } from './auction-list.tsx';
import { AuctionDatePicker } from './auction-date-picker.tsx';
import { Lots } from '../lots/lots.tsx';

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
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [sellers, setSellers] = useState<Array<{ id: string; name: string }>>([]);
  const [draft, setDraft] = useState<Draft>();
  const [managingLots, setManagingLots] = useState(false);
  const [lotDirty, setLotDirty] = useState(false);
  const [lotBusy, setLotBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [invalidTimes, setInvalidTimes] = useState({ startsAt: false, closesAt: false });
  const [listStatus, setListStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<'none' | 'needs-reload' | 'reloaded'>('none');
  const busyRef = useRef(false);
  useEffect(() => {
    void request('/staff/sellers').then(async (response) => {
      if (!response.ok) throw new Error('unavailable');
      setSellers(await response.json() as Array<{ id: string; name: string }>);
    }).catch(() => setError('Could not load sellers.'));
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
  useNavigationGuard(dirty || lotDirty, busy || lotBusy);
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
    setInvalidTimes({ startsAt: false, closesAt: false });
    setDraft({
      id: '',
      sellerId: null,
      version: 0,
      status: 'draft',
      currency: '',
      title: null,
      description: null,
      closesAt: null,
      collectionLocation: null,
      collectionInstructions: null,
      startsAt: null,
      timeZone: null,
      terms: null,
      buyerPremiumPercent: null,
      depositRequired: null,
      depositAmountCents: null,
      defaultOpeningBidCents: null,
      defaultBidIncrementCents: null,
    });
  }
  async function save() {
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
      } = draft;
      const body: SaveAuctionRequest = {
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
      setDraft(saved ?? { ...draft, id: outcome.result.id, version: outcome.result.version });
      setDirty(false);
      setNotice(draft.status === 'draft' ? 'Draft saved.' : 'Auction changes saved.');
      refreshResult(outcome.refresh);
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
      setDraft(undefined);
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
      !window.confirm('Permanently delete this draft and its audit history? This cannot be undone.')
    )
      return;
    if (!begin()) return;
    try {
      const outcome = await writeThenRefresh(
        () => client.deleteDraft(draft.id, draft.version),
        () => client.listAuctions(),
      );
      setDraft(undefined);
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
  function navigate(view: View) {
    if (view === 'settings') { if (!lotBusy && (!managingLots || canDiscard())) onSettings(); }
    else if (view === 'sellers') { if (!lotBusy && (!managingLots || canDiscard())) onSellers(); }
    else if (draft && !busy && !lotBusy && canDiscard()) {
      setManagingLots(false);
      setDraft(undefined);
      setDirty(false);
    }
  }
  return (
    <StaffLayout view="auctions" businessName={businessName} onNavigate={navigate}>
      <ContentLayout header={<Header variant="h1">Auctions</Header>}>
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
                <Button disabled={busy} variant="primary" onClick={create}>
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
                    setDirty(false);
                    setInvalidTimes({ startsAt: false, closesAt: false });
                    setError('');
                  }}
                />
              ))}
            {draft && managingLots && <Lots auctionId={draft.id} currency={draft.currency} defaultOpeningBidCents={draft.defaultOpeningBidCents} defaultBidIncrementCents={draft.defaultBidIncrementCents} request={request} onBack={() => setManagingLots(false)} onDirtyChange={setLotDirty} onBusyChange={setLotBusy} />}
            {draft && !managingLots && (
              <SpaceBetween size="m">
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
                        disabled={busy}
                        onChange={(value) => update({ [field]: value })}
                        onInvalid={(invalid) => {
                          setInvalidTimes((current) => ({ ...current, [field]: invalid }));
                          if (invalid) update({ [field]: null });
                        }}
                      />
                    ))}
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
                    <p>Currency: {draft.currency || 'Current default at first save'}</p>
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
                        <Button disabled={busy || dirty || conflict !== 'none'} onClick={() => setManagingLots(true)}>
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
