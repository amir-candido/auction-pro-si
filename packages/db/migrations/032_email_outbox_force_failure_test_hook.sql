set role auctionpro_system_functions;

create or replace function queue_email_outbox(
  p_tenant_id uuid,
  p_auction_id uuid default null,
  p_lot_id uuid default null,
  p_bidder_profile_id uuid default null,
  p_auction_registration_id uuid default null,
  p_recipient_email citext default null,
  p_template_key text default null,
  p_payload jsonb default '{}'::jsonb,
  p_dedupe_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current_tenant_id uuid;
  v_outbox_id uuid;
begin
  if lower(coalesce(nullif(current_setting('app.email_outbox_force_failure', true), ''), 'false'))
    in ('true', 'on', '1', 'yes') then
    raise exception 'forced email outbox failure'
      using errcode = 'P0001';
  end if;

  v_current_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;

  if v_current_tenant_id is null then
    raise exception 'missing app.current_tenant_id'
      using errcode = '42501';
  end if;

  if p_tenant_id is distinct from v_current_tenant_id then
    raise exception 'email outbox tenant mismatch'
      using errcode = '42501';
  end if;

  if p_recipient_email is null or btrim(p_recipient_email::text) = '' then
    raise exception 'recipient_email is required'
      using errcode = '23514';
  end if;

  if p_template_key is null or btrim(p_template_key) = '' then
    raise exception 'template_key is required'
      using errcode = '23514';
  end if;

  insert into email_outbox (
    tenant_id,
    auction_id,
    lot_id,
    bidder_profile_id,
    auction_registration_id,
    recipient_email,
    template_key,
    payload,
    dedupe_key
  )
  values (
    p_tenant_id,
    p_auction_id,
    p_lot_id,
    p_bidder_profile_id,
    p_auction_registration_id,
    p_recipient_email,
    p_template_key,
    coalesce(p_payload, '{}'::jsonb),
    nullif(p_dedupe_key, '')
  )
  on conflict (tenant_id, dedupe_key) do nothing
  returning id into v_outbox_id;

  if v_outbox_id is null and nullif(p_dedupe_key, '') is not null then
    select id
    into v_outbox_id
    from email_outbox
    where tenant_id = p_tenant_id
      and dedupe_key = nullif(p_dedupe_key, '');
  end if;

  return v_outbox_id;
end;
$$;

revoke all on function queue_email_outbox(uuid, uuid, uuid, uuid, uuid, citext, text, jsonb, text) from public;
grant execute on function queue_email_outbox(uuid, uuid, uuid, uuid, uuid, citext, text, jsonb, text)
  to auctionpro_app, auctionpro_system_functions;

reset role;
