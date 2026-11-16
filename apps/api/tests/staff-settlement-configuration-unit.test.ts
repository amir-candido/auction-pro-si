import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getStaffSettlementDefaults,
  parseStaffSettlementConfigurationInput,
  updateStaffSettlementDefaults,
  updateStaffAuctionSettlementConfiguration,
  type SettlementConfigurationInput,
  type StaffSettlementConfigurationError,
} from '../src/staff-settlement-configuration.ts';
import type { StaffTenantContext } from '../src/staff-tenant-context.ts';

const tenantId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const auctionId = '00000000-0000-4000-8000-000000000003';

const owner: StaffTenantContext = {
  companyName: 'Tenant A',
  membershipId: '00000000-0000-4000-8000-000000000004',
  requestId: 'settlement-unit',
  role: 'account_owner',
  slug: 'tenant-a',
  tenantId,
  userId,
};

const financeStaff = { ...owner, role: 'finance_staff' as const };

const completeInput: SettlementConfigurationInput = {
  buyerPremiumRate: '15.0000',
  taxRate: '5.0000',
  taxBase: 'hammer_plus_premium',
  invoiceApprovalMode: 'approval_required',
  paymentTerms: 'Payment due within 14 days.',
  invoiceFooter: null,
  expectedRevision: 1,
};

type SettlementQueryClient = Parameters<typeof getStaffSettlementDefaults>[0];
type FakeClient = SettlementQueryClient & {
  auditRows: Array<Record<string, unknown>>;
  updateCount: number;
};

test('settlement input is strict, canonical, and preserves explicit zero rates', () => {
  assert.deepEqual(
    parseStaffSettlementConfigurationInput({
      ...completeInput,
      buyerPremiumRate: '0.0000',
      taxRate: '0.0000',
      taxBase: 'hammer',
      expectedRevision: 0,
    }),
    {
      ...completeInput,
      buyerPremiumRate: '0.0000',
      taxRate: '0.0000',
      taxBase: 'hammer',
      expectedRevision: 0,
    },
  );

  for (const invalid of [
    { ...completeInput, extra: true },
    { ...completeInput, buyerPremiumRate: 15 },
    { ...completeInput, buyerPremiumRate: '100.0001' },
    { ...completeInput, taxRate: null, taxBase: 'hammer' },
    { ...completeInput, paymentTerms: '   ' },
  ]) {
    assert.throws(() => parseStaffSettlementConfigurationInput(invalid), {
      code: 'settlement_configuration_invalid',
    });
  }
});

test('tenant defaults are optional on read and read-only roles cannot write them', async () => {
  const empty = await getStaffSettlementDefaults(fakeClient({ defaults: null }), financeStaff);
  assert.equal(empty, null);

  await assert.rejects(
    updateStaffSettlementDefaults(fakeClient({ defaults: null }), financeStaff, {
      ...completeInput,
      expectedRevision: 0,
    }),
    (error: unknown) =>
      (error as StaffSettlementConfigurationError).code ===
      'staff_settlement_configuration_forbidden',
  );

  await assert.rejects(
    updateStaffSettlementDefaults(
      fakeClient({ defaults: null }),
      {
        ...owner,
        role: 'support_operator',
      },
      {
        ...completeInput,
        expectedRevision: 0,
      },
    ),
    (error: unknown) =>
      (error as StaffSettlementConfigurationError).code ===
      'staff_settlement_configuration_forbidden',
  );
});

test('tenant default creation uses revision zero and writes one safe audit event', async () => {
  const client = fakeClient({ defaults: null });
  const result = await updateStaffSettlementDefaults(client, owner, {
    ...completeInput,
    expectedRevision: 0,
  });

  assert.equal(result.revision, 1);
  assert.equal(client.auditRows.length, 1);
  assert.equal(client.auditRows[0].action, 'tenant.settlement_defaults_updated');
  assert.equal(JSON.stringify(client.auditRows[0]).includes('Payment due'), false);
  assert.equal(JSON.stringify(client.auditRows[0]).includes('invoiceFooter'), true);
});

test('auction updates reject stale revisions and frozen configurations before mutation', async () => {
  const staleClient = fakeClient({ auction: auctionRow({ revision: '2', frozen_at: null }) });
  await assert.rejects(
    updateStaffAuctionSettlementConfiguration(staleClient, owner, auctionId, completeInput),
    (error: unknown) =>
      (error as StaffSettlementConfigurationError).code === 'settlement_configuration_conflict',
  );
  assert.equal(staleClient.updateCount, 0);

  const frozenClient = fakeClient({
    auction: auctionRow({ revision: '2', frozen_at: new Date('2026-09-12T00:00:00.000Z') }),
  });
  await assert.rejects(
    updateStaffAuctionSettlementConfiguration(frozenClient, owner, auctionId, {
      ...completeInput,
      expectedRevision: 2,
    }),
    (error: unknown) =>
      (error as StaffSettlementConfigurationError).code === 'settlement_configuration_frozen',
  );
  assert.equal(frozenClient.updateCount, 0);
});

function auctionRow(overrides: Record<string, unknown> = {}) {
  return {
    auction_id: auctionId,
    buyer_premium_rate: '15.0000',
    currency: 'CAD',
    frozen_at: null,
    invoice_approval_mode: 'approval_required',
    invoice_footer: null,
    payment_terms: 'Existing terms',
    revision: '1',
    rounding_policy: 'per_line_half_up_2dp',
    tax_base: 'hammer_plus_premium',
    tax_rate: '5.0000',
    tenant_id: tenantId,
    updated_at: new Date('2026-09-12T00:00:00.000Z'),
    ...overrides,
  };
}

function fakeClient(options: {
  defaults?: Record<string, unknown> | null;
  auction?: Record<string, unknown> | null;
}): FakeClient {
  const state = {
    auditRows: [] as Array<Record<string, unknown>>,
    updateCount: 0,
  };

  return {
    ...state,
    async query(queryText: string, values: unknown[] = []) {
      if (queryText.includes('from tenant_settlement_defaults')) {
        return result(options.defaults ? [options.defaults] : []);
      }
      if (queryText.includes('insert into tenant_settlement_defaults')) {
        return result([
          {
            tenant_id: tenantId,
            buyer_premium_rate: values[1],
            tax_rate: values[2],
            tax_base: values[3],
            rounding_policy: 'per_line_half_up_2dp',
            invoice_approval_mode: values[4],
            payment_terms: values[5],
            invoice_footer: values[6],
            revision: '1',
            updated_at: new Date('2026-09-12T00:00:00.000Z'),
          },
        ]);
      }
      if (queryText.includes('from auctions a')) {
        return result(options.auction ? [options.auction] : []);
      }
      if (queryText.includes('update auction_settlement_configurations')) {
        state.updateCount += 1;
        return result([]);
      }
      if (queryText.includes('insert into audit_events')) {
        state.auditRows.push({ action: values[3], after: values[5] });
        return result([]);
      }
      if (queryText.includes('settlement_configuration_readiness')) {
        return result([{ readiness: { isReady: true, missingFields: [] } }]);
      }
      throw new Error(`Unexpected settlement query: ${queryText}`);
    },
  } as unknown as FakeClient;
}

function result<T>(rows: T[]) {
  return { rowCount: rows.length, rows };
}
