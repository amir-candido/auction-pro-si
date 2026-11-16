-- Slice 25 Prompt 25.05: durable settlement work and first-close enqueue.
-- This migration deliberately does not generate invoices or queue invoice email.

create table settlement_jobs (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,

  status text not null default 'pending',
  attempt_count integer not null default 0,
  max_attempts integer not null default 8,
  claim_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  last_error_code text,
  last_error_message text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, id),
  unique (tenant_id, auction_id),

  foreign key (tenant_id, auction_id)
    references auctions (tenant_id, id),

  constraint settlement_jobs_status_chk
    check (status in ('pending', 'processing', 'retrying', 'completed', 'failed')),
  constraint settlement_jobs_attempt_count_chk
    check (attempt_count >= 0 and attempt_count <= max_attempts),
  constraint settlement_jobs_max_attempts_chk
    check (max_attempts between 1 and 20),
  constraint settlement_jobs_claim_chk
    check (
      (status = 'processing' and claim_token is not null and lease_expires_at is not null)
      or
      (status <> 'processing' and claim_token is null and lease_expires_at is null)
    ),
  constraint settlement_jobs_completed_chk
    check ((status = 'completed') = (completed_at is not null)),
  constraint settlement_jobs_started_chk
    check (started_at is null or started_at >= created_at)
);

create index settlement_jobs_claim_idx
  on settlement_jobs (status, next_attempt_at, created_at, tenant_id, id)
  where status in ('pending', 'retrying');

create index settlement_jobs_processing_idx
  on settlement_jobs (status, lease_expires_at, tenant_id, id)
  where status = 'processing';

create index settlement_jobs_terminal_retention_idx
  on settlement_jobs (status, completed_at, updated_at, tenant_id, id)
  where status in ('completed', 'failed');

alter table settlement_jobs enable row level security;
alter table settlement_jobs force row level security;

create policy settlement_jobs_migrator_tenant_isolation
  on settlement_jobs
  for all
  to auctionpro_migrator
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

-- The system-function owner is allowed to see only the bounded work surfaces
-- used by the narrow functions below. It is never granted direct access to the
-- table through the worker login role.
create policy settlement_jobs_system_enqueue_insert
  on settlement_jobs
  for insert
  to auctionpro_system_functions
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy settlement_jobs_system_claim_select
  on settlement_jobs
  for select
  to auctionpro_system_functions
  using (status in ('pending', 'retrying') and next_attempt_at <= now());

create policy settlement_jobs_system_claim_update
  on settlement_jobs
  for update
  to auctionpro_system_functions
  using (status in ('pending', 'retrying') and next_attempt_at <= now())
  with check (status = 'processing');

create policy settlement_jobs_system_processing_select
  on settlement_jobs
  for select
  to auctionpro_system_functions
  using (status = 'processing');

create policy settlement_jobs_system_processing_update
  on settlement_jobs
  for update
  to auctionpro_system_functions
  using (status = 'processing')
  with check (status in ('retrying', 'completed', 'failed'));

create policy settlement_jobs_system_retention_select
  on settlement_jobs
  for select
  to auctionpro_system_functions
  using (status in ('completed', 'failed'));

create policy settlement_jobs_system_retention_delete
  on settlement_jobs
  for delete
  to auctionpro_system_functions
  using (
    status in ('completed', 'failed')
    and updated_at < now() - interval '7 years'
  );

grant usage on schema public to auctionpro_system_functions;
grant select, insert, update, delete on settlement_jobs to auctionpro_system_functions;

set role auctionpro_system_functions;

create or replace function enqueue_settlement_job_after_auction_close()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
begin
  if old.status = 'closed' or new.status <> 'closed' then
    return new;
  end if;

  if v_current_tenant_id is null or v_current_tenant_id is distinct from new.tenant_id then
    raise exception 'settlement enqueue tenant context mismatch' using errcode = '42501';
  end if;

  -- This is the only write performed by the close-path settlement boundary.
  insert into settlement_jobs (tenant_id, auction_id)
  values (new.tenant_id, new.id)
  on conflict (tenant_id, auction_id) do nothing;

  return new;
end;
$$;

-- The function is owned by the no-login system-function role, while the
-- trigger itself must be installed by the migration/table owner.
reset role;

create trigger auctions_enqueue_settlement_job_after_close
after update of status on auctions
for each row
when (old.status is distinct from new.status and new.status = 'closed')
execute function enqueue_settlement_job_after_auction_close();

set role auctionpro_system_functions;
revoke all on function enqueue_settlement_job_after_auction_close() from public;

create or replace function recover_stale_settlement_jobs(
  p_limit integer default 100
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_recovered integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'settlement recovery limit must be between 1 and 500' using errcode = '22023';
  end if;

  with stale as (
    select tenant_id, id
    from settlement_jobs
    where status = 'processing'
      and lease_expires_at <= now()
    order by lease_expires_at, tenant_id, id
    for update skip locked
    limit p_limit
  )
  update settlement_jobs j
  set status = case when j.attempt_count >= j.max_attempts then 'failed' else 'retrying' end,
      claim_token = null,
      lease_expires_at = null,
      next_attempt_at = case when j.attempt_count >= j.max_attempts then j.next_attempt_at else now() end,
      last_error_code = case when j.attempt_count >= j.max_attempts then 'MAX_ATTEMPTS_EXCEEDED' else 'STALE_LEASE' end,
      last_error_message = case when j.attempt_count >= j.max_attempts then 'Settlement lease expired after the maximum attempts.' else 'Settlement lease expired and was recovered.' end,
      updated_at = now()
  from stale
  where j.tenant_id = stale.tenant_id and j.id = stale.id;

  get diagnostics v_recovered = row_count;
  return v_recovered;
end;
$$;

create or replace function claim_settlement_jobs(
  p_limit integer default 1,
  p_lease_seconds integer default 300
)
returns table (
  id uuid,
  tenant_id uuid,
  auction_id uuid,
  attempt_count integer,
  claim_token uuid,
  lease_expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'settlement claim limit must be between 1 and 100' using errcode = '22023';
  end if;
  if p_lease_seconds is null or p_lease_seconds < 30 or p_lease_seconds > 3600 then
    raise exception 'settlement lease must be between 30 and 3600 seconds' using errcode = '22023';
  end if;

  perform recover_stale_settlement_jobs(least(p_limit, 100));

  return query
  with candidates as (
    select j.tenant_id, j.id
    from settlement_jobs j
    where j.status in ('pending', 'retrying')
      and j.next_attempt_at <= now()
    order by j.next_attempt_at, j.created_at, j.tenant_id, j.id
    for update skip locked
    limit p_limit
  ), claimed as (
    update settlement_jobs j
    set status = 'processing',
        attempt_count = j.attempt_count + 1,
        claim_token = gen_random_uuid(),
        lease_expires_at = now() + make_interval(secs => p_lease_seconds),
        started_at = coalesce(j.started_at, now()),
        updated_at = now()
    from candidates c
    where j.tenant_id = c.tenant_id and j.id = c.id
    returning j.id, j.tenant_id, j.auction_id, j.attempt_count, j.claim_token, j.lease_expires_at
  )
  select c.id, c.tenant_id, c.auction_id, c.attempt_count, c.claim_token, c.lease_expires_at
  from claimed c
  order by c.claim_token;
end;
$$;

create or replace function assert_claimed_settlement_job(
  p_job_id uuid,
  p_claim_token uuid
)
returns table (id uuid, tenant_id uuid, auction_id uuid, attempt_count integer, max_attempts integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
  select j.id, j.tenant_id, j.auction_id, j.attempt_count, j.max_attempts
  from settlement_jobs j
  where j.id = p_job_id
    and j.status = 'processing'
    and j.claim_token = p_claim_token
    and j.lease_expires_at > now()
  for update;

  if not found then
    raise exception 'invalid or expired settlement claim' using errcode = '40001';
  end if;
end;
$$;

create or replace function complete_settlement_job(
  p_job_id uuid,
  p_claim_token uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform * from assert_claimed_settlement_job(p_job_id, p_claim_token);

  update settlement_jobs
  set status = 'completed',
      claim_token = null,
      lease_expires_at = null,
      completed_at = now(),
      updated_at = now()
  where id = p_job_id
    and status = 'processing'
    and claim_token = p_claim_token;
end;
$$;

create or replace function retry_settlement_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_error_code text,
  p_error_message text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attempt_count integer;
  v_max_attempts integer;
  v_status text;
  v_delay_seconds integer;
begin
  select attempt_count, max_attempts
  into v_attempt_count, v_max_attempts
  from assert_claimed_settlement_job(p_job_id, p_claim_token);

  if v_attempt_count >= v_max_attempts then
    v_status := 'failed';
  else
    v_status := 'retrying';
  end if;

  v_delay_seconds := least(3600, 30 * power(2::numeric, least(v_attempt_count - 1, 7))::integer);

  update settlement_jobs
  set status = v_status,
      claim_token = null,
      lease_expires_at = null,
      next_attempt_at = case when v_status = 'retrying' then now() + make_interval(secs => v_delay_seconds) else next_attempt_at end,
      last_error_code = left(nullif(btrim(p_error_code), ''), 100),
      last_error_message = left(nullif(btrim(p_error_message), ''), 500),
      updated_at = now()
  where id = p_job_id
    and status = 'processing'
    and claim_token = p_claim_token;

  return v_status;
end;
$$;

create or replace function fail_settlement_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_error_code text,
  p_error_message text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform * from assert_claimed_settlement_job(p_job_id, p_claim_token);

  update settlement_jobs
  set status = 'failed',
      claim_token = null,
      lease_expires_at = null,
      last_error_code = left(nullif(btrim(p_error_code), ''), 100),
      last_error_message = left(nullif(btrim(p_error_message), ''), 500),
      updated_at = now()
  where id = p_job_id
    and status = 'processing'
    and claim_token = p_claim_token;
end;
$$;

create or replace function settlement_job_operational_counts()
returns table (
  pending_count bigint,
  processing_count bigint,
  stale_processing_count bigint,
  retrying_count bigint,
  completed_count bigint,
  failed_count bigint
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    count(*) filter (where status = 'pending'),
    count(*) filter (where status = 'processing'),
    count(*) filter (where status = 'processing' and lease_expires_at <= now()),
    count(*) filter (where status = 'retrying'),
    count(*) filter (where status = 'completed'),
    count(*) filter (where status = 'failed')
  from settlement_jobs
$$;

create or replace function purge_settlement_jobs(
  p_retention interval default interval '7 years',
  p_limit integer default 1000
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted integer := 0;
begin
  if p_retention is null or p_retention < interval '7 years' then
    raise exception 'settlement retention cannot be shorter than 7 years' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 5000 then
    raise exception 'settlement purge limit must be between 1 and 5000' using errcode = '22023';
  end if;

  with candidates as (
    select tenant_id, id
    from settlement_jobs
    where status in ('completed', 'failed')
      and updated_at < now() - p_retention
    order by updated_at, tenant_id, id
    for update skip locked
    limit p_limit
  )
  delete from settlement_jobs j
  using candidates c
  where j.tenant_id = c.tenant_id and j.id = c.id;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function recover_stale_settlement_jobs(integer) from public;
revoke all on function claim_settlement_jobs(integer, integer) from public;
revoke all on function assert_claimed_settlement_job(uuid, uuid) from public;
revoke all on function complete_settlement_job(uuid, uuid) from public;
revoke all on function retry_settlement_job(uuid, uuid, text, text) from public;
revoke all on function fail_settlement_job(uuid, uuid, text, text) from public;
revoke all on function settlement_job_operational_counts() from public;
revoke all on function purge_settlement_jobs(interval, integer) from public;

grant execute on function recover_stale_settlement_jobs(integer) to auctionpro_worker;
grant execute on function claim_settlement_jobs(integer, integer) to auctionpro_worker;
grant execute on function assert_claimed_settlement_job(uuid, uuid) to auctionpro_worker;
grant execute on function complete_settlement_job(uuid, uuid) to auctionpro_worker;
grant execute on function retry_settlement_job(uuid, uuid, text, text) to auctionpro_worker;
grant execute on function fail_settlement_job(uuid, uuid, text, text) to auctionpro_worker;
grant execute on function settlement_job_operational_counts() to auctionpro_worker;
grant execute on function purge_settlement_jobs(interval, integer) to auctionpro_worker;

reset role;
