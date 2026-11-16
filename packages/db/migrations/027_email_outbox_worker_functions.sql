grant select on email_outbox to auctionpro_app;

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

create or replace function claim_email_outbox_batch(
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
  dedupe_key text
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
  set
    status = 'processing',
    processing_started_at = now(),
    updated_at = now()
  from candidates c
  where eo.tenant_id = c.tenant_id
    and eo.id = c.id
  returning
    eo.id,
    eo.tenant_id,
    eo.recipient_email,
    eo.template_key,
    eo.payload,
    eo.retry_count,
    eo.dedupe_key;
$$;

create or replace function mark_email_outbox_sent(
  p_tenant_id uuid,
  p_id uuid,
  p_sent_at timestamptz default now()
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row_count integer;
begin
  update email_outbox
  set
    status = 'sent',
    sent_at = coalesce(p_sent_at, now()),
    failed_at = null,
    processing_started_at = null,
    last_error = null,
    updated_at = now()
  where tenant_id = p_tenant_id
    and id = p_id
    and status = 'processing';

  get diagnostics v_row_count = row_count;
  return v_row_count = 1;
end;
$$;

create or replace function mark_email_outbox_retrying(
  p_tenant_id uuid,
  p_id uuid,
  p_last_error text,
  p_max_attempts integer default 5,
  p_base_delay_seconds integer default 60
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attempts integer := greatest(coalesce(p_max_attempts, 5), 1);
  v_base_delay integer := greatest(coalesce(p_base_delay_seconds, 60), 1);
  v_safe_error text;
  v_next_retry_count integer;
  v_status text;
begin
  v_safe_error := nullif(
    left(regexp_replace(coalesce(p_last_error, 'email_send_failed'), '[[:cntrl:]]+', ' ', 'g'), 512),
    ''
  );

  update email_outbox
  set
    retry_count = retry_count + 1,
    status = case when retry_count + 1 >= v_attempts then 'failed' else 'retrying' end,
    next_attempt_at = case
      when retry_count + 1 >= v_attempts then next_attempt_at
      else now() + make_interval(secs => least(v_base_delay * power(2, retry_count)::integer, 3600))
    end,
    processing_started_at = null,
    failed_at = case when retry_count + 1 >= v_attempts then now() else null end,
    last_error = coalesce(v_safe_error, 'email_send_failed'),
    updated_at = now()
  where tenant_id = p_tenant_id
    and id = p_id
    and status = 'processing'
  returning retry_count, status into v_next_retry_count, v_status;

  if v_status is null then
    return 'not_found_or_not_processing';
  end if;

  return v_status;
end;
$$;

create or replace function mark_email_outbox_failed(
  p_tenant_id uuid,
  p_id uuid,
  p_last_error text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_safe_error text;
  v_row_count integer;
begin
  v_safe_error := nullif(
    left(regexp_replace(coalesce(p_last_error, 'email_send_failed'), '[[:cntrl:]]+', ' ', 'g'), 512),
    ''
  );

  update email_outbox
  set
    status = 'failed',
    failed_at = now(),
    processing_started_at = null,
    last_error = coalesce(v_safe_error, 'email_send_failed'),
    updated_at = now()
  where tenant_id = p_tenant_id
    and id = p_id
    and status = 'processing';

  get diagnostics v_row_count = row_count;
  return v_row_count = 1;
end;
$$;

revoke all on function queue_email_outbox(uuid, uuid, uuid, uuid, uuid, citext, text, jsonb, text) from public;
revoke all on function claim_email_outbox_batch(integer, text) from public;
revoke all on function mark_email_outbox_sent(uuid, uuid, timestamptz) from public;
revoke all on function mark_email_outbox_retrying(uuid, uuid, text, integer, integer) from public;
revoke all on function mark_email_outbox_failed(uuid, uuid, text) from public;

grant execute on function queue_email_outbox(uuid, uuid, uuid, uuid, uuid, citext, text, jsonb, text)
  to auctionpro_app, auctionpro_system_functions;

grant execute on function claim_email_outbox_batch(integer, text) to auctionpro_worker;
grant execute on function mark_email_outbox_sent(uuid, uuid, timestamptz) to auctionpro_worker;
grant execute on function mark_email_outbox_retrying(uuid, uuid, text, integer, integer) to auctionpro_worker;
grant execute on function mark_email_outbox_failed(uuid, uuid, text) to auctionpro_worker;

reset role;
