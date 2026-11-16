create table broadcast_outbox (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  auction_id uuid not null,
  lot_id uuid,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,

  status text not null default 'pending',
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  processing_started_at timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  last_error_code text,
  dedupe_key text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, dedupe_key),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),
  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  constraint broadcast_outbox_lot_requires_auction_chk
    check (lot_id is null or auction_id is not null),
  constraint broadcast_outbox_event_type_chk
    check (event_type in (
      'lot_state_changed',
      'auction_close_extended',
      'auction_closing',
      'auction_closed',
      'lot_sold',
      'lot_passed'
    )),
  constraint broadcast_outbox_payload_object_chk
    check (jsonb_typeof(payload) = 'object'),
  constraint broadcast_outbox_status_chk
    check (status in ('pending', 'processing', 'delivered', 'failed')),
  constraint broadcast_outbox_attempt_count_chk
    check (attempt_count >= 0)
);

create index broadcast_outbox_worker_idx
  on broadcast_outbox (status, next_attempt_at, created_at, tenant_id, id);

create index broadcast_outbox_terminal_purge_idx
  on broadcast_outbox (status, delivered_at, failed_at, tenant_id, id)
  where status in ('delivered', 'failed');

create index broadcast_outbox_tenant_time_idx
  on broadcast_outbox (tenant_id, created_at desc);

alter table broadcast_outbox enable row level security;
alter table broadcast_outbox force row level security;

create policy broadcast_outbox_migrator_tenant_isolation
  on broadcast_outbox
  for all
  to auctionpro_migrator
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy broadcast_outbox_system_function_insert
  on broadcast_outbox
  for insert
  to auctionpro_system_functions
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy broadcast_outbox_system_function_tenant_select
  on broadcast_outbox
  for select
  to auctionpro_system_functions
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy broadcast_outbox_system_function_claim_select
  on broadcast_outbox
  for select
  to auctionpro_system_functions
  using (status = 'pending' and next_attempt_at <= now());

create policy broadcast_outbox_system_function_claim_update
  on broadcast_outbox
  for update
  to auctionpro_system_functions
  using (status = 'pending' and next_attempt_at <= now())
  with check (status = 'processing');

create policy broadcast_outbox_system_function_transition_update
  on broadcast_outbox
  for update
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and status = 'processing'
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and status in ('pending', 'delivered', 'failed')
  );

create policy broadcast_outbox_system_function_recovery_select
  on broadcast_outbox
  for select
  to auctionpro_system_functions
  using (status = 'processing' and processing_started_at < now() - interval '60 seconds');

create policy broadcast_outbox_system_function_recovery_update
  on broadcast_outbox
  for update
  to auctionpro_system_functions
  using (status = 'processing' and processing_started_at < now() - interval '60 seconds')
  with check (status = 'pending');

create policy broadcast_outbox_system_function_operational_counts_select
  on broadcast_outbox
  for select
  to auctionpro_system_functions
  using (
    status in ('pending', 'failed')
    or (status = 'processing' and processing_started_at < now() - interval '60 seconds')
  );

create policy broadcast_outbox_system_function_purge_delete
  on broadcast_outbox
  for delete
  to auctionpro_system_functions
  using (
    (status = 'delivered' and delivered_at < now() - interval '7 days')
    or (status = 'failed' and failed_at < now() - interval '7 days')
  );

grant usage on schema public to auctionpro_system_functions;
grant select, insert, update, delete on broadcast_outbox to auctionpro_system_functions;

set role auctionpro_system_functions;

create function queue_broadcast_outbox(
  p_tenant_id uuid,
  p_auction_id uuid,
  p_lot_id uuid,
  p_event_type text,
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

  if v_current_tenant_id is null or p_tenant_id is distinct from v_current_tenant_id then
    raise exception 'broadcast outbox tenant mismatch' using errcode = '42501';
  end if;

  if p_auction_id is null or p_event_type is null or btrim(p_event_type) = '' then
    raise exception 'broadcast auction_id and event_type are required' using errcode = '23514';
  end if;

  insert into broadcast_outbox (
    tenant_id, auction_id, lot_id, event_type, payload, dedupe_key
  ) values (
    p_tenant_id, p_auction_id, p_lot_id, p_event_type, coalesce(p_payload, '{}'::jsonb), nullif(p_dedupe_key, '')
  )
  on conflict (tenant_id, dedupe_key) do nothing
  returning id into v_outbox_id;

  if v_outbox_id is null and nullif(p_dedupe_key, '') is not null then
    select id into v_outbox_id
    from broadcast_outbox
    where tenant_id = p_tenant_id and dedupe_key = nullif(p_dedupe_key, '');
  end if;

  return v_outbox_id;
end;
$$;

create function claim_broadcast_outbox_event(p_request_id text default null)
returns table (
  id uuid,
  tenant_id uuid,
  auction_id uuid,
  lot_id uuid,
  event_type text,
  payload jsonb,
  attempt_count integer,
  created_at timestamptz
)
language sql
security definer
set search_path = public, pg_temp
as $$
  with candidate as (
    select eo.tenant_id, eo.id
    from broadcast_outbox eo
    where eo.status = 'pending' and eo.next_attempt_at <= now()
    order by eo.next_attempt_at asc, eo.created_at asc, eo.tenant_id asc, eo.id asc
    limit 1
    for update skip locked
  )
  update broadcast_outbox eo
  set status = 'processing', processing_started_at = now(), updated_at = now()
  from candidate c
  where eo.tenant_id = c.tenant_id and eo.id = c.id
  returning eo.id, eo.tenant_id, eo.auction_id, eo.lot_id, eo.event_type, eo.payload, eo.attempt_count, eo.created_at;
$$;

create function mark_broadcast_outbox_delivered(
  p_tenant_id uuid,
  p_id uuid,
  p_request_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row_count integer;
begin
  perform set_config('app.current_tenant_id', p_tenant_id::text, true);
  perform set_config('app.current_actor_type', 'system_worker', true);
  perform set_config('app.current_request_id', coalesce(nullif(p_request_id, ''), 'broadcast-worker'), true);
  update broadcast_outbox
  set status = 'delivered', delivered_at = now(), processing_started_at = null,
      failed_at = null, last_error_code = null, updated_at = now()
  where tenant_id = p_tenant_id and id = p_id and status = 'processing';
  get diagnostics v_row_count = row_count;
  return v_row_count = 1;
end;
$$;

create function mark_broadcast_outbox_retrying(
  p_tenant_id uuid,
  p_id uuid,
  p_error_code text,
  p_request_id text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_status text;
begin
  perform set_config('app.current_tenant_id', p_tenant_id::text, true);
  perform set_config('app.current_actor_type', 'system_worker', true);
  perform set_config('app.current_request_id', coalesce(nullif(p_request_id, ''), 'broadcast-worker'), true);
  update broadcast_outbox
  set attempt_count = attempt_count + 1,
      status = case when attempt_count + 1 >= 3 then 'failed' else 'pending' end,
      next_attempt_at = case attempt_count + 1
        when 1 then now() + interval '5 seconds'
        when 2 then now() + interval '10 seconds'
        else now() + interval '20 seconds'
      end,
      processing_started_at = null,
      failed_at = case when attempt_count + 1 >= 3 then now() else null end,
      last_error_code = coalesce(nullif(left(regexp_replace(p_error_code, '[[:cntrl:]]+', ' ', 'g'), 128), ''), 'broadcast_delivery_failed'),
      updated_at = now()
  where tenant_id = p_tenant_id and id = p_id and status = 'processing'
  returning status into v_status;
  return coalesce(v_status, 'not_found_or_not_processing');
end;
$$;

create function mark_broadcast_outbox_failed(
  p_tenant_id uuid,
  p_id uuid,
  p_error_code text,
  p_request_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row_count integer;
begin
  perform set_config('app.current_tenant_id', p_tenant_id::text, true);
  perform set_config('app.current_actor_type', 'system_worker', true);
  perform set_config('app.current_request_id', coalesce(nullif(p_request_id, ''), 'broadcast-worker'), true);
  update broadcast_outbox
  set status = 'failed', failed_at = now(), processing_started_at = null,
      last_error_code = coalesce(nullif(left(regexp_replace(p_error_code, '[[:cntrl:]]+', ' ', 'g'), 128), ''), 'broadcast_delivery_failed'),
      updated_at = now()
  where tenant_id = p_tenant_id and id = p_id and status = 'processing';
  get diagnostics v_row_count = row_count;
  return v_row_count = 1;
end;
$$;

create function recover_stale_broadcast_outbox_processing(p_limit integer default 25)
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  with candidates as (
    select eo.tenant_id, eo.id
    from broadcast_outbox eo
    where eo.status = 'processing' and eo.processing_started_at < now() - interval '60 seconds'
    order by eo.processing_started_at asc, eo.tenant_id asc, eo.id asc
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update skip locked
  ), recovered as (
    update broadcast_outbox eo
    set status = 'pending', processing_started_at = null, next_attempt_at = now(), updated_at = now()
    from candidates c
    where eo.tenant_id = c.tenant_id and eo.id = c.id and eo.status = 'processing'
    returning eo.id
  ) select count(*)::integer from recovered;
$$;

create function broadcast_outbox_operational_counts()
returns table (
  backlog_count integer,
  oldest_ready_age_seconds integer,
  processing_stuck_count integer,
  failed_count integer
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    count(*) filter (where status = 'pending')::integer,
    coalesce(extract(epoch from now() - min(next_attempt_at) filter (where status = 'pending' and next_attempt_at <= now()))::integer, 0),
    count(*) filter (where status = 'processing' and processing_started_at < now() - interval '60 seconds')::integer,
    count(*) filter (where status = 'failed')::integer
  from broadcast_outbox;
$$;

create function purge_terminal_broadcast_outbox(p_limit integer default 100)
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  with candidates as (
    select eo.tenant_id, eo.id
    from broadcast_outbox eo
    where (eo.status = 'delivered' and eo.delivered_at < now() - interval '7 days')
       or (eo.status = 'failed' and eo.failed_at < now() - interval '7 days')
    order by coalesce(eo.delivered_at, eo.failed_at) asc, eo.tenant_id asc, eo.id asc
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
    for update skip locked
  ), purged as (
    delete from broadcast_outbox eo
    using candidates c
    where eo.tenant_id = c.tenant_id and eo.id = c.id
    returning eo.id
  ) select count(*)::integer from purged;
$$;

create function audit_broadcast_outbox_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_action text; v_actor_type text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then v_action := 'broadcast.queued';
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'delivered' then v_action := 'broadcast.delivered';
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'failed' then v_action := 'broadcast.failed';
  else return new;
  end if;
  v_actor_type := coalesce(nullif(current_setting('app.current_actor_type', true), ''), 'system');
  if v_actor_type not in ('bidder', 'staff_user', 'system', 'system_worker', 'support_operator') then v_actor_type := 'system'; end if;
  insert into audit_events (tenant_id, auction_id, lot_id, actor_type, actor_user_id, action, metadata, request_id)
  values (
    new.tenant_id, new.auction_id, new.lot_id, v_actor_type,
    nullif(current_setting('app.current_actor_user_id', true), '')::uuid, v_action,
    jsonb_build_object('broadcastOutboxId', new.id, 'eventType', new.event_type, 'dedupeKey', new.dedupe_key, 'status', new.status, 'attemptCount', new.attempt_count),
    nullif(current_setting('app.current_request_id', true), '')
  );
  return new;
end;
$$;

revoke all on function queue_broadcast_outbox(uuid, uuid, uuid, text, jsonb, text) from public;
revoke all on function claim_broadcast_outbox_event(text) from public;
revoke all on function mark_broadcast_outbox_delivered(uuid, uuid, text) from public;
revoke all on function mark_broadcast_outbox_retrying(uuid, uuid, text, text) from public;
revoke all on function mark_broadcast_outbox_failed(uuid, uuid, text, text) from public;
revoke all on function recover_stale_broadcast_outbox_processing(integer) from public;
revoke all on function broadcast_outbox_operational_counts() from public;
revoke all on function purge_terminal_broadcast_outbox(integer) from public;
revoke all on function audit_broadcast_outbox_event() from public;

grant execute on function queue_broadcast_outbox(uuid, uuid, uuid, text, jsonb, text)
  to auctionpro_system_functions, auctionpro_migrator;
grant execute on function claim_broadcast_outbox_event(text) to auctionpro_worker;
grant execute on function mark_broadcast_outbox_delivered(uuid, uuid, text) to auctionpro_worker;
grant execute on function mark_broadcast_outbox_retrying(uuid, uuid, text, text) to auctionpro_worker;
grant execute on function mark_broadcast_outbox_failed(uuid, uuid, text, text) to auctionpro_worker;
grant execute on function recover_stale_broadcast_outbox_processing(integer) to auctionpro_worker;
grant execute on function broadcast_outbox_operational_counts() to auctionpro_worker;
grant execute on function purge_terminal_broadcast_outbox(integer) to auctionpro_worker;
grant execute on function audit_broadcast_outbox_event() to auctionpro_migrator;

reset role;

create trigger broadcast_outbox_audit_event
after insert or update of status on broadcast_outbox
for each row execute function audit_broadcast_outbox_event();
