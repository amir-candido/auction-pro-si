-- Permit the invoice void transaction to cancel only that invoice's pending
-- winner-email intent. The invoice id is set only after void_invoice validates
-- staff actor and tenant context, then cleared before the function returns.

drop policy if exists email_outbox_invoice_void_cancel_update on email_outbox;
create policy email_outbox_invoice_void_cancel_update
  on email_outbox
  for update
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and invoice_id = nullif(current_setting('app.invoice_void_id', true), '')::uuid
    and template_key = 'invoice_winner'
    and status in ('pending', 'retrying')
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and invoice_id = nullif(current_setting('app.invoice_void_id', true), '')::uuid
    and template_key = 'invoice_winner'
    and status = 'cancelled'
  );

set role auctionpro_system_functions;

create or replace function void_invoice(
  p_invoice_id uuid,
  p_reason text,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_actor_user_id uuid := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
  v_actor_type text := nullif(current_setting('app.current_actor_type', true), '');
  v_request_id text := coalesce(nullif(btrim(p_request_id), ''), nullif(current_setting('app.current_request_id', true), ''), 'invoice-void');
  v_previous_invoice_void_id text := current_setting('app.invoice_void_id', true);
  v_invoice invoices%rowtype;
  v_cancelled_count integer := 0;
  v_pending_dispatch boolean := false;
begin
  if v_tenant_id is null or v_actor_type <> 'staff_user' or v_actor_user_id is null then
    raise exception 'staff actor context is required' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'void reason is required' using errcode = '22023';
  end if;

  select * into v_invoice from invoices
  where tenant_id = v_tenant_id and id = p_invoice_id for update;
  if not found then raise exception 'invoice not found' using errcode = 'P0002'; end if;
  if v_invoice.status = 'draft' then raise exception 'draft invoice cannot be voided' using errcode = 'P0001'; end if;
  if v_invoice.status = 'voided' then
    return jsonb_build_object('status', 'already_voided', 'invoiceId', v_invoice.id, 'auctionId', v_invoice.auction_id, 'dispatchPrevented', false);
  end if;

  perform set_config('app.invoice_void_id', v_invoice.id::text, true);
  update email_outbox
  set status = 'cancelled', updated_at = now(), last_error = 'invoice_voided'
  where tenant_id = v_tenant_id and invoice_id = v_invoice.id
    and template_key = 'invoice_winner' and status in ('pending', 'retrying');
  get diagnostics v_cancelled_count = row_count;
  perform set_config('app.invoice_void_id', coalesce(v_previous_invoice_void_id, ''), true);
  v_pending_dispatch := v_cancelled_count > 0;

  update invoices
  set status = 'voided', voided_at = now(), voided_by_user_id = v_actor_user_id,
      void_reason = btrim(p_reason), updated_at = now()
  where tenant_id = v_tenant_id and id = v_invoice.id;

  insert into audit_events (
    tenant_id, auction_id, auction_registration_id, actor_type, actor_user_id,
    action, before_state, after_state, reason, metadata, request_id
  ) values (
    v_tenant_id, v_invoice.auction_id, v_invoice.auction_registration_id,
    'staff_user', v_actor_user_id, 'invoice.voided',
    jsonb_build_object('status', 'approved'), jsonb_build_object('status', 'voided'),
    btrim(p_reason), jsonb_build_object('invoiceId', v_invoice.id,
      'dispatchPrevented', v_pending_dispatch, 'cancelledOutboxCount', v_cancelled_count), v_request_id
  );

  return jsonb_build_object('status', 'voided', 'invoiceId', v_invoice.id, 'auctionId', v_invoice.auction_id,
                            'dispatchPrevented', v_pending_dispatch,
                            'cancelledOutboxCount', v_cancelled_count);
end;
$$;

revoke all on function void_invoice(uuid, text, text) from public;
grant execute on function void_invoice(uuid, text, text) to auctionpro_app;

reset role;
