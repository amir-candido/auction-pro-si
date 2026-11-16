-- Slice 25 Prompt 25.13: approved audit, staff-read, and settlement telemetry hardening.

drop policy if exists settlement_jobs_app_tenant_select on settlement_jobs;
create policy settlement_jobs_app_tenant_select
  on settlement_jobs
  for select
  to auctionpro_app
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

drop policy if exists settlement_jobs_system_retry_target_select on settlement_jobs;
create policy settlement_jobs_system_retry_target_select
  on settlement_jobs
  for select
  to auctionpro_system_functions
  using (
    status = 'retrying'
    and next_attempt_at > now()
    and tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and id = nullif(current_setting('app.settlement_retry_job_id', true), '')::uuid
  );

grant select on settlement_jobs to auctionpro_app;

set role auctionpro_system_functions;

create or replace function enqueue_settlement_job_after_auction_close()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_job_id uuid;
  v_request_id text := coalesce(nullif(current_setting('app.current_request_id', true), ''), 'auction-close');
begin
  if old.status = 'closed' or new.status <> 'closed' then
    return new;
  end if;

  if v_current_tenant_id is null or v_current_tenant_id is distinct from new.tenant_id then
    raise exception 'settlement enqueue tenant context mismatch' using errcode = '42501';
  end if;

  insert into settlement_jobs (tenant_id, auction_id)
  values (new.tenant_id, new.id)
  on conflict (tenant_id, auction_id) do nothing
  returning id into v_job_id;

  if v_job_id is not null then
    insert into audit_events (
      tenant_id, auction_id, actor_type, action, after_state, metadata, request_id
    ) values (
      new.tenant_id, new.id, 'system_worker', 'settlement.job_queued',
      jsonb_build_object('status', 'pending'),
      jsonb_build_object('jobId', v_job_id, 'reason', 'auction_first_transition_to_closed'),
      v_request_id
    );
  end if;

  return new;
end;
$$;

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
  v_job record;
  v_previous_tenant_id text := current_setting('app.current_tenant_id', true);
  v_request_id text := coalesce(nullif(current_setting('app.current_request_id', true), ''), 'settlement-recovery');
begin
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'settlement recovery limit must be between 1 and 500' using errcode = '22023';
  end if;

  for v_job in
    with stale as (
      select tenant_id, id
      from settlement_jobs
      where status = 'processing'
        and lease_expires_at <= now()
      order by lease_expires_at, tenant_id, id
      for update skip locked
      limit p_limit
    ), updated as (
      update settlement_jobs j
      set status = case when j.attempt_count >= j.max_attempts then 'failed' else 'retrying' end,
          claim_token = null,
          lease_expires_at = null,
          next_attempt_at = case when j.attempt_count >= j.max_attempts then j.next_attempt_at else now() end,
          last_error_code = case when j.attempt_count >= j.max_attempts then 'MAX_ATTEMPTS_EXCEEDED' else 'STALE_LEASE' end,
          last_error_message = case when j.attempt_count >= j.max_attempts then 'Settlement lease expired after the maximum attempts.' else 'Settlement lease expired and was recovered.' end,
          updated_at = now()
      from stale
      where j.tenant_id = stale.tenant_id and j.id = stale.id
      returning j.tenant_id, j.auction_id, j.id, j.status, j.attempt_count, j.last_error_code
    )
    select * from updated
  loop
    perform set_config('app.current_tenant_id', v_job.tenant_id::text, true);
    insert into audit_events (
      tenant_id, auction_id, actor_type, action, before_state, after_state, metadata, request_id
    ) values (
      v_job.tenant_id, v_job.auction_id, 'system_worker',
      case when v_job.status = 'failed' then 'settlement.job_failed' else 'settlement.job_retry' end,
      jsonb_build_object('status', 'processing'),
      jsonb_build_object('status', v_job.status),
      jsonb_build_object('jobId', v_job.id, 'attemptCount', v_job.attempt_count,
                         'errorCode', v_job.last_error_code, 'reason', 'stale_lease'),
      v_request_id
    );
    v_recovered := v_recovered + 1;
  end loop;

  perform set_config('app.current_tenant_id', coalesce(v_previous_tenant_id, ''), true);
  return v_recovered;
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
  v_tenant_id uuid;
  v_auction_id uuid;
  v_attempt_count integer;
  v_max_attempts integer;
  v_status text;
  v_delay_seconds integer;
  v_previous_tenant_id text := current_setting('app.current_tenant_id', true);
  v_previous_retry_job_id text := current_setting('app.settlement_retry_job_id', true);
  v_request_id text := coalesce(nullif(current_setting('app.current_request_id', true), ''), 'settlement-worker');
begin
  select tenant_id, auction_id, attempt_count, max_attempts
  into v_tenant_id, v_auction_id, v_attempt_count, v_max_attempts
  from assert_claimed_settlement_job(p_job_id, p_claim_token);

  if v_attempt_count >= v_max_attempts then
    v_status := 'failed';
  else
    v_status := 'retrying';
  end if;

  v_delay_seconds := least(3600, 30 * power(2::numeric, least(v_attempt_count - 1, 7))::integer);

  perform set_config('app.current_tenant_id', v_tenant_id::text, true);
  perform set_config('app.settlement_retry_job_id', p_job_id::text, true);
  if v_status = 'failed' then
    update settlement_jobs
    set status = 'failed',
        claim_token = null,
        lease_expires_at = null,
        last_error_code = left(nullif(btrim(p_error_code), ''), 100),
        last_error_message = left(nullif(btrim(p_error_message), ''), 500),
        updated_at = now()
    where tenant_id = v_tenant_id and id = p_job_id
      and status = 'processing' and claim_token = p_claim_token;
  else
    update settlement_jobs
    set status = 'retrying',
        claim_token = null,
        lease_expires_at = null,
        next_attempt_at = now() + make_interval(secs => v_delay_seconds),
        last_error_code = left(nullif(btrim(p_error_code), ''), 100),
        last_error_message = left(nullif(btrim(p_error_message), ''), 500),
        updated_at = now()
    where tenant_id = v_tenant_id and id = p_job_id
      and status = 'processing' and claim_token = p_claim_token;
  end if;

  perform set_config('app.settlement_retry_job_id', coalesce(v_previous_retry_job_id, ''), true);

  insert into audit_events (
    tenant_id, auction_id, actor_type, action, before_state, after_state, metadata, request_id
  ) values (
    v_tenant_id, v_auction_id, 'system_worker',
    case when v_status = 'failed' then 'settlement.job_failed' else 'settlement.job_retry' end,
    jsonb_build_object('status', 'processing'), jsonb_build_object('status', v_status),
    jsonb_build_object('jobId', p_job_id, 'attemptCount', v_attempt_count,
                       'errorCode', left(nullif(btrim(p_error_code), ''), 100)),
    v_request_id
  );

  perform set_config('app.current_tenant_id', coalesce(v_previous_tenant_id, ''), true);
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
declare
  v_job record;
  v_previous_tenant_id text := current_setting('app.current_tenant_id', true);
  v_request_id text := coalesce(nullif(current_setting('app.current_request_id', true), ''), 'settlement-worker');
begin
  select * into v_job from assert_claimed_settlement_job(p_job_id, p_claim_token);

  perform set_config('app.current_tenant_id', v_job.tenant_id::text, true);
  update settlement_jobs
  set status = 'failed',
      claim_token = null,
      lease_expires_at = null,
      last_error_code = left(nullif(btrim(p_error_code), ''), 100),
      last_error_message = left(nullif(btrim(p_error_message), ''), 500),
      updated_at = now()
  where tenant_id = v_job.tenant_id and id = p_job_id
    and status = 'processing' and claim_token = p_claim_token;

  insert into audit_events (
    tenant_id, auction_id, actor_type, action, before_state, after_state, metadata, request_id
  ) values (
    v_job.tenant_id, v_job.auction_id, 'system_worker', 'settlement.job_failed',
    jsonb_build_object('status', 'processing'), jsonb_build_object('status', 'failed'),
    jsonb_build_object('jobId', p_job_id, 'attemptCount', v_job.attempt_count,
                       'errorCode', left(nullif(btrim(p_error_code), ''), 100)),
    v_request_id
  );
  perform set_config('app.current_tenant_id', coalesce(v_previous_tenant_id, ''), true);
end;
$$;

revoke all on function recover_stale_settlement_jobs(integer) from public;
revoke all on function retry_settlement_job(uuid, uuid, text, text) from public;
revoke all on function fail_settlement_job(uuid, uuid, text, text) from public;
grant execute on function recover_stale_settlement_jobs(integer) to auctionpro_worker;
grant execute on function retry_settlement_job(uuid, uuid, text, text) to auctionpro_worker;
grant execute on function fail_settlement_job(uuid, uuid, text, text) to auctionpro_worker;

reset role;
