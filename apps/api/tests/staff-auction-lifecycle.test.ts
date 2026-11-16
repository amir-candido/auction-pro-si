import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStaffAuctionPublishInput,
  runStaffLifecycle,
  staffLifecycleErrorResponse,
  staffLifecycleIdsFromPath,
} from '../src/staff-auction-lifecycle.ts';
import type { StaffTenantContext } from '../src/staff-tenant-context.ts';

const tenantId = '89542c79-9ed8-4939-9e65-337068a0c613';
const auctionId = 'be80989d-9071-4f61-8817-a8cf4fe93742';
const lotId = 'b97a0335-e961-4df2-b55e-11259066bbcf';

const owner: StaffTenantContext = {
  companyName: 'Fixture tenant',
  membershipId: 'b4cc87df-593e-430f-b18d-44e81d28e739',
  requestId: 'lifecycle-test',
  role: 'account_owner',
  slug: 'fixture',
  tenantId,
  userId: '85622d9a-fb43-430f-bc56-02032edcb5c0',
};

test('lifecycle paths and publication body accept only the intended operation', () => {
  assert.deepEqual(
    staffLifecycleIdsFromPath(
      `/staff/tenants/${tenantId}/auctions/${auctionId}/publish`,
      'publishAuction',
    ),
    { auctionId, lotId: null },
  );
  assert.deepEqual(
    staffLifecycleIdsFromPath(
      `/staff/tenants/${tenantId}/auctions/${auctionId}/lots/${lotId}/publish`,
      'publishLot',
    ),
    { auctionId, lotId },
  );
  assert.deepEqual(
    staffLifecycleIdsFromPath(
      `/staff/tenants/${tenantId}/auctions/${auctionId}/open`,
      'openAuction',
    ),
    { auctionId, lotId: null },
  );
  assert.equal(
    staffLifecycleIdsFromPath(
      `/staff/tenants/${tenantId}/auctions/${auctionId}/open`,
      'publishAuction',
    ),
    null,
  );
  assert.equal(
    staffLifecycleIdsFromPath(
      `/staff/tenants/${tenantId}/auctions/not-a-uuid/publish`,
      'publishAuction',
    ),
    null,
  );
  assert.equal(parseStaffAuctionPublishInput({ expectedRevision: 2 }), 2);
  assert.throws(() => parseStaffAuctionPublishInput({ expectedRevision: 2, tenantId }));
  assert.throws(() => parseStaffAuctionPublishInput({ expectedRevision: 0 }));
});

test('publication uses the frozen-configuration function and audits within the same transaction', async () => {
  const calls: { sql: string; values: unknown[] | undefined }[] = [];
  const client = {
    async query(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      return { rows: [{ result: { auctionId, status: 'published' } }] };
    },
  };
  const ids = { auctionId, lotId: null };
  const result = await runStaffLifecycle(client as never, owner, 'publishAuction', ids, 2);
  assert.equal(result.status, 'published');
  assert.match(calls[0].sql, /publish_auction_with_settlement_configuration/);
  assert.deepEqual(calls[0].values, [auctionId, 2]);
  assert.match(calls[1].sql, /auction\.published/);
  assert.deepEqual(calls[1].values, [tenantId, auctionId, owner.userId, owner.requestId]);
});

test('finance and support staff cannot invoke lifecycle database functions', async () => {
  const client = {
    async query() {
      throw new Error('database should not be reached');
    },
  };
  for (const role of ['finance_staff', 'support_operator'] as const) {
    await assert.rejects(
      runStaffLifecycle(client as never, { ...owner, role }, 'openAuction', {
        auctionId,
        lotId: null,
      }),
      /staff_lifecycle_forbidden/,
    );
  }
  assert.equal(staffLifecycleErrorResponse({ code: 'P0001' }, 'request').statusCode, 409);
  assert.equal(staffLifecycleErrorResponse({ code: '42501' }, 'request').statusCode, 403);
});
