-- Slice 25 Prompt 25.09: staff invoice approval, bounded bulk approval, and
-- explicit voiding. Tenant and actor identity come only from transaction
-- context; invoice content is never accepted from the caller.

set role auctionpro_system_functions;

create or replace function link_invoice_outbox_from_payload()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.template_key = 'invoice_winner'
     and new.invoice_id is null
     and nullif(new.payload ->> 'invoiceId', '') is not null then
    new.invoice_id := (new.payload ->> 'invoiceId')::uuid;
  end if;
  return new;
end;
$$;

-- email_outbox is owned by auctionpro_migrator. Create its trigger with the
-- migration role, then return to the narrow system-function owner for function
-- privileges and the remaining SECURITY DEFINER routines.
-- Reapplication preserves the function ACL, so briefly grant the migration role
-- trigger-creation permission inside this migration transaction and revoke it
-- immediately after creating the trigger.
grant execute on function link_invoice_outbox_from_payload() to auctionpro_migrator;
reset role;
drop trigger if exists email_outbox_link_invoice_before_insert on email_outbox;
create trigger email_outbox_link_invoice_before_insert
before insert on email_outbox
for each row execute function link_invoice_outbox_from_payload();

set role auctionpro_system_functions;
revoke all on function link_invoice_outbox_from_payload() from public, auctionpro_migrator;

create or replace function queue_invoice_winner_email(
  p_tenant_id uuid,
  p_invoice_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invoice invoices%rowtype;
  v_recipient citext;
  v_outbox_id uuid;
  v_payload jsonb;
begin
  select * into v_invoice
  from invoices
  where tenant_id = p_tenant_id and id = p_invoice_id;

  if not found then
    raise exception 'invoice not found' using errcode = 'P0002';
  end if;

  select b.email into v_recipient
  from auction_registrations r
  join bidder_profiles b
    on b.tenant_id = r.tenant_id and b.id = r.bidder_profile_id
  where r.tenant_id = v_invoice.tenant_id
    and r.auction_id = v_invoice.auction_id
    and r.id = v_invoice.auction_registration_id;

  if v_recipient is null then
    raise exception 'winner email is unavailable' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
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
  ) into v_payload;

  v_outbox_id := queue_email_outbox(
    v_invoice.tenant_id,
    v_invoice.auction_id,
    null,
    null,
    v_invoice.auction_registration_id,
    v_recipient,
    'invoice_winner',
    v_payload,
    'invoice_winner:v2:' || v_invoice.tenant_id::text || ':' || v_invoice.id::text
  );

  -- The before-insert link trigger derives invoice_id from this trusted snapshot
  -- payload. Avoid a second UPDATE, which would require broader outbox RLS.
  return v_outbox_id;
end;
$$;

create or replace function approve_invoice(
  p_invoice_id uuid,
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
  v_request_id text := coalesce(nullif(btrim(p_request_id), ''), nullif(current_setting('app.current_request_id', true), ''), 'invoice-approval');
  v_invoice invoices%rowtype;
  v_outbox_id uuid;
  v_status text;
begin
  if v_tenant_id is null or v_actor_type <> 'staff_user' or v_actor_user_id is null then
    raise exception 'staff actor context is required' using errcode = '42501';
  end if;

  select * into v_invoice
  from invoices
  where tenant_id = v_tenant_id and id = p_invoice_id
  for update;

  if not found then
    raise exception 'invoice not found' using errcode = 'P0002';
  end if;
  if v_invoice.status = 'voided' then
    raise exception 'voided invoice cannot be approved' using errcode = 'P0001';
  end if;
  if v_invoice.status = 'approved' then
    select id into v_outbox_id
    from email_outbox
    where tenant_id = v_tenant_id
      and invoice_id = v_invoice.id
      and template_key = 'invoice_winner'
      and dedupe_key = 'invoice_winner:v2:' || v_tenant_id::text || ':' || v_invoice.id::text
    limit 1;
    return jsonb_build_object('status', 'already_approved', 'invoiceId', v_invoice.id, 'auctionId', v_invoice.auction_id, 'outboxId', v_outbox_id);
  end if;

  if v_invoice.status <> 'draft' then
    raise exception 'invoice is not approvable' using errcode = 'P0001';
  end if;

  update invoices
  set status = 'approved', approved_at = now(), approved_by_user_id = v_actor_user_id,
      approval_actor_type = 'staff_user', updated_at = now()
  where tenant_id = v_tenant_id and id = v_invoice.id;

  v_outbox_id := queue_invoice_winner_email(v_tenant_id, v_invoice.id);

  insert into audit_events (
    tenant_id, auction_id, auction_registration_id, actor_type, actor_user_id,
    action, before_state, after_state, metadata, request_id
  ) values (
    v_tenant_id, v_invoice.auction_id, v_invoice.auction_registration_id,
    'staff_user', v_actor_user_id, 'invoice.approved',
    jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'approved'),
    jsonb_build_object('invoiceId', v_invoice.id, 'invoiceNumber', v_invoice.invoice_number,
                       'outboxId', v_outbox_id), v_request_id
  );

  return jsonb_build_object('status', 'approved', 'invoiceId', v_invoice.id, 'auctionId', v_invoice.auction_id, 'outboxId', v_outbox_id);
end;
$$;

create or replace function approve_invoices_for_auction(
  p_auction_id uuid,
  p_limit integer default 100,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invoice invoices%rowtype;
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 100);
  v_approved_count integer := 0;
  v_outbox_count integer := 0;
  v_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_actor_user_id uuid := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
  v_actor_type text := nullif(current_setting('app.current_actor_type', true), '');
  v_request_id text := coalesce(nullif(btrim(p_request_id), ''), nullif(current_setting('app.current_request_id', true), ''), 'invoice-bulk-approval');
  v_outbox_id uuid;
begin
  if v_tenant_id is null or v_actor_type <> 'staff_user' or v_actor_user_id is null then
    raise exception 'staff actor context is required' using errcode = '42501';
  end if;
  if p_auction_id is null then
    raise exception 'auction is required' using errcode = '22023';
  end if;

  for v_invoice in
    select * from invoices
    where tenant_id = v_tenant_id and auction_id = p_auction_id and status = 'draft'
    order by created_at, id
    limit v_limit
    for update
  loop
    update invoices
    set status = 'approved', approved_at = now(), approved_by_user_id = v_actor_user_id,
        approval_actor_type = 'staff_user', updated_at = now()
    where tenant_id = v_tenant_id and id = v_invoice.id;

    v_outbox_id := queue_invoice_winner_email(v_tenant_id, v_invoice.id);
    v_approved_count := v_approved_count + 1;
    if v_outbox_id is not null then v_outbox_count := v_outbox_count + 1; end if;

    insert into audit_events (
      tenant_id, auction_id, auction_registration_id, actor_type, actor_user_id,
      action, before_state, after_state, metadata, request_id
    ) values (
      v_tenant_id, v_invoice.auction_id, v_invoice.auction_registration_id,
      'staff_user', v_actor_user_id, 'invoice.approved',
      jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'approved'),
      jsonb_build_object('invoiceId', v_invoice.id, 'invoiceNumber', v_invoice.invoice_number,
                         'outboxId', v_outbox_id), v_request_id
    );
  end loop;

  return jsonb_build_object('status', 'completed', 'auctionId', p_auction_id,
                            'approvedCount', v_approved_count, 'outboxCount', v_outbox_count,
                            'limit', v_limit);
end;
$$;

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

  update email_outbox
  set status = 'cancelled', updated_at = now(), last_error = 'invoice_voided'
  where tenant_id = v_tenant_id and invoice_id = v_invoice.id
    and template_key = 'invoice_winner' and status in ('pending', 'retrying');
  get diagnostics v_cancelled_count = row_count;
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

revoke all on function queue_invoice_winner_email(uuid, uuid) from public;
revoke all on function approve_invoice(uuid, text) from public;
revoke all on function approve_invoices_for_auction(uuid, integer, text) from public;
revoke all on function void_invoice(uuid, text, text) from public;
grant execute on function approve_invoice(uuid, text) to auctionpro_app;
grant execute on function approve_invoices_for_auction(uuid, integer, text) to auctionpro_app;
grant execute on function void_invoice(uuid, text, text) to auctionpro_app;

reset role;
