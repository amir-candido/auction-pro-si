create policy email_outbox_system_function_claim_select
  on email_outbox
  for select
  to auctionpro_system_functions
  using (
    status in ('pending', 'retrying')
    and next_attempt_at <= now()
  );

create policy email_outbox_system_function_claim_update
  on email_outbox
  for update
  to auctionpro_system_functions
  using (
    status in ('pending', 'retrying')
    and next_attempt_at <= now()
  )
  with check (
    status = 'processing'
  );

create policy email_outbox_system_function_transition_update
  on email_outbox
  for update
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and status = 'processing'
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and status in ('sent', 'retrying', 'failed')
  );

set role auctionpro_system_functions;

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
  perform set_config('app.current_tenant_id', p_tenant_id::text, true);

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
  perform set_config('app.current_tenant_id', p_tenant_id::text, true);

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
  perform set_config('app.current_tenant_id', p_tenant_id::text, true);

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

reset role;
