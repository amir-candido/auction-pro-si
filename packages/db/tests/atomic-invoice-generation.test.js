const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

function connectionStringFor(name) {
  if (!process.env[name]) throw new Error(`Set ${name} before running database tests.`);
  return process.env[name];
}

async function withClient(connectionString, callback) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function withContext(client, context, callback) {
  await client.query('begin');
  try {
    await setLocalTenantContext(client, context);
    const result = await callback();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function cleanupFixture(admin, tenantId) {
  if (!tenantId) return;
  await admin.query('begin');
  try {
    await admin.query('alter table invoices disable trigger invoices_immutable_content');
    await admin.query('alter table invoice_lines disable trigger invoice_lines_immutable');
    await admin.query('delete from audit_events where tenant_id = $1', [tenantId]);
    await admin.query('delete from email_outbox where tenant_id = $1', [tenantId]);
    await admin.query('delete from invoice_lines where tenant_id = $1', [tenantId]);
    await admin.query('delete from invoices where tenant_id = $1', [tenantId]);
    await admin.query('alter table invoice_lines enable trigger invoice_lines_immutable');
    await admin.query('alter table invoices enable trigger invoices_immutable_content');
    await admin.query('delete from invoice_number_counters where tenant_id = $1', [tenantId]);
    await admin.query('delete from settlement_jobs where tenant_id = $1', [tenantId]);
    await admin.query('delete from lots where tenant_id = $1', [tenantId]);
    await admin.query('delete from auction_registrations where tenant_id = $1', [tenantId]);
    await admin.query('delete from bidder_profiles where tenant_id = $1', [tenantId]);
    await admin.query('delete from auction_settlement_configurations where tenant_id = $1', [
      tenantId,
    ]);
    await admin.query('delete from auctions where tenant_id = $1', [tenantId]);
    await admin.query('delete from tenants where id = $1', [tenantId]);
    await admin.query('commit');
  } catch (error) {
    await admin.query('rollback').catch(() => {});
    throw error;
  }
}

test('atomic settlement generation is a worker-only claimed-job boundary', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const result = await client.query(`
      select
        has_function_privilege(
          'auctionpro_worker',
          'process_claimed_settlement_job(uuid,uuid,text)',
          'execute'
        ) as worker_can_process,
        has_function_privilege(
          'auctionpro_app',
          'process_claimed_settlement_job(uuid,uuid,text)',
          'execute'
        ) as app_can_process,
        has_table_privilege('auctionpro_worker', 'invoices', 'select') as worker_can_read_invoices,
        has_table_privilege('auctionpro_worker', 'invoice_lines', 'insert') as worker_can_insert_lines
    `);

    assert.deepEqual(result.rows[0], {
      app_can_process: false,
      worker_can_insert_lines: false,
      worker_can_process: true,
      worker_can_read_invoices: false,
    });
  });
});

test('invoice generation function records a safe definer boundary and no caller tenant input', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const result = await client.query(`
      select
        p.prosecdef as is_security_definer,
        pg_get_userbyid(p.proowner) as owner,
        pg_get_functiondef(p.oid) like $pattern$%set_config('app.current_tenant_id', v_tenant_id::text, true)%$pattern$ as derives_local_tenant,
        pg_get_functiondef(p.oid) not like '%p_tenant_id%' as rejects_caller_tenant
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'process_claimed_settlement_job'
        and pg_get_function_identity_arguments(p.oid) = 'p_job_id uuid, p_claim_token uuid, p_request_id text'
    `);

    assert.deepEqual(result.rows, [
      {
        derives_local_tenant: true,
        is_security_definer: true,
        owner: 'auctionpro_system_functions',
        rejects_caller_tenant: true,
      },
    ]);
  });
});

test('claimed generation consolidates sold lots, uses frozen terms, and completes zero-winner auctions', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (admin) => {
    const suffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
    const slug = `invoice-generation-${suffix}`;
    const email = `invoice-generation-${suffix}@example.test`;
    const previous = await admin.query('select id from tenants where slug = $1', [slug]);
    for (const row of previous.rows) await cleanupFixture(admin, row.id);
    await admin.query('delete from users where email = $1', [email]);

    const tenantId = (
      await admin.query(
        `insert into tenants (slug, company_name) values ($1, 'Invoice Generation Test') returning id`,
        [slug],
      )
    ).rows[0].id;
    const userId = (
      await admin.query(`insert into users (email) values ($1) returning id`, [email])
    ).rows[0].id;

    try {
      const profileId = (
        await admin.query(
          `insert into bidder_profiles (tenant_id, user_id, first_name, last_name, email)
           values ($1, $2, 'Test', 'Winner', $3) returning id`,
          [tenantId, userId, email],
        )
      ).rows[0].id;

      const auctions = [];
      for (const [title, approvalMode] of [
        ['Consolidated invoice auction', 'approval_required'],
        ['Automatic invoice auction', 'automatic'],
        ['Zero winner auction', 'automatic'],
        ['Retry after invalid outcome auction', 'approval_required'],
        ['Bulk approval auction', 'approval_required'],
      ]) {
        const auctionId = (
          await admin.query(
            `insert into auctions (
               tenant_id, title, timezone, currency, bidding_opens_at, bidding_closes_at
             ) values ($1, $2, 'UTC', 'CAD', now(), now() + interval '1 day') returning id`,
            [tenantId, title],
          )
        ).rows[0].id;
        await admin.query(
          `insert into auction_settlement_configurations (
             tenant_id, auction_id, buyer_premium_rate, tax_rate, tax_base,
             invoice_approval_mode, payment_terms, created_by_user_id, updated_by_user_id
           ) values ($1, $2, 15, 5, 'hammer_plus_premium', $3, 'Frozen terms', $4, $4)`,
          [tenantId, auctionId, approvalMode, userId],
        );
        await admin.query(
          `update auction_settlement_configurations
              set frozen_at = now() + interval '2 seconds', revision = revision + 1
            where tenant_id = $1 and auction_id = $2`,
          [tenantId, auctionId],
        );
        auctions.push({ auctionId, title, approvalMode });
      }

      const [invoiceAuction, automaticAuction, zeroAuction, retryAuction, bulkAuction] = auctions;
      const registrationId = (
        await admin.query(
          `insert into auction_registrations (
             tenant_id, auction_id, bidder_profile_id, user_id, registration_status,
             readiness_status
           ) values ($1, $2, $3, $4, 'approved', 'ready') returning id`,
          [tenantId, invoiceAuction.auctionId, profileId, userId],
        )
      ).rows[0].id;

      for (const [lotNumber, title, hammer] of [
        ['1', 'First sold lot', 100],
        ['2', 'Second sold lot', 20],
      ]) {
        await admin.query(
          `insert into lots (
             tenant_id, auction_id, lot_number, title, opening_bid_amount,
             minimum_bid_increment, scheduled_close_at, effective_close_at, status,
             final_winner_bidder_profile_id, final_winner_auction_registration_id,
             final_sale_amount, finalized_at
           ) values ($1, $2, $3, $4, 1, 1, now(), now(), 'sold', $5, $6, $7, now())`,
          [tenantId, invoiceAuction.auctionId, lotNumber, title, profileId, registrationId, hammer],
        );
      }
      const automaticRegistrationId = (
        await admin.query(
          `insert into auction_registrations (
             tenant_id, auction_id, bidder_profile_id, user_id, registration_status,
             readiness_status
           ) values ($1, $2, $3, $4, 'approved', 'ready') returning id`,
          [tenantId, automaticAuction.auctionId, profileId, userId],
        )
      ).rows[0].id;
      await admin.query(
        `insert into lots (
           tenant_id, auction_id, lot_number, title, opening_bid_amount,
           minimum_bid_increment, scheduled_close_at, effective_close_at, status,
           final_winner_bidder_profile_id, final_winner_auction_registration_id,
           final_sale_amount, finalized_at
         ) values ($1, $2, '1', 'Automatic sold lot', 1, 1, now(), now(), 'sold', $3, $4, 50, now())`,
        [tenantId, automaticAuction.auctionId, profileId, automaticRegistrationId],
      );
      const bulkRegistrationId = (
        await admin.query(
          `insert into auction_registrations (
             tenant_id, auction_id, bidder_profile_id, user_id, registration_status,
             readiness_status
           ) values ($1, $2, $3, $4, 'approved', 'ready') returning id`,
          [tenantId, bulkAuction.auctionId, profileId, userId],
        )
      ).rows[0].id;
      await admin.query(
        `insert into lots (
           tenant_id, auction_id, lot_number, title, opening_bid_amount,
           minimum_bid_increment, scheduled_close_at, effective_close_at, status,
           final_winner_bidder_profile_id, final_winner_auction_registration_id,
           final_sale_amount, finalized_at
         ) values ($1, $2, '1', 'Bulk approval sold lot', 1, 1, now(), now(), 'sold', $3, $4, 40, now())`,
        [tenantId, bulkAuction.auctionId, profileId, bulkRegistrationId],
      );
      await admin.query(
        `insert into lots (
           tenant_id, auction_id, lot_number, title, opening_bid_amount,
           minimum_bid_increment, scheduled_close_at, effective_close_at, status
         ) values ($1, $2, '1', 'Passed lot', 1, 1, now(), now(), 'passed')`,
        [tenantId, zeroAuction.auctionId],
      );
      const retryLotId = (
        await admin.query(
          `insert into lots (
             tenant_id, auction_id, lot_number, title, opening_bid_amount,
             minimum_bid_increment, scheduled_close_at, effective_close_at, status
           ) values ($1, $2, '1', 'Unfinalized lot', 1, 1, now(), now(), 'open') returning id`,
          [tenantId, retryAuction.auctionId],
        )
      ).rows[0].id;

      await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
        for (const { auctionId } of auctions) {
          await withContext(
            migrator,
            { actorType: 'system', tenantId, requestId: `invoice-close-${auctionId}` },
            () =>
              migrator.query(
                `update auctions set status = 'closed', closed_at = now()
                  where tenant_id = $1 and id = $2`,
                [tenantId, auctionId],
              ),
          );
        }
      });

      const processed = await withClient(
        connectionStringFor('WORKER_DATABASE_URL'),
        async (worker) => {
          const claims = await worker.query(`select * from claim_settlement_jobs(100, 60)`);
          const fixtureClaims = claims.rows.filter((claim) =>
            auctions.some((auction) => auction.auctionId === claim.auction_id),
          );
          assert.equal(fixtureClaims.length, 5);
          const results = [];
          const invoiceClaims = [];
          for (const claim of fixtureClaims) {
            if (claim.auction_id === retryAuction.auctionId) {
              await assert.rejects(
                worker.query(`select process_claimed_settlement_job($1, $2, $3) as result`, [
                  claim.id,
                  claim.claim_token,
                  `invoice-generation-${claim.auction_id}`,
                ]),
                /auction contains an unfinalized lot/,
              );
              const failedAttempt = await admin.query(
                `select count(*)::integer as invoice_count from invoices
                  where tenant_id = $1 and auction_id = $2`,
                [tenantId, retryAuction.auctionId],
              );
              assert.equal(failedAttempt.rows[0].invoice_count, 0);
              await admin.query(
                `update lots set status = 'passed' where tenant_id = $1 and id = $2`,
                [tenantId, retryLotId],
              );
              const result = await worker.query(
                `select process_claimed_settlement_job($1, $2, $3) as result`,
                [claim.id, claim.claim_token, `invoice-generation-${claim.auction_id}`],
              );
              results.push(result.rows[0].result);
            } else if (
              claim.auction_id === invoiceAuction.auctionId ||
              claim.auction_id === automaticAuction.auctionId ||
              claim.auction_id === bulkAuction.auctionId
            ) {
              invoiceClaims.push(claim);
            } else {
              const result = await worker.query(
                `select process_claimed_settlement_job($1, $2, $3) as result`,
                [claim.id, claim.claim_token, `invoice-generation-${claim.auction_id}`],
              );
              results.push(result.rows[0].result);
            }
          }
          const concurrentResults = await Promise.all(
            invoiceClaims.map(async (claim) =>
              withClient(connectionStringFor('WORKER_DATABASE_URL'), async (concurrentWorker) => {
                const result = await concurrentWorker.query(
                  `select process_claimed_settlement_job($1, $2, $3) as result`,
                  [claim.id, claim.claim_token, `invoice-generation-${claim.auction_id}`],
                );
                return result.rows[0].result;
              }),
            ),
          );
          results.push(...concurrentResults);
          return results;
        },
      );

      assert.deepEqual(
        processed.map((result) => [result.status, result.invoiceCount, result.lineCount]).sort(),
        [
          ['completed', 0, 0],
          ['completed', 0, 0],
          ['completed', 1, 1],
          ['completed', 1, 1],
          ['completed', 1, 2],
        ],
      );

      const invoiceRows = await admin.query(
        `select i.auction_id, i.status, i.approval_actor_type, i.payment_terms_snapshot,
                i.subtotal::text, i.buyer_premium_total::text, i.tax_total::text, i.total::text,
                count(l.id)::integer as line_count,
                sum(l.hammer_amount)::text as line_hammer,
                sum(l.buyer_premium_amount)::text as line_premium,
                sum(l.tax_amount)::text as line_tax,
                sum(l.line_total)::text as line_total
           from invoices i left join invoice_lines l
             on l.tenant_id = i.tenant_id and l.invoice_id = i.id
          where i.tenant_id = $1
          group by i.tenant_id, i.id`,
        [tenantId],
      );
      assert.deepEqual(
        invoiceRows.rows.sort((a, b) => a.auction_id.localeCompare(b.auction_id)),
        [
          {
            auction_id: invoiceAuction.auctionId,
            status: 'draft',
            approval_actor_type: null,
            payment_terms_snapshot: 'Frozen terms',
            subtotal: '120.00',
            buyer_premium_total: '18.00',
            tax_total: '6.90',
            total: '144.90',
            line_count: 2,
            line_hammer: '120.00',
            line_premium: '18.00',
            line_tax: '6.90',
            line_total: '144.90',
          },
          {
            auction_id: automaticAuction.auctionId,
            status: 'approved',
            approval_actor_type: 'system',
            payment_terms_snapshot: 'Frozen terms',
            subtotal: '50.00',
            buyer_premium_total: '7.50',
            tax_total: '2.88',
            total: '60.38',
            line_count: 1,
            line_hammer: '50.00',
            line_premium: '7.50',
            line_tax: '2.88',
            line_total: '60.38',
          },
          {
            auction_id: bulkAuction.auctionId,
            status: 'draft',
            approval_actor_type: null,
            payment_terms_snapshot: 'Frozen terms',
            subtotal: '40.00',
            buyer_premium_total: '6.00',
            tax_total: '2.30',
            total: '48.30',
            line_count: 1,
            line_hammer: '40.00',
            line_premium: '6.00',
            line_tax: '2.30',
            line_total: '48.30',
          },
        ].sort((a, b) => a.auction_id.localeCompare(b.auction_id)),
      );

      const winnerEmailCount = await admin.query(
        `select count(*)::integer as count from email_outbox
          where tenant_id = $1 and auction_id = $2 and template_key = 'invoice_winner'`,
        [tenantId, invoiceAuction.auctionId],
      );
      assert.equal(winnerEmailCount.rows[0].count, 0);
      const automaticEmailCount = await admin.query(
        `select count(*)::integer as count from email_outbox
          where tenant_id = $1 and auction_id = $2 and template_key = 'invoice_winner'`,
        [tenantId, automaticAuction.auctionId],
      );
      assert.equal(automaticEmailCount.rows[0].count, 1);
      const automaticInvoiceEmail = await admin.query(
        `select id, invoice_id from email_outbox
          where tenant_id = $1 and auction_id = $2 and template_key = 'invoice_winner'`,
        [tenantId, automaticAuction.auctionId],
      );
      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const pending = await worker.query(
          `select load_claimed_invoice_email_snapshot($1) as snapshot`,
          [automaticInvoiceEmail.rows[0].id],
        );
        assert.equal(pending.rows[0].snapshot, null);
      });
      await withContext(
        admin,
        { actorType: 'system', tenantId, requestId: 'invoice-email-claim-fixture' },
        () =>
          admin.query(
            `update email_outbox
                set status = 'processing', processing_started_at = now(), updated_at = now()
              where tenant_id = $1 and id = $2 and status = 'pending'`,
            [tenantId, automaticInvoiceEmail.rows[0].id],
          ),
      );
      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const loaded = await worker.query(
          `select load_claimed_invoice_email_snapshot($1) as snapshot`,
          [automaticInvoiceEmail.rows[0].id],
        );
        assert.deepEqual(
          {
            invoiceNumber: loaded.rows[0].snapshot.invoiceNumber,
            total: loaded.rows[0].snapshot.total,
            lineCount: loaded.rows[0].snapshot.lines.length,
          },
          {
            invoiceNumber: (
              await admin.query(
                `select invoice_number from invoices where tenant_id = $1 and id = $2`,
                [tenantId, automaticInvoiceEmail.rows[0].invoice_id],
              )
            ).rows[0].invoice_number,
            total: '60.38',
            lineCount: 1,
          },
        );
        const compatible = await worker.query(
          `select load_invoice_email_snapshot($1, $2) as snapshot`,
          [tenantId, automaticInvoiceEmail.rows[0].invoice_id],
        );
        assert.deepEqual(compatible.rows[0].snapshot, loaded.rows[0].snapshot);
        const unclaimed = await worker.query(
          `select load_claimed_invoice_email_snapshot($1) as snapshot`,
          [automaticInvoiceEmail.rows[0].invoice_id],
        );
        assert.equal(unclaimed.rows[0].snapshot, null);
      });
      await withContext(
        admin,
        {
          actorType: 'system',
          tenantId,
          requestId: 'invoice-simulate-provider-send',
        },
        () =>
          admin.query(
            `update email_outbox set status = 'sent', sent_at = now(), updated_at = now()
              where tenant_id = $1 and auction_id = $2 and template_key = 'invoice_winner'`,
            [tenantId, automaticAuction.auctionId],
          ),
      );

      const numberedInvoices = await admin.query(
        `select invoice_number, invoice_year from invoices
          where tenant_id = $1 and auction_id = any($2::uuid[])
          order by invoice_number`,
        [tenantId, [invoiceAuction.auctionId, automaticAuction.auctionId, bulkAuction.auctionId]],
      );
      assert.equal(numberedInvoices.rows.length, 3);
      assert.equal(new Set(numberedInvoices.rows.map((row) => row.invoice_number)).size, 3);
      assert.equal(new Set(numberedInvoices.rows.map((row) => row.invoice_year)).size, 1);
      for (const row of numberedInvoices.rows) {
        assert.match(row.invoice_number, new RegExp(`^INV-${row.invoice_year}-\\d{6,}$`));
      }
      assert.deepEqual(
        numberedInvoices.rows.map((row) => Number(row.invoice_number.split('-').at(-1))),
        [1, 2, 3],
      );

      const immutableInvoice = await admin.query(
        `select i.id, l.id as line_id from invoices i join invoice_lines l
           on l.tenant_id = i.tenant_id and l.invoice_id = i.id
          where i.tenant_id = $1 and i.auction_id = $2 limit 1`,
        [tenantId, automaticAuction.auctionId],
      );
      await assert.rejects(
        admin.query(`update invoices set total = total + 1 where tenant_id = $1 and id = $2`, [
          tenantId,
          immutableInvoice.rows[0].id,
        ]),
        /immutable/,
      );
      await assert.rejects(
        admin.query(`delete from invoice_lines where tenant_id = $1 and id = $2`, [
          tenantId,
          immutableInvoice.rows[0].line_id,
        ]),
        /immutable/,
      );

      const draftInvoice = await admin.query(
        `select id from invoices where tenant_id = $1 and auction_id = $2`,
        [tenantId, invoiceAuction.auctionId],
      );
      const bulkDraftInvoice = await admin.query(
        `select id from invoices where tenant_id = $1 and auction_id = $2`,
        [tenantId, bulkAuction.auctionId],
      );
      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        const context = {
          actorType: 'staff_user',
          actorUserId: userId,
          tenantId,
          requestId: 'invoice-approval-replay-test',
        };
        const approved = await withContext(
          app,
          context,
          async () =>
            (
              await app.query(`select approve_invoice($1, $2) as result`, [
                draftInvoice.rows[0].id,
                context.requestId,
              ])
            ).rows[0].result,
        );
        const replay = await withContext(
          app,
          { ...context, requestId: 'invoice-approval-replay' },
          async () =>
            (
              await app.query(`select approve_invoice($1, $2) as result`, [
                draftInvoice.rows[0].id,
                'invoice-approval-replay',
              ])
            ).rows[0].result,
        );
        assert.equal(approved.status, 'approved');
        const linkedOutbox = await admin.query(
          `select invoice_id from email_outbox where tenant_id = $1 and id = $2`,
          [tenantId, approved.outboxId],
        );
        assert.equal(linkedOutbox.rows[0].invoice_id, draftInvoice.rows[0].id);
        assert.equal(replay.status, 'already_approved');

        const voided = await withContext(
          app,
          context,
          async () =>
            (
              await app.query(`select void_invoice($1, $2, $3) as result`, [
                draftInvoice.rows[0].id,
                'test replay',
                'invoice-void-test',
              ])
            ).rows[0].result,
        );
        const voidReplay = await withContext(
          app,
          context,
          async () =>
            (
              await app.query(`select void_invoice($1, $2, $3) as result`, [
                draftInvoice.rows[0].id,
                'test replay',
                'invoice-void-replay',
              ])
            ).rows[0].result,
        );
        assert.equal(voided.status, 'voided');
        assert.equal(voided.dispatchPrevented, true);
        assert.equal(voided.cancelledOutboxCount, 1);
        assert.equal(voidReplay.status, 'already_voided');
        assert.equal(voidReplay.dispatchPrevented, false);

        const bulkApproved = await withContext(
          app,
          context,
          async () =>
            (
              await app.query(`select approve_invoices_for_auction($1, 100, $2) as result`, [
                bulkAuction.auctionId,
                'invoice-bulk-approval-test',
              ])
            ).rows[0].result,
        );
        const bulkReplay = await withContext(
          app,
          context,
          async () =>
            (
              await app.query(`select approve_invoices_for_auction($1, 100, $2) as result`, [
                bulkAuction.auctionId,
                'invoice-bulk-approval-replay',
              ])
            ).rows[0].result,
        );
        assert.equal(bulkApproved.approvedCount, 1);
        assert.equal(bulkApproved.outboxCount, 1);
        assert.equal(bulkReplay.approvedCount, 0);
        assert.equal(bulkReplay.outboxCount, 0);
      });
      const cancelledEmail = await admin.query(
        `select status from email_outbox
          where tenant_id = $1 and invoice_id = $2 and template_key = 'invoice_winner'`,
        [tenantId, draftInvoice.rows[0].id],
      );
      assert.deepEqual(
        cancelledEmail.rows.map((row) => row.status),
        ['cancelled'],
      );
      const approvalAudit = await admin.query(
        `select count(*)::integer as count from audit_events
          where tenant_id = $1 and action = 'invoice.approved'
            and metadata->>'invoiceId' = $2`,
        [tenantId, draftInvoice.rows[0].id],
      );
      const voidAudit = await admin.query(
        `select count(*)::integer as count from audit_events
          where tenant_id = $1 and action = 'invoice.voided'
            and metadata->>'invoiceId' = $2`,
        [tenantId, draftInvoice.rows[0].id],
      );
      assert.equal(approvalAudit.rows[0].count, 1);
      assert.equal(voidAudit.rows[0].count, 1);
      const bulkApprovalAudit = await admin.query(
        `select count(*)::integer as count from audit_events
          where tenant_id = $1 and action = 'invoice.approved'
            and metadata->>'invoiceId' = $2`,
        [tenantId, bulkDraftInvoice.rows[0].id],
      );
      assert.equal(bulkApprovalAudit.rows[0].count, 1);
      const bulkEmailCount = await admin.query(
        `select count(*)::integer as count from email_outbox
          where tenant_id = $1 and invoice_id = $2 and template_key = 'invoice_winner'`,
        [tenantId, bulkDraftInvoice.rows[0].id],
      );
      assert.equal(bulkEmailCount.rows[0].count, 1);

      const zeroWinnerInvoiceCount = await admin.query(
        `select count(*)::integer as count from invoices
          where tenant_id = $1 and auction_id = $2`,
        [tenantId, zeroAuction.auctionId],
      );
      assert.equal(zeroWinnerInvoiceCount.rows[0].count, 0);

      const completedJobs = await admin.query(
        `select auction_id, status from settlement_jobs where tenant_id = $1 order by auction_id`,
        [tenantId],
      );
      assert.equal(completedJobs.rows.length, 5);
      assert.ok(completedJobs.rows.every((job) => job.status === 'completed'));
    } finally {
      await cleanupFixture(admin, tenantId);
      await admin.query('delete from users where id = $1', [userId]);
    }
  });
});
