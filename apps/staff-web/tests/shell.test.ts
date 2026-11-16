import test from 'node:test';
import assert from 'node:assert/strict';
import {
  navigationItems,
  restoreAuthorizedTenant,
  selectedTenantStorageKey,
  selectAuthorizedTenant,
  type StaffTenant,
} from '../src/shell.ts';
import { classifyApiError, createStaffApiClient, StaffApiError } from '../src/api-client.ts';
import {
  canEditAuction,
  canEditDefaults,
  displayRate,
  editableSettlementForm,
  settlementErrorMessage,
} from '../src/settlement-contract.ts';
import { invoiceDashboardPolicy, invoiceSelection } from '../src/invoice-dashboard-contract.ts';

const tenant: StaffTenant = {
  companyName: 'Tenant A',
  membershipId: 'membership-a',
  role: 'auction_manager',
  slug: 'tenant-a',
  tenantId: 'tenant-a',
};

test('staff navigation exposes routed operations without using visibility as authorization', () => {
  assert.equal(
    navigationItems.some((item) => item.href === '/settlement'),
    true,
  );
  assert.equal(
    navigationItems.some((item) => item.href === '/settings'),
    true,
  );
  assert.equal(selectAuthorizedTenant([tenant], 'tenant-b'), undefined);
});

test('selected tenant restoration accepts only a currently server-authorized tenant', () => {
  const config = { apiBaseUrl: 'https://api.example.test', appEnv: 'local' as const };
  assert.equal(
    selectedTenantStorageKey(config, 'user-a'),
    'auctionpro:local:staff:user-a:selected-tenant',
  );
  assert.deepEqual(restoreAuthorizedTenant([tenant], 'tenant-a'), tenant);
  assert.equal(restoreAuthorizedTenant([tenant], 'tenant-b'), undefined);
});

test('staff API client carries opaque request IDs and maps safe error envelopes', async () => {
  const requests: Array<{ headers: Record<string, string>; url: string }> = [];
  const client = createStaffApiClient(
    'https://api.example.test/',
    'secret-token',
    async (url, init) => {
      requests.push({
        headers: (init?.headers || {}) as Record<string, string>,
        url: String(url),
      });
      return {
        json: async () => ({ error: 'staff_tenant_membership_not_found', request_id: 'request-1' }),
        ok: false,
        status: 403,
      } as Response;
    },
    () => 'request-1',
  );

  await assert.rejects(client.get('/staff/tenants'), (error: unknown) => {
    assert.equal((error as StaffApiError).code, 'staff_tenant_membership_not_found');
    assert.equal(classifyApiError(error), 'forbidden');
    return true;
  });
  assert.deepEqual(requests[0], {
    headers: { authorization: 'Bearer secret-token', 'x-request-id': 'request-1' },
    url: 'https://api.example.test/staff/tenants',
  });
});

test('settlement UI follows the approved role matrix and preserves explicit zero', () => {
  assert.equal(canEditDefaults('account_owner'), true);
  assert.equal(canEditDefaults('auction_manager'), false);
  assert.equal(canEditDefaults('finance_staff'), false);
  assert.equal(canEditDefaults('support_operator'), false);
  assert.equal(canEditAuction('auction_manager', false), true);
  assert.equal(canEditAuction('finance_staff', false), false);
  assert.equal(canEditAuction('support_operator', false), false);
  assert.equal(canEditAuction('auction_manager', true), false);
  assert.equal(displayRate('0.0000'), '0.0000%');
  assert.equal(displayRate(null), 'Not configured');
});

test('invoice dashboard hides actions from support and shows invoices only after close', () => {
  assert.deepEqual(invoiceDashboardPolicy('finance_staff', 'closed'), {
    actionAllowed: true,
    preClose: false,
    showInvoices: true,
  });
  assert.deepEqual(invoiceDashboardPolicy('support_operator', 'closed'), {
    actionAllowed: false,
    preClose: false,
    showInvoices: true,
  });
  assert.deepEqual(invoiceDashboardPolicy('finance_staff', 'published'), {
    actionAllowed: true,
    preClose: true,
    showInvoices: false,
  });
  assert.deepEqual(
    invoiceSelection(
      Array.from({ length: 105 }, (_, id) => ({ id: String(id) })),
      100,
    ),
    Array.from({ length: 100 }, (_, id) => ({ id: String(id) })),
  );
  const selected: { id: string; invoiceNumber: string }[] = invoiceSelection(
    [
      { id: 'invoice-1', invoiceNumber: 'INV-1' },
      { id: 'invoice-2', invoiceNumber: 'INV-2' },
    ],
    1,
  );
  assert.deepEqual(selected, [{ id: 'invoice-1', invoiceNumber: 'INV-1' }]);
});

test('settlement save form strips server-managed fields before PUT', () => {
  assert.deepEqual(
    editableSettlementForm({
      buyerPremiumRate: '0.0000',
      taxRate: '5.0000',
      taxBase: 'hammer',
      invoiceApprovalMode: 'approval_required',
      paymentTerms: 'Due within 14 days.',
      invoiceFooter: 'Thank you.',
      revision: 4,
      roundingPolicy: 'per_line_half_up_2dp',
      updatedAt: '2026-09-14T00:00:00.000Z',
      auctionId: 'auction-a',
      currency: 'CAD',
      frozenAt: null,
      isReady: true,
      missingFields: [],
    }),
    {
      buyerPremiumRate: '0.0000',
      taxRate: '5.0000',
      taxBase: 'hammer',
      invoiceApprovalMode: 'approval_required',
      paymentTerms: 'Due within 14 days.',
      invoiceFooter: 'Thank you.',
      expectedRevision: 4,
    },
  );
});

test('settlement UI exposes safe actionable conflict errors', () => {
  assert.match(
    settlementErrorMessage(new StaffApiError('settlement_configuration_conflict', 409, 'req-1')),
    /changed in another session/,
  );
  assert.doesNotMatch(
    settlementErrorMessage(new StaffApiError('settlement_configuration_invalid', 400)),
    /payment|footer/i,
  );
});
