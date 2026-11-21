import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Container,
  Form,
  FormField,
  Header,
  Input,
  Select,
  SpaceBetween,
  StatusIndicator,
  Textarea,
} from '@cloudscape-design/components';
import type { StaffApiClient } from './api-client.ts';
import type { StaffTenant } from './shell.ts';
import { InvoiceDashboard } from './invoice-dashboard.tsx';
import {
  canEditAuction,
  canEditDefaults,
  editableSettlementForm,
  settlementErrorMessage,
} from './settlement-contract.ts';

export type SettlementRole = StaffTenant['role'];
export interface SettlementFields {
  buyerPremiumRate: string | null;
  taxRate: string | null;
  taxBase: 'hammer' | 'premium' | 'hammer_plus_premium' | null;
  invoiceApprovalMode: 'approval_required' | 'automatic' | null;
  paymentTerms: string | null;
  invoiceFooter: string | null;
}
export interface SettlementDefaults extends SettlementFields {
  revision: number;
  roundingPolicy: string;
  updatedAt: string;
}
export interface AuctionSettlementConfiguration extends SettlementDefaults {
  auctionId: string;
  currency: string;
  frozenAt: string | null;
  isReady: boolean;
  missingFields: string[];
}
interface Auction {
  auctionId: string;
  title: string;
  status: string;
  currency: string;
}
export interface FormState extends SettlementFields {
  expectedRevision: number;
}

const emptyFields: SettlementFields = {
  buyerPremiumRate: null,
  taxRate: null,
  taxBase: null,
  invoiceApprovalMode: null,
  paymentTerms: null,
  invoiceFooter: null,
};
export function formFrom(value: SettlementDefaults): FormState {
  return editableSettlementForm(value);
}
function responseData<T>(body: { settlementDefaults?: T; settlementConfiguration?: T }): T {
  const value = body.settlementDefaults ?? body.settlementConfiguration;
  if (!value) throw new Error('Invalid settlement configuration response.');
  return value;
}

export function SettlementPage({ api, tenant }: { api: StaffApiClient; tenant: StaffTenant }) {
  const [defaults, setDefaults] = useState<SettlementDefaults>();
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [auctionId, setAuctionId] = useState('');
  const [auctionConfig, setAuctionConfig] = useState<AuctionSettlementConfiguration>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setAuctionConfig(undefined);
    setAuctionId('');
    void Promise.all([
      api.get<{ settlementDefaults?: SettlementDefaults }>(
        '/staff/tenants/' + tenant.tenantId + '/settlement-defaults',
      ),
      api.get<{ auctions: Auction[] }>('/staff/tenants/' + tenant.tenantId + '/auctions'),
    ])
      .then(([defaultBody, auctionBody]) => {
        if (!active) return;
        setDefaults(
          defaultBody.settlementDefaults ?? {
            ...emptyFields,
            revision: 0,
            roundingPolicy: 'per_line_half_up_2dp',
            updatedAt: '',
          },
        );
        setAuctions(auctionBody.auctions || []);
        setLoading(false);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(settlementErrorMessage(requestError));
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [api, tenant.tenantId]);

  async function loadAuction(id: string) {
    setAuctionId(id);
    setAuctionConfig(undefined);
    setError('');
    if (!id) return;
    try {
      const body = await api.get<{ settlementConfiguration: AuctionSettlementConfiguration }>(
        `/staff/tenants/${tenant.tenantId}/auctions/${id}/settlement-configuration`,
      );
      setAuctionConfig(body.settlementConfiguration);
    } catch (requestError) {
      setError(settlementErrorMessage(requestError));
    }
  }

  async function save(kind: 'defaults' | 'auction', value: FormState) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const path =
        kind === 'defaults'
          ? `/staff/tenants/${tenant.tenantId}/settlement-defaults`
          : `/staff/tenants/${tenant.tenantId}/auctions/${auctionId}/settlement-configuration`;
      const body = await api.put<{
        settlementDefaults?: SettlementDefaults;
        settlementConfiguration?: AuctionSettlementConfiguration;
      }>(path, value);
      const saved = responseData(body);
      if (kind === 'defaults') setDefaults(saved as SettlementDefaults);
      else setAuctionConfig(saved as AuctionSettlementConfiguration);
      setNotice(
        'Saved. This changes the selected configuration only; existing auction copies and future invoices are not changed retroactively.',
      );
    } catch (requestError) {
      setError(settlementErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <Container>
        <p role="status">Loading settlement configuration…</p>
      </Container>
    );
  if (error && !defaults)
    return (
      <Alert type="error" header="Settlement configuration unavailable">
        {error}
      </Alert>
    );
  return (
    <SpaceBetween size="l">
      {error ? (
        <Alert
          type="error"
          dismissible
          onDismiss={() => setError('')}
          header="Unable to complete request"
        >
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert type="success" dismissible onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      ) : null}
      <Container header={<Header variant="h1">Settlement configuration</Header>}>
        <p>
          Configure tenant defaults used when new auctions are created. Existing auction snapshots
          remain independent.
        </p>
        <SettlementForm
          title="Tenant settlement defaults"
          value={defaults ? formFrom(defaults) : { ...emptyFields, expectedRevision: 0 }}
          editable={canEditDefaults(tenant.role)}
          saving={saving}
          onSave={(value) => void save('defaults', value)}
        />
      </Container>
      <Container header={<Header variant="h2">Auction configuration</Header>}>
        <FormField
          label="Auction"
          description="Select an authorized auction to inspect its stable settlement snapshot."
        >
          <Select
            ariaLabel="Auction"
            options={auctions.map((auction) => ({
              label: `${auction.title} (${auction.status})`,
              value: auction.auctionId,
            }))}
            selectedOption={
              auctions.find((auction) => auction.auctionId === auctionId)
                ? {
                    label: auctions.find((auction) => auction.auctionId === auctionId)!.title,
                    value: auctionId,
                  }
                : null
            }
            onChange={({ detail }) => void loadAuction(detail.selectedOption.value || '')}
            placeholder="Choose an auction"
          />
        </FormField>
        {auctionConfig ? (
          <AuctionConfiguration
            config={auctionConfig}
            role={tenant.role}
            saving={saving}
            onSave={(value) => void save('auction', value)}
          />
        ) : (
          <p>Select an auction to view readiness and edit its configuration.</p>
        )}
        {auctionId && auctionConfig ? (
          <InvoiceDashboard
            api={api}
            auctionId={auctionId}
            auctionStatus={
              auctions.find((auction) => auction.auctionId === auctionId)?.status || ''
            }
            frozen={Boolean(auctionConfig.frozenAt)}
            ready={auctionConfig.isReady}
            tenant={tenant}
          />
        ) : null}
      </Container>
    </SpaceBetween>
  );
}

function AuctionConfiguration({
  config,
  role,
  saving,
  onSave,
}: {
  config: AuctionSettlementConfiguration;
  role: SettlementRole;
  saving: boolean;
  onSave: (value: FormState) => void;
}) {
  const editable = canEditAuction(role, Boolean(config.frozenAt));
  return (
    <SpaceBetween size="m">
      <SpaceBetween direction="horizontal" size="m">
        <StatusIndicator type={config.isReady ? 'success' : 'warning'}>
          {config.isReady
            ? 'Ready'
            : `Incomplete${config.missingFields.length ? `: ${config.missingFields.join(', ')}` : ''}`}
        </StatusIndicator>
        <StatusIndicator type="info">
          {config.frozenAt ? 'Frozen' : editable ? 'Editable' : 'Read only'}
        </StatusIndicator>
        <span>Currency: {config.currency}</span>
      </SpaceBetween>
      <p>
        This is an auction-owned snapshot. Rounding: {config.roundingPolicy} (each line, half up to
        2 decimals).
      </p>
      <SettlementForm
        title="Auction settlement snapshot"
        value={formFrom(config)}
        editable={editable}
        saving={saving}
        onSave={onSave}
      />
    </SpaceBetween>
  );
}

export function SettlementForm({
  title,
  value,
  editable,
  saving,
  onSave,
  onDirtyChange,
}: {
  title: string;
  value: FormState;
  editable: boolean;
  saving: boolean;
  onSave: (value: FormState) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState(value);
  useEffect(
    () => setForm(value),
    [
      value.expectedRevision,
      value.buyerPremiumRate,
      value.taxRate,
      value.taxBase,
      value.invoiceApprovalMode,
      value.paymentTerms,
      value.invoiceFooter,
    ],
  );
  const update = <K extends keyof FormState>(key: K, next: FormState[K]) => {
    const updated = { ...form, [key]: next };
    setForm(updated);
    onDirtyChange?.(JSON.stringify(updated) !== JSON.stringify(value));
  };
  const invalid = form.paymentTerms !== null && form.paymentTerms.trim() === '';
  return (
    <Form
      header={<Header variant="h3">{title}</Header>}
      actions={
        editable ? (
          <Button
            variant="primary"
            loading={saving}
            disabled={invalid}
            onClick={() => onSave(form)}
          >
            Save configuration
          </Button>
        ) : undefined
      }
      errorText={invalid ? 'Payment terms cannot be blank.' : undefined}
    >
      <SpaceBetween size="m">
        <FormField
          label="Buyer premium rate"
          description="Percentage points; 15.0000 means 15%. Leave blank when not configured."
        >
          <Input
            value={form.buyerPremiumRate ?? ''}
            disabled={!editable}
            inputMode="decimal"
            onChange={({ detail }) =>
              update('buyerPremiumRate', detail.value === '' ? null : detail.value)
            }
          />
        </FormField>
        <FormField
          label="Tax rate"
          description="Percentage points. An explicit 0.0000 is configured and is different from blank."
        >
          <Input
            value={form.taxRate ?? ''}
            disabled={!editable}
            inputMode="decimal"
            onChange={({ detail }) => update('taxRate', detail.value === '' ? null : detail.value)}
          />
        </FormField>
        <FormField
          label="Tax applies to"
          description="Choose hammer, premium, or both. A tax rate requires an explicit base."
        >
          <Select
            ariaLabel="Tax applies to"
            disabled={!editable}
            options={[
              { label: 'Hammer', value: 'hammer' },
              { label: 'Premium', value: 'premium' },
              { label: 'Hammer plus premium', value: 'hammer_plus_premium' },
            ]}
            selectedOption={
              form.taxBase
                ? { label: form.taxBase.replaceAll('_', ' '), value: form.taxBase }
                : null
            }
            onChange={({ detail }) =>
              update('taxBase', (detail.selectedOption.value || null) as FormState['taxBase'])
            }
            placeholder="Not configured"
          />
        </FormField>
        <FormField label="Invoice approval mode">
          <Select
            ariaLabel="Invoice approval mode"
            disabled={!editable}
            options={[
              { label: 'Approval required', value: 'approval_required' },
              { label: 'Automatic', value: 'automatic' },
            ]}
            selectedOption={
              form.invoiceApprovalMode
                ? {
                    label:
                      form.invoiceApprovalMode === 'automatic' ? 'Automatic' : 'Approval required',
                    value: form.invoiceApprovalMode,
                  }
                : null
            }
            onChange={({ detail }) =>
              update(
                'invoiceApprovalMode',
                (detail.selectedOption.value || null) as FormState['invoiceApprovalMode'],
              )
            }
            placeholder="Not configured"
          />
        </FormField>
        <FormField label="Payment terms" description="Required for a ready auction.">
          <Textarea
            value={form.paymentTerms ?? ''}
            disabled={!editable}
            onChange={({ detail }) =>
              update('paymentTerms', detail.value === '' ? null : detail.value)
            }
          />
        </FormField>
        <FormField label="Invoice footer (optional)">
          <Textarea
            value={form.invoiceFooter ?? ''}
            disabled={!editable}
            onChange={({ detail }) =>
              update('invoiceFooter', detail.value === '' ? null : detail.value)
            }
          />
        </FormField>
      </SpaceBetween>
    </Form>
  );
}
