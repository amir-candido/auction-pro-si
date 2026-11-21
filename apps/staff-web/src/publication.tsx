import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Container, Header, SpaceBetween } from '@cloudscape-design/components';
import { safeApiErrorMessage, StaffApiError, type StaffApiClient } from './api-client.ts';
import { formFrom, SettlementForm, type AuctionSettlementConfiguration, type FormState } from './settlement.tsx';
import { publicationPath, publishAuction } from './publication-contract.ts';

export function Publication({ api, tenantId, auctionId, status, onPublished }: {
  api: StaffApiClient; tenantId: string; auctionId: string; status: string;
  onPublished: (message: string) => void;
}) {
  const path = publicationPath(tenantId, auctionId);
  const [configuration, setConfiguration] = useState<AuctionSettlementConfiguration>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [reload, setReload] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setConfiguration(undefined);
    setDirty(false);
    setError('');
    api.get<{ settlementConfiguration: AuctionSettlementConfiguration }>(path + '/settlement-configuration')
      .then(result => { if (active) setConfiguration(result.settlementConfiguration); })
      .catch(error => { if (active) setError(safeApiErrorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, path, reload]);

  async function save(value: FormState) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setNotice('');
    let refresh = true;
    try {
      await api.put(path + '/settlement-configuration', value);
      setNotice('Settlement details saved.');
    } catch (error) {
      if (error instanceof StaffApiError && error.code === 'settlement_configuration_invalid') {
        refresh = false;
        setNotice('Check the settlement values. Rates must use four decimal places, and a tax rate requires a tax base.');
      } else {
        setNotice('The save failed or its result is uncertain. Review the refreshed details before trying again.');
      }
    } finally {
      if (refresh) {
        setConfiguration(undefined);
        setReload(value => value + 1);
      }
      busy.current = false;
      setPending(false);
    }
  }

  async function publish() {
    if (!configuration || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await publishAuction(api, tenantId, auctionId, configuration.revision);
      onPublished('Auction published. Publish its draft lots to make them visible in the catalogue.');
    } catch {
      onPublished('Publication failed or its result is uncertain. Review the refreshed auction and settlement details before trying again.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return <Container header={<Header variant="h2">Publication preparation</Header>}><SpaceBetween size="m">
    {notice && <Alert type="info">{notice}</Alert>}
    {loading && <div role="status">Loading settlement details…</div>}
    {error && <Alert type="error" action={<Button onClick={() => setReload(value => value + 1)}>Retry</Button>}>{error}</Alert>}
    {configuration && <>
      <div>{configuration.isReady ? 'Settlement details are complete.' : `Missing fields: ${configuration.missingFields.join(', ').replaceAll('_', ' ')}`}</div>
      {status === 'draft' && !configuration.frozenAt && <>
        <SettlementForm title="Auction settlement details" value={formFrom(configuration)} editable={!pending} saving={pending} onSave={value => void save(value)} onDirtyChange={setDirty} />
        <p>Save changes before publishing. Publication freezes the saved settlement details.</p>
        <Button variant="primary" disabled={pending || dirty || !configuration.isReady} onClick={() => void publish()}>Publish auction</Button>
      </>}
      {configuration.frozenAt && <div>Settlement details are frozen.</div>}
    </>}
  </SpaceBetween></Container>;
}
