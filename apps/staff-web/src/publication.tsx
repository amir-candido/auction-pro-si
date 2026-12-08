import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppLayout,
  Button,
  Container,
  ContentLayout,
  FormField,
  Header,
  Input,
  Select,
  SpaceBetween,
  Textarea,
  TopNavigation,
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

export function Publication({ request, signOut }: { request: StaffRequest; signOut: () => void }) {
  const client = publicationClient(request);
  const [mode, setMode] = useState(Mode.Dark);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [dirty, setDirty] = useState(false);
  const [listStatus, setListStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reloadedAfterConflict, setReloadedAfterConflict] = useState(false);
  const busyRef = useRef(false);
  const leavingRef = useRef(false);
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
  function refreshResult(refresh: { status: 'loaded'; value: Draft[] } | { status: 'failed' }) {
    if (refresh.status === 'loaded') {
      setDrafts(refresh.value);
      setListStatus('loaded');
    } else {
      setListStatus('failed');
      setError(
        'The action succeeded, but the auction list could not be refreshed. Reload the list.',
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
      if (!leavingRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function create() {
    if (!canDiscard() || !begin()) return;
    try {
      const outcome = await writeThenRefresh(
        () => client.createDraft(),
        () => client.listAuctions(),
      );
      setDirty(false);
      setConflict(false);
      setReloadedAfterConflict(false);
      setDraft(
        outcome.refresh.status === 'loaded'
          ? outcome.refresh.value.find((row) => row.id === outcome.result.id)
          : undefined,
      );
      setNotice('Draft created.');
      refreshResult(outcome.refresh);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      end();
    }
  }
  async function save() {
    if (!draft || conflict || !begin()) return;
    try {
      const {
        version,
        title,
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
        startsAt,
        timeZone,
        terms,
        buyerPremiumPercent,
        depositRequired,
        depositAmountCents,
      };
      const outcome = await writeThenRefresh(
        () => client.saveAuction(draft.id, body),
        () => client.listAuctions(),
      );
      setDraft({ ...draft, version: outcome.result.version });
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
  function update(value: Partial<Draft>) {
    if (draft && !busyRef.current) {
      setDraft({ ...draft, ...value });
      setDirty(true);
    }
  }
  return (
    <>
      <div id="prototype-header">
        <TopNavigation
          identity={{ href: '/publication', title: 'AuctionPro' }}
          utilities={[
            {
              type: 'button',
              iconName: 'light-dark',
              disableUtilityCollapse: true,
              ariaLabel: mode === Mode.Dark ? 'Switch to light mode' : 'Switch to dark mode',
              title: mode === Mode.Dark ? 'Switch to light mode' : 'Switch to dark mode',
              onClick: () => {
                const next = mode === Mode.Dark ? Mode.Light : Mode.Dark;
                applyMode(next);
                setMode(next);
              },
            },
          ]}
        />
      </div>
      <AppLayout
        headerSelector="#prototype-header"
        navigationHide
        toolsHide
        content={
          <ContentLayout header={<Header variant="h1">Auction publication</Header>}>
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
                  changes remain here until you select another auction.
                </Alert>
              )}
              <>
                <SpaceBetween direction="horizontal" size="s">
                  <Button disabled={busy} variant="primary" onClick={() => void create()}>
                    Create draft
                  </Button>
                  <Button disabled={busy} onClick={() => void load()}>
                    Reload list
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (canDiscard()) {
                        leavingRef.current = true;
                        signOut();
                      }
                    }}
                  >
                    Sign out
                  </Button>
                </SpaceBetween>
                <Container header={<Header variant="h2">Auctions</Header>}>
                  <SpaceBetween size="s">
                    {listStatus === 'loading'
                      ? 'Loading auctions…'
                      : listStatus === 'failed'
                        ? 'Auction list unavailable. Reload the list.'
                        : drafts.length === 0
                          ? 'No auctions yet.'
                          : drafts.map((item) => (
                              <div key={item.id}>
                                <Button
                                  variant="link"
                                  disabled={busy || (conflict && !reloadedAfterConflict)}
                                  onClick={() => {
                                    if ((conflict && !reloadedAfterConflict) || !canDiscard())
                                      return;
                                    setConflict(false);
                                    setReloadedAfterConflict(false);
                                    setDraft(item);
                                    setDirty(false);
                                    setError('');
                                  }}
                                >
                                  {item.title || 'Untitled draft'}
                                </Button>{' '}
                                · {item.status}
                              </div>
                            ))}
                  </SpaceBetween>
                </Container>
                {draft && (
                  <Container
                    header={
                      <Header variant="h2">
                        {draft.status === 'draft' ? 'Edit draft' : 'Edit published auction'}
                      </Header>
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
                      <FormField
                        label="Bidding start"
                        description="Enter an ISO date and time with an offset, for example 2027-05-01T12:00:00-06:00."
                      >
                        <Input
                          disabled={busy}
                          value={draft.startsAt || ''}
                          onChange={({ detail }) => update({ startsAt: detail.value })}
                        />
                      </FormField>
                      <FormField
                        label="Time zone"
                        description="Use a named time zone, such as America/Edmonton."
                      >
                        <Input
                          disabled={busy}
                          value={draft.timeZone || ''}
                          onChange={({ detail }) => update({ timeZone: detail.value })}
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
                        <FormField label="Deposit amount (CAD cents)">
                          <Input
                            disabled={busy}
                            value={draft.depositAmountCents || ''}
                            onChange={({ detail }) => update({ depositAmountCents: detail.value })}
                          />
                        </FormField>
                      )}
                      <p>Currency: CAD</p>
                      <SpaceBetween direction="horizontal" size="s">
                        <Button disabled={busy || conflict} onClick={() => void save()}>
                          {draft.status === 'draft' ? 'Save draft' : 'Save changes'}
                        </Button>
                        {draft.status === 'draft' && (
                          <Button
                            disabled={dirty || busy || conflict}
                            variant="primary"
                            onClick={() => void publish()}
                          >
                            Publish saved draft
                          </Button>
                        )}
                        {draft.status === 'draft' && dirty && (
                          <span>Save changes before publishing.</span>
                        )}
                      </SpaceBetween>
                    </SpaceBetween>
                  </Container>
                )}
              </>
            </SpaceBetween>
          </ContentLayout>
        }
      />
    </>
  );
}
