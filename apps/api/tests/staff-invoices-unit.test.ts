import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getSettlementJobStatus,
  invoiceRouteRequiresInvoiceId,
  parseInvoicePage,
  renderInvoiceWinnerPreview,
} from '../src/staff-invoices.ts';

test('auction-scoped settlement reads do not require an invoice ID', () => {
  assert.equal(invoiceRouteRequiresInvoiceId('job'), false);
  assert.equal(invoiceRouteRequiresInvoiceId('list'), false);
  assert.equal(invoiceRouteRequiresInvoiceId('approveAll'), false);
  assert.equal(invoiceRouteRequiresInvoiceId('detail'), true);
  assert.equal(invoiceRouteRequiresInvoiceId('preview'), true);
  assert.equal(invoiceRouteRequiresInvoiceId('approve'), true);
  assert.equal(invoiceRouteRequiresInvoiceId('void'), true);
});

test('invoice reads enforce bounded pagination', () => {
  assert.deepEqual(parseInvoicePage(new URLSearchParams('page=2&pageSize=100')), {
    page: 2,
    pageSize: 100,
  });
  assert.throws(
    () => parseInvoicePage(new URLSearchParams('pageSize=101')),
    /staff_invoice_invalid_pagination/,
  );
});

test('settlement job reads use the durable lifecycle column names', async () => {
  const queries: string[] = [];
  const client = {
    async query(sql: string) {
      queries.push(sql);
      return {
        rows: [
          {
            id: 'job',
            status: 'failed',
            attempt_count: 8,
            max_attempts: 8,
            last_error: 'failure',
            available_at: null,
          },
        ],
        rowCount: 1,
      };
    },
  };
  const result = await getSettlementJobStatus(
    client as never,
    {
      companyName: 'Tenant',
      membershipId: 'membership',
      slug: 'tenant',
      tenantId: 'tenant',
      userId: 'user',
      role: 'finance_staff',
      requestId: 'request',
    } as never,
    'auction',
  );
  assert.equal((result.job as Record<string, unknown>).last_error, 'failure');
  assert.match(queries[0], /last_error_message as last_error/);
  assert.match(queries[0], /next_attempt_at as available_at/);
});

test('invoice preview renders immutable invoice snapshots without raw HTML injection', () => {
  const preview = renderInvoiceWinnerPreview({
    id: 'invoice',
    auctionId: 'auction',
    auctionRegistrationId: 'registration',
    invoiceNumber: '2026-0001',
    invoiceYear: 2026,
    currency: 'CAD',
    auctionTitle: '<Auction>',
    status: 'approved',
    subtotal: '10.00',
    buyerPremiumTotal: '1.00',
    taxTotal: '1.43',
    total: '12.43',
    paymentTerms: 'Pay within 7 days',
    invoiceFooter: null,
    approvedAt: null,
    createdAt: '',
    updatedAt: '',
    delivery: null,
    lines: [
      {
        lineNumber: 1,
        lotNumber: '1',
        lotTitle: '<Lot>',
        currency: 'CAD',
        hammerAmount: '10.00',
        buyerPremiumAmount: '1.00',
        taxAmount: '1.43',
        lineTotal: '12.43',
      },
    ],
  });
  assert.match(preview.htmlBody, /&lt;Auction&gt;/);
  assert.doesNotMatch(preview.htmlBody, /<Auction>/);
});
