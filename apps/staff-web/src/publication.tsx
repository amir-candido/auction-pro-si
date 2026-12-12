import { Notification as Alert } from './notification.tsx';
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
import './prototype.css';

applyMode(Mode.Dark);

import type { StaffAuction as Draft, SaveAuctionRequest } from '../../../contracts/publication.ts';

import { publicationClient, PublicationError } from './publication/publication-client.ts';
import type { StaffRequest } from './staff-session.ts';
import { writeThenRefresh } from './publication/publication-workflow.ts';
import { publicationProblems } from './publication/publication-validation.ts';
import { StaffFooter, StaffLayout } from './staff-layout.tsx';
import { useNavigationGuard } from './use-navigation-guard.ts';
import { AuctionList } from './auction-list.tsx';
import { AuctionDatePicker } from './publication/auction-date-picker.tsx';

export function Publication({
  request,
  businessName,
  onSettings,
}: {
  request: StaffRequest;
  businessName: string;
  onSettings: () => void;
}) {
  const client = publicationClient(request);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [dirty, setDirty] = useState(false);
  const [invalidTimes, setInvalidTimes] = useState({ startsAt: false, closesAt: false });
  const [listStatus, setListStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reloadedAfterConflict, setReloadedAfterConflict] = useState(false);
  const busyRef = useRef(false);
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
  function canDiscard() {
    return !dirty || window.confirm('Discard your unsaved changes?');
  }
  useNavigationGuard(dirty, busy);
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
      if (conflict) setReloadedAfterConflict(true);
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
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function create() {
    if (busy || !canDiscard()) return;
    setError('');
    setNotice('');
    setConflict(false);
    setReloadedAfterConflict(false);
    setDirty(false);
    setInvalidTimes({ startsAt: false, closesAt: false });
    setDraft({
      id: '',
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
    });
  }
  async function save() {
    if (!draft || conflict || invalidTimes.startsAt || invalidTimes.closesAt || !begin()) return;
    try {
      const {
        version,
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
      } = draft;
      const body: SaveAuctionRequest = {
        version,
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
      if (e instanceof PublicationError && e.status === 409) {
        setConflict(true);
        setReloadedAfterConflict(false);
      }
      setError((e as Error).message);
    } finally {
      end();
    }
  }
  async function publish() {
    if (!draft || conflict) return;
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
      if (e instanceof PublicationError && e.status === 409) {
        setConflict(true);
        setReloadedAfterConflict(false);
      }
      setError((e as Error).message);
    } finally {
      end();
    }
  }
  async function deleteDraft() {
    if (!draft?.id || draft.status !== 'draft' || conflict || busyRef.current) return;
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
      if (e instanceof PublicationError && e.status === 409) {
        setConflict(true);
        setReloadedAfterConflict(false);
      }
      setError((e as Error).message);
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
  function navigate(view: 'auctions' | 'settings') {
    if (view === 'settings') onSettings();
    else if (draft && !busy && canDiscard()) {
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
          {conflict && (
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
                  busy={busy || (conflict && !reloadedAfterConflict)}
                  onSelect={(item) => {
                    setConflict(false);
                    setReloadedAfterConflict(false);
                    setDraft(item);
                    setDirty(false);
                    setInvalidTimes({ startsAt: false, closesAt: false });
                    setError('');
                  }}
                />
              ))}
            {draft && (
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
                          busy || conflict || invalidTimes.startsAt || invalidTimes.closesAt
                        }
                        onClick={() => void save()}
                      >
                        {draft.status === 'draft' ? 'Save draft' : 'Save changes'}
                      </Button>
                      {draft.status === 'draft' && (
                        <Button
                          disabled={!draft.id || dirty || busy || conflict}
                          variant="primary"
                          onClick={() => void publish()}
                        >
                          Publish saved draft
                        </Button>
                      )}
                      {draft.status === 'draft' && draft.id && (
                        <Button disabled={busy || conflict} onClick={() => void deleteDraft()}>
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
