import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Container,
  Header,
  Modal,
  Pagination,
  SpaceBetween,
  StatusIndicator,
  Table,
  Tabs,
  TextContent,
} from '@cloudscape-design/components';
import type { StaffApiClient } from './api-client.ts';
import type { StaffTenant } from './shell.ts';
import { settlementErrorMessage } from './settlement-contract.ts';
import { invoiceDashboardPolicy, invoiceSelection } from './invoice-dashboard-contract.ts';

export interface InvoiceSummary {
  id: string;
  auctionId: string;
  auctionRegistrationId: string;
  invoiceNumber: string;
  invoiceYear: number;
  currency: string;
  auctionTitle: string;
  status: string;
  subtotal: string;
  buyerPremiumTotal: string;
  taxTotal: string;
  total: string;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface InvoiceLine {
  lineNumber: number;
  lotNumber: string;
  lotTitle: string;
  currency: string;
  hammerAmount: string;
  buyerPremiumAmount: string;
  taxAmount: string;
  lineTotal: string;
}

interface InvoiceDetail extends InvoiceSummary {
  paymentTerms: string;
  invoiceFooter: string | null;
  delivery: {
    status: string;
    outboxStatus: string;
    sentAt: string | null;
    failedAt: string | null;
    retryCount: number;
  } | null;
  lines: InvoiceLine[];
}

interface Preview {
  subject: string;
  htmlBody: string;
  textBody: string;
  to: string;
}

interface SettlementJob {
  status: string;
  attempt_count: number;
  max_attempts: number;
  last_error: string | null;
  available_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

const pageSize = 25;
const maxSelection = 100;

export function InvoiceDashboard({
  api,
  tenant,
  auctionId,
  auctionStatus,
  ready,
  frozen,
}: {
  api: StaffApiClient;
  tenant: StaffTenant;
  auctionId: string;
  auctionStatus: string;
  ready: boolean;
  frozen: boolean;
}) {
  const basePath = `/staff/tenants/${tenant.tenantId}/auctions/${auctionId}`;
  const [job, setJob] = useState<SettlementJob>();
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<InvoiceSummary[]>([]);
  const [detail, setDetail] = useState<InvoiceDetail>();
  const [preview, setPreview] = useState<Preview>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState<
    | { kind: 'approve-one' | 'approve-selected' | 'approve-all'; invoices: InvoiceSummary[] }
    | { kind: 'void'; invoice: InvoiceSummary }
    | undefined
  >();
  const drafts = useMemo(
    () => invoices.filter((invoice) => invoice.status === 'draft'),
    [invoices],
  );
  const { actionAllowed, preClose } = invoiceDashboardPolicy(tenant.role, auctionStatus);

  async function load() {
    setLoading(true);
    try {
      const jobResponse = preClose
        ? undefined
        : await api.get<{ job: SettlementJob }>(`${basePath}/settlement-job`);
      const invoiceResponse = await api.get<{
        invoices: InvoiceSummary[];
        hasMore: boolean;
        page: number;
        pageSize: number;
      }>(`${basePath}/settlement-invoices?page=${page}&pageSize=${pageSize}`);
      setJob(jobResponse?.job);
      setInvoices(invoiceResponse.invoices || []);
      setHasMore(invoiceResponse.hasMore);
      setSelected([]);
      setError('');
    } catch (requestError) {
      setError(settlementErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setDetail(undefined);
    setPreview(undefined);
    setPage(1);
    setSelected([]);
  }, [auctionId, tenant.tenantId]);

  useEffect(() => {
    void load();
  }, [basePath, page]);

  async function openInvoice(invoice: InvoiceSummary) {
    setError('');
    try {
      const response = await api.get<{ invoice: InvoiceDetail }>(
        `${basePath}/settlement-invoices/${invoice.id}`,
      );
      setDetail(response.invoice);
      setPreview(undefined);
    } catch (requestError) {
      setError(settlementErrorMessage(requestError));
    }
  }

  async function openPreview(invoice: InvoiceSummary) {
    setError('');
    try {
      const response = await api.get<{ preview: Preview }>(
        `${basePath}/settlement-invoices/${invoice.id}/preview`,
      );
      setPreview(response.preview);
    } catch (requestError) {
      setError(settlementErrorMessage(requestError));
    }
  }

  async function executeConfirmation() {
    if (!confirmation) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (confirmation.kind === 'void') {
        const reason = window.prompt('Reason for voiding this invoice:');
        if (!reason?.trim()) return;
        const response = await api.post<{ void: { dispatchPrevented: boolean } }>(
          `${basePath}/settlement-invoices/${confirmation.invoice.id}/void`,
          { reason: reason.trim() },
        );
        setNotice(
          response.void.dispatchPrevented
            ? 'Invoice voided and pending dispatch cancelled.'
            : 'Invoice voided. Mail already processing or sent was not recalled.',
        );
      } else if (confirmation.kind === 'approve-all') {
        const response = await api.post<{
          approval: { approvedCount?: number; status: string };
        }>(`${basePath}/settlement-invoices/approve-all`);
        setNotice(`Approved ${response.approval.approvedCount ?? 0} invoice(s).`);
      } else {
        let approved = 0;
        for (const invoice of confirmation.invoices.slice(0, maxSelection)) {
          await api.post(`${basePath}/settlement-invoices/${invoice.id}/approve`);
          approved += 1;
        }
        setNotice(`Approved ${approved} selected invoice(s).`);
      }
      setConfirmation(undefined);
      await load();
    } catch (requestError) {
      setError(settlementErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container header={<Header variant="h2">Auction invoices</Header>}>
      <SpaceBetween size="l">
        {error ? (
          <Alert type="error" header="Invoice request failed">
            {error}
          </Alert>
        ) : null}
        {notice ? (
          <Alert type="success" dismissible onDismiss={() => setNotice('')}>
            {notice}
          </Alert>
        ) : null}
        <InvoiceReadiness
          frozen={frozen}
          job={job}
          preClose={preClose}
          ready={ready}
        />
        {!preClose ? (
          <Tabs
            tabs={[
              {
                id: 'invoices',
                label: `Invoices (${invoices.length}${hasMore ? '+' : ''})`,
                content: (
                  <SpaceBetween size="m">
                    {loading ? <p role="status">Loading invoices…</p> : null}
                    {!loading && invoices.length === 0 ? (
                      <p>No invoices have been generated yet.</p>
                    ) : null}
                    {invoices.length > 0 ? (
                      <Table<InvoiceSummary>
                        columnDefinitions={[
                          { id: 'number', header: 'Invoice', cell: (item) => item.invoiceNumber },
                          {
                            id: 'status',
                            header: 'Business state',
                            cell: (item) => (
                              <StatusIndicator type={invoiceStatusType(item.status)}>
                                {invoiceStatusLabel(item.status)}
                              </StatusIndicator>
                            ),
                          },
                          {
                            id: 'total',
                            header: 'Total',
                            cell: (item) => `${item.total} ${item.currency}`,
                          },
                          {
                            id: 'created',
                            header: 'Generated',
                            cell: (item) => formatDate(item.createdAt),
                          },
                          {
                            id: 'actions',
                            header: 'Actions',
                            cell: (item) => (
                              <SpaceBetween direction="horizontal" size="xs">
                                <Button onClick={() => void openInvoice(item)}>Details</Button>
                                <Button onClick={() => void openPreview(item)}>Preview</Button>
                              </SpaceBetween>
                            ),
                          },
                        ]}
                        items={invoices}
                        selectionType="multi"
                        selectedItems={selected}
                        onSelectionChange={({ detail }) =>
                          setSelected(invoiceSelection(detail.selectedItems, maxSelection))
                        }
                        trackBy="id"
                        empty={<p>No invoices have been generated yet.</p>}
                        header={
                          <Header counter={`showing ${invoices.length}${hasMore ? '+' : ''}`}>
                            Generated invoices
                          </Header>
                        }
                        wrapLines
                      />
                    ) : null}
                    <SpaceBetween direction="horizontal" size="s">
                      {actionAllowed && selected.length > 0 ? (
                        <Button
                          disabled={busy}
                          onClick={() =>
                            setConfirmation({ kind: 'approve-selected', invoices: selected })
                          }
                        >
                          Approve selected ({selected.length})
                        </Button>
                      ) : null}
                      {actionAllowed && drafts.length > 0 ? (
                        <Button
                          variant="primary"
                          disabled={busy}
                          onClick={() => setConfirmation({ kind: 'approve-all', invoices: drafts })}
                        >
                          Approve all drafts
                        </Button>
                      ) : null}
                      <Pagination
                        currentPageIndex={page}
                        pagesCount={hasMore ? page + 1 : page}
                        onChange={({ detail }) => setPage(detail.currentPageIndex)}
                      />
                    </SpaceBetween>
                  </SpaceBetween>
                ),
              },
              {
                id: 'detail',
                label: detail ? detail.invoiceNumber : 'Invoice detail',
                disabled: !detail,
                content: detail ? (
                  <InvoiceDetailView
                    detail={detail}
                    actionAllowed={actionAllowed}
                    onApprove={() => setConfirmation({ kind: 'approve-one', invoices: [detail] })}
                    onVoid={() => setConfirmation({ kind: 'void', invoice: detail })}
                  />
                ) : (
                  <p>Select an invoice to inspect its immutable snapshot.</p>
                ),
              },
              {
                id: 'preview',
                label: 'Exact email preview',
                disabled: !preview,
                content: preview ? (
                  <InvoicePreview preview={preview} />
                ) : (
                  <p>Select Preview on an invoice to inspect the exact escaped email content.</p>
                ),
              },
            ]}
          />
        ) : (
          <p>
            Invoices are generated after the auction closes. Complete the settlement configuration
            before publication.
          </p>
        )}
        <Modal
          visible={Boolean(confirmation)}
          onDismiss={() => setConfirmation(undefined)}
          header="Confirm invoice action"
          closeAriaLabel="Cancel"
          footer={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => setConfirmation(undefined)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={() => void executeConfirmation()}>
                Confirm
              </Button>
            </SpaceBetween>
          }
        >
          {confirmation?.kind === 'void'
            ? `Void ${confirmation.invoice.invoiceNumber}? This is a permanent financial state change. Pending delivery may be cancelled, but sent mail cannot be recalled.`
            : confirmation?.kind === 'approve-all'
              ? `Approve up to ${maxSelection} draft invoices for delivery? Approval queues the winner email and cannot be undone from this dashboard.`
              : confirmation?.kind === 'approve-one'
                ? `Approve ${confirmation.invoices[0]?.invoiceNumber ?? 'this invoice'} for delivery? Approval queues the winner email and cannot be undone from this dashboard.`
                : `Approve ${confirmation?.invoices.length ?? 0} selected invoice(s) for delivery? This cannot be undone from this dashboard.`}
        </Modal>
      </SpaceBetween>
    </Container>
  );
}

function InvoiceReadiness({
  frozen,
  job,
  preClose,
  ready,
}: {
  frozen: boolean;
  job?: SettlementJob;
  preClose: boolean;
  ready: boolean;
}) {
  if (preClose)
    return (
      <Alert type={ready && frozen ? 'success' : 'warning'} header="Pre-close invoice readiness">
        {ready && frozen
          ? 'Frozen settlement configuration is ready for invoice generation after close.'
          : 'Settlement configuration is incomplete or not frozen. Invoices cannot be generated until the auction is ready.'}
      </Alert>
    );
  if (!job)
    return (
      <Alert type="warning" header="Generation state unavailable">
        The auction is closed, but its settlement job could not be found.
      </Alert>
    );
  return (
    <Alert
      type={job.status === 'failed' ? 'error' : job.status === 'completed' ? 'success' : 'info'}
      header={`Generation: ${jobStatusLabel(job.status)}`}
    >
      {job.status === 'failed'
        ? `Generation failed after ${job.attempt_count} of ${job.max_attempts} attempts. ${job.last_error || 'Retry is handled by the settlement worker.'}`
        : job.status === 'completed'
          ? 'The immutable invoice set is complete.'
          : `The settlement worker is processing this auction (attempt ${job.attempt_count} of ${job.max_attempts}).`}
    </Alert>
  );
}

function InvoiceDetailView({
  detail,
  actionAllowed,
  onApprove,
  onVoid,
}: {
  detail: InvoiceDetail;
  actionAllowed: boolean;
  onApprove: () => void;
  onVoid: () => void;
}) {
  return (
    <SpaceBetween size="m">
      <Header variant="h3">
        {detail.invoiceNumber} - {detail.auctionTitle}
      </Header>
      <SpaceBetween direction="horizontal" size="m">
        <StatusIndicator type={invoiceStatusType(detail.status)}>
          {invoiceStatusLabel(detail.status)}
        </StatusIndicator>
        <span>
          Total: {detail.total} {detail.currency}
        </span>
        <span>Created: {formatDate(detail.createdAt)}</span>
        {detail.status === 'draft' && actionAllowed ? (
          <Button variant="primary" onClick={onApprove}>
            Approve invoice
          </Button>
        ) : null}
        {detail.status === 'approved' && actionAllowed ? (
          <Button onClick={onVoid}>Void invoice</Button>
        ) : null}
      </SpaceBetween>
      <Table
        columnDefinitions={[
          { id: 'lot', header: 'Lot', cell: (item) => `${item.lotNumber} - ${item.lotTitle}` },
          { id: 'hammer', header: 'Hammer', cell: (item) => item.hammerAmount },
          { id: 'premium', header: 'Premium', cell: (item) => item.buyerPremiumAmount },
          { id: 'tax', header: 'Tax', cell: (item) => item.taxAmount },
          { id: 'total', header: 'Line total', cell: (item) => item.lineTotal },
        ]}
        items={detail.lines}
        trackBy="lineNumber"
        header={<Header variant="h3">Immutable line snapshot</Header>}
      />
      <TextContent>
        <p>
          Subtotal: {detail.subtotal} {detail.currency}
        </p>
        <p>
          Buyer premium: {detail.buyerPremiumTotal} {detail.currency}
        </p>
        <p>
          Tax: {detail.taxTotal} {detail.currency}
        </p>
        <p>Payment terms: {detail.paymentTerms}</p>
        {detail.invoiceFooter ? <p>Footer: {detail.invoiceFooter}</p> : null}
        <p>
          Delivery:{' '}
          {detail.delivery
            ? `${deliveryStatusLabel(detail.delivery.status)} (attempts: ${detail.delivery.retryCount})`
            : 'Not queued'}
        </p>
      </TextContent>
    </SpaceBetween>
  );
}

function InvoicePreview({ preview }: { preview: Preview }) {
  return (
    <SpaceBetween size="m">
      <TextContent>
        <h3>{preview.subject}</h3>
        <p>Recipient: {preview.to}</p>
      </TextContent>
      <iframe
        title="Exact invoice email preview"
        sandbox=""
        srcDoc={preview.htmlBody}
        style={{ background: 'white', border: '1px solid #879596', minHeight: 420, width: '100%' }}
      />
      <Container header={<Header variant="h3">Plain-text body</Header>}>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{preview.textBody}</pre>
      </Container>
    </SpaceBetween>
  );
}

function invoiceStatusType(status: string): 'success' | 'warning' | 'error' | 'info' | 'stopped' {
  if (status === 'approved') return 'success';
  if (status === 'voided') return 'stopped';
  if (status === 'draft') return 'warning';
  return 'info';
}
function invoiceStatusLabel(status: string): string {
  return status === 'draft'
    ? 'Approval required'
    : status === 'approved'
      ? 'Approved - queued or delivered'
      : status === 'voided'
        ? 'Voided'
        : status;
}
function deliveryStatusLabel(status: string): string {
  return status === 'provider_accepted'
    ? 'Provider accepted'
    : status === 'queued'
      ? 'Queued'
      : status[0]?.toUpperCase() + status.slice(1);
}
function jobStatusLabel(status: string): string {
  return status.replaceAll('_', ' ');
}
function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString() : 'Not recorded';
}
