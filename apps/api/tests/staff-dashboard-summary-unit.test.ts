import test from 'node:test';
import assert from 'node:assert/strict';
import { getStaffDashboardSummary } from '../src/staff-dashboard-summary.ts';
import type { StaffTenantContext } from '../src/staff-tenant-context.ts';

type DashboardQueryClient = Parameters<typeof getStaffDashboardSummary>[0];

const tenantContext: StaffTenantContext = {
  companyName: 'Tenant A',
  membershipId: '00000000-0000-4000-8000-000000000011',
  requestId: 'staff-dashboard-unit',
  role: 'auction_manager',
  slug: 'tenant-a',
  tenantId: '00000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000012',
};

const auctionId = '00000000-0000-4000-8000-000000000021';
const serverTime = new Date('2026-07-15T12:00:00.000Z');

test('staff dashboard summary returns not-enabled email placeholder when outbox is absent', async () => {
  const summary = await getStaffDashboardSummary(
    fakeDashboardClient({ emailOutboxExists: false, emailOutboxReadable: false }),
    tenantContext,
    { auctionId },
  );

  assert.deepEqual(summary.failedEmailCount, {
    count: 0,
    failed: 0,
    retrying: 0,
    source: 'not_enabled',
    status: 'no_signal',
  });
  assert.deepEqual(summary.failedEmailSummary, {
    backlogCount: 0,
    failedCount: 0,
    recentFailedRows: [],
    retryingCount: 0,
    source: 'not_enabled',
    status: 'no_signal',
  });
});

test('staff dashboard summary returns real failed email counts when outbox is readable', async () => {
  const summary = await getStaffDashboardSummary(
    fakeDashboardClient({
      emailOutboxExists: true,
      emailOutboxReadable: true,
      failedEmailCount: 3,
      retryingEmailCount: 2,
      retryBacklogCount: 1,
    }),
    tenantContext,
    { auctionId },
  );

  assert.deepEqual(summary.failedEmailCount, {
    count: 5,
    failed: 3,
    retrying: 2,
    source: 'email_outbox',
    status: 'available',
  });
  assert.deepEqual(summary.failedEmailSummary, {
    backlogCount: 1,
    failedCount: 3,
    recentFailedRows: [],
    retryingCount: 2,
    source: 'email_outbox',
    status: 'available',
  });
});

function fakeDashboardClient(options: {
  emailOutboxExists: boolean;
  emailOutboxReadable: boolean;
  failedEmailCount?: number;
  retryBacklogCount?: number;
  retryingEmailCount?: number;
}): DashboardQueryClient {
  return {
    async query(queryText: string) {
      if (queryText.includes('from auctions')) {
        return result([
          {
            bidding_closes_at: new Date('2026-07-15T18:00:00.000Z'),
            bidding_opens_at: new Date('2026-07-15T10:00:00.000Z'),
            currency: 'CAD',
            id: auctionId,
            server_time: serverTime,
            status: 'open',
            tenant_id: tenantContext.tenantId,
            timezone: 'America/Edmonton',
            title: 'Dashboard Unit Auction',
          },
        ]);
      }

      if (queryText.includes('from lots')) {
        return result([]);
      }

      if (queryText.includes('from auction_registrations ar')) {
        return result([]);
      }

      if (queryText.includes('from auction_registrations')) {
        return result([
          {
            awaiting_review_count: 0,
            blocked_count: 0,
            limit_reached_count: 0,
            ready_count: 0,
          },
        ]);
      }

      if (queryText.includes('from bids b')) {
        return result([]);
      }

      if (queryText.includes('from bid_attempts ba')) {
        return result([]);
      }

      if (queryText.includes("to_regclass('public.email_outbox')")) {
        return result([
          {
            exists: options.emailOutboxExists,
            readable: options.emailOutboxReadable,
          },
        ]);
      }

      if (queryText.includes('from email_outbox') && queryText.includes('failed_count')) {
        return result([
          {
            backlog_count: options.retryBacklogCount ?? 0,
            failed_count: options.failedEmailCount ?? 0,
            retrying_count: options.retryingEmailCount ?? 0,
          },
        ]);
      }

      if (queryText.includes('from email_outbox')) {
        return result([]);
      }

      throw new Error(`Unexpected query: ${queryText}`);
    },
  } as unknown as DashboardQueryClient;
}

function result<T>(rows: T[]) {
  return {
    rowCount: rows.length,
    rows,
  };
}
