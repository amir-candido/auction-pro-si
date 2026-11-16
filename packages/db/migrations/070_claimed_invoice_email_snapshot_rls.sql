-- Slice 25: read immutable invoice content only through a currently claimed
-- winner-email outbox row. The system-function role remains subject to RLS.

set role auctionpro_system_functions;

create or replace function load_claimed_invoice_email_snapshot(
  p_outbox_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_outbox email_outbox%rowtype;
  v_invoice invoices%rowtype;
begin
  select * into v_outbox
  from email_outbox
  where id = p_outbox_id
    and status = 'processing'
    and processing_started_at is not null
    and template_key in ('invoice_winner', 'winner_invoice')
    and invoice_id is not null;

  if not found then
    return null;
  end if;

  perform set_config('app.current_tenant_id', v_outbox.tenant_id::text, true);

  select * into v_invoice
  from invoices
  where tenant_id = v_outbox.tenant_id
    and id = v_outbox.invoice_id;

  if not found or v_invoice.status <> 'approved' then
    return null;
  end if;

  return jsonb_build_object(
    'invoiceId', v_invoice.id,
    'invoiceNumber', v_invoice.invoice_number,
    'auctionId', v_invoice.auction_id,
    'auctionTitle', v_invoice.auction_title_snapshot,
    'currency', v_invoice.currency,
    'total', v_invoice.total::text,
    'paymentTerms', v_invoice.payment_terms_snapshot,
    'invoiceFooter', v_invoice.invoice_footer_snapshot,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'lotNumber', l.lot_number_snapshot,
        'lotTitle', l.lot_title_snapshot,
        'lineTotal', l.line_total::text,
        'currency', l.currency
      ) order by l.line_number)
      from invoice_lines l
      where l.tenant_id = v_invoice.tenant_id
        and l.invoice_id = v_invoice.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function load_claimed_invoice_email_snapshot(uuid) from public;
grant execute on function load_claimed_invoice_email_snapshot(uuid) to auctionpro_worker;

-- Preserve compatibility during a migration-before-code deployment. The old
-- signature is now constrained to an actively processing linked outbox row.
create or replace function load_invoice_email_snapshot(
  p_tenant_id uuid,
  p_invoice_id uuid
)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select load_claimed_invoice_email_snapshot(eo.id)
  from email_outbox eo
  where eo.tenant_id = p_tenant_id
    and eo.invoice_id = p_invoice_id
    and eo.status = 'processing'
    and eo.processing_started_at is not null
    and eo.template_key in ('invoice_winner', 'winner_invoice')
  order by eo.id
  limit 1
$$;

revoke all on function load_invoice_email_snapshot(uuid, uuid) from public;
grant execute on function load_invoice_email_snapshot(uuid, uuid) to auctionpro_worker;

reset role;
