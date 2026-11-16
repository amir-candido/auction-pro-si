const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

test('invoice approval exposes only narrow app functions and preserves outbox linkage contract', async () => {
  if (!process.env.MIGRATOR_DATABASE_URL) return;
  const client = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await client.connect();
  try {
    const result = await client.query(`
      select
        has_function_privilege('auctionpro_app', 'approve_invoice(uuid,text)', 'execute') as app_can_approve,
        has_function_privilege('auctionpro_app', 'approve_invoices_for_auction(uuid,integer,text)', 'execute') as app_can_bulk_approve,
        has_function_privilege('auctionpro_app', 'void_invoice(uuid,text,text)', 'execute') as app_can_void,
        has_function_privilege('auctionpro_worker', 'approve_invoice(uuid,text)', 'execute') as worker_can_approve,
        has_table_privilege('auctionpro_app', 'email_outbox', 'update') as app_can_update_outbox,
        has_table_privilege('auctionpro_worker', 'invoices', 'select') as worker_can_read_invoices,
        has_function_privilege('auctionpro_worker', 'load_claimed_invoice_email_snapshot(uuid)', 'execute') as worker_can_load_claimed_snapshot,
        has_function_privilege('auctionpro_app', 'load_claimed_invoice_email_snapshot(uuid)', 'execute') as app_can_load_claimed_snapshot,
        pg_get_functiondef('load_claimed_invoice_email_snapshot(uuid)'::regprocedure) like $snapshot$%set_config('app.current_tenant_id', v_outbox.tenant_id::text, true)%$snapshot$ as snapshot_sets_derived_tenant,
        pg_get_functiondef('load_claimed_invoice_email_snapshot(uuid)'::regprocedure) like $claim$%status = 'processing'%$claim$ as snapshot_requires_processing_outbox,
        to_regprocedure('public.queue_invoice_winner_email(uuid,uuid)') is not null as has_private_queue_helper,
        exists (select 1 from pg_constraint where conname = 'email_outbox_invoice_fk') as has_invoice_fk,
        exists (select 1 from pg_trigger where tgname = 'email_outbox_link_invoice_before_insert') as has_invoice_link_trigger,
        exists (
          select 1 from pg_policies
          where schemaname = 'public' and tablename = 'email_outbox'
            and policyname = 'email_outbox_invoice_void_cancel_update'
            and cmd = 'UPDATE' and roles::text like '%auctionpro_system_functions%'
            and qual like '%app.invoice_void_id%'
            and with_check like '%cancelled%'
        ) as has_narrow_void_policy
    `);
    assert.deepEqual(result.rows[0], {
      app_can_approve: true,
      app_can_bulk_approve: true,
      app_can_void: true,
      worker_can_approve: false,
      app_can_update_outbox: false,
      worker_can_read_invoices: false,
      worker_can_load_claimed_snapshot: true,
      app_can_load_claimed_snapshot: false,
      snapshot_sets_derived_tenant: true,
      snapshot_requires_processing_outbox: true,
      has_private_queue_helper: true,
      has_invoice_fk: true,
      has_invoice_link_trigger: true,
      has_narrow_void_policy: true,
    });
  } finally {
    await client.end();
  }
});
