-- Slice 25 Prompt 25.11: keep invoice mail rendering on an immutable,
-- worker-only snapshot boundary. The outbox claim lifecycle is unchanged;
-- the claim now also returns the relational invoice identity.

set role auctionpro_system_functions;

create or replace function load_invoice_email_snapshot(
  p_tenant_id uuid,
  p_invoice_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invoice invoices%rowtype;
begin
  select * into v_invoice
  from invoices
  where tenant_id = p_tenant_id and id = p_invoice_id;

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
      where l.tenant_id = v_invoice.tenant_id and l.invoice_id = v_invoice.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function load_invoice_email_snapshot(uuid, uuid) from public;
grant execute on function load_invoice_email_snapshot(uuid, uuid) to auctionpro_worker;

drop function claim_email_outbox_batch(integer, text);

create function claim_email_outbox_batch(
  p_limit integer default 50,
  p_request_id text default null
)
returns table (
  id uuid,
  tenant_id uuid,
  recipient_email citext,
  template_key text,
  payload jsonb,
  retry_count integer,
  dedupe_key text,
  invoice_id uuid
)
language sql
security definer
set search_path = public, pg_temp
as $$
  with candidates as (
    select eo.tenant_id, eo.id
    from email_outbox eo
    where eo.status in ('pending', 'retrying')
      and eo.next_attempt_at <= now()
    order by eo.next_attempt_at asc, eo.created_at asc, eo.tenant_id asc, eo.id asc
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update skip locked
  )
  update email_outbox eo
  set status = 'processing', processing_started_at = now(), updated_at = now()
  from candidates c
  where eo.tenant_id = c.tenant_id and eo.id = c.id
  returning eo.id, eo.tenant_id, eo.recipient_email, eo.template_key,
            eo.payload, eo.retry_count, eo.dedupe_key, eo.invoice_id;
$$;

revoke all on function claim_email_outbox_batch(integer, text) from public;
grant execute on function claim_email_outbox_batch(integer, text) to auctionpro_worker;

reset role;
