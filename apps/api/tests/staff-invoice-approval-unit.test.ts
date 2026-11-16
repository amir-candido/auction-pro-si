import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approveAllStaffInvoices,
  approveStaffInvoice,
  invoiceMutationFromPath,
  isInvoiceBulkApprovalPath,
  parseInvoiceVoidInput,
  StaffInvoiceError,
  voidStaffInvoice,
} from '../src/staff-invoices.ts';

const tenant = '00000000-0000-4000-8000-000000000001';
const auction = '00000000-0000-4000-8000-000000000002';
const invoice = '00000000-0000-4000-8000-000000000003';
const staffUser = '00000000-0000-4000-8000-000000000004';

const context = {
  companyName: 'AuctionPro',
  membershipId: '00000000-0000-4000-8000-000000000005',
  requestId: 'request-1',
  role: 'finance_staff' as const,
  slug: 'auctionpro',
  tenantId: tenant,
  userId: staffUser,
};

test('invoice mutation paths are tenant/auction scoped and explicit', () => {
  assert.deepEqual(
    invoiceMutationFromPath(
      `/staff/tenants/${tenant}/auctions/${auction}/settlement-invoices/${invoice}/approve`,
    ),
    { invoiceId: invoice, action: 'approve' },
  );
  assert.deepEqual(
    invoiceMutationFromPath(
      `/staff/tenants/${tenant}/auctions/${auction}/settlement-invoices/${invoice}/void`,
    ),
    { invoiceId: invoice, action: 'void' },
  );
  assert.equal(
    isInvoiceBulkApprovalPath(
      `/staff/tenants/${tenant}/auctions/${auction}/settlement-invoices/approve-all`,
    ),
    true,
  );
  assert.equal(
    invoiceMutationFromPath(
      `/staff/tenants/${tenant}/auctions/${auction}/settlement-invoices/not-a-uuid/approve`,
    ),
    null,
  );
});

test('void input requires a bounded non-empty reason', () => {
  assert.deepEqual(parseInvoiceVoidInput({ reason: 'Duplicate invoice' }), {
    reason: 'Duplicate invoice',
  });
  assert.throws(() => parseInvoiceVoidInput({ reason: '   ' }), /invoice_void_reason_required/);
  assert.throws(
    () => parseInvoiceVoidInput({ reason: 'x'.repeat(1001) }),
    /invoice_void_reason_required/,
  );
});

test('invoice actions use only server-derived identifiers and keep support operators denied', async () => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const client = {
    async query(sql: string, values: unknown[] = []) {
      calls.push({ sql, values });
      return {
        command: 'SELECT',
        fields: [],
        oid: 0,
        rowCount: 1,
        rows: [{ result: { invoiceId: invoice, auctionId: auction, status: 'approved' } }],
      };
    },
  } as unknown as Parameters<typeof approveStaffInvoice>[0];

  await assert.rejects(
    () => approveStaffInvoice(client, { ...context, role: 'support_operator' }, auction, invoice),
    (error: unknown) =>
      error instanceof StaffInvoiceError && error.code === 'staff_invoice_forbidden',
  );
  assert.equal(calls.length, 0);

  await approveStaffInvoice(client, context, auction, invoice);
  assert.deepEqual(calls[0].values, [invoice, context.requestId]);
  assert.equal(calls[0].values.includes(tenant), false);

  calls.length = 0;
  await approveAllStaffInvoices(client, context, auction);
  assert.match(calls[0].sql, /approve_invoices_for_auction\(\$1::uuid, 100, \$2::text\)/);
  assert.deepEqual(calls[0].values, [auction, context.requestId]);

  calls.length = 0;
  await voidStaffInvoice(client, context, auction, invoice, 'Duplicate invoice');
  assert.deepEqual(calls[0].values, [invoice, 'Duplicate invoice', context.requestId]);
});
