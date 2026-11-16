create policy email_outbox_system_function_operational_counts_select
  on email_outbox
  for select
  to auctionpro_system_functions
  using (
    (status = 'retrying' and next_attempt_at <= now())
    or (
      status = 'processing'
      and processing_started_at < now() - interval '5 minutes'
    )
    or status = 'failed'
  );

set role auctionpro_system_functions;

create or replace function email_outbox_operational_counts()
returns table (
  retry_backlog_count integer,
  processing_stuck_count integer,
  failed_count integer
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    count(*) filter (
      where status = 'retrying'
        and next_attempt_at <= now()
    )::integer as retry_backlog_count,
    count(*) filter (
      where status = 'processing'
        and processing_started_at < now() - interval '5 minutes'
    )::integer as processing_stuck_count,
    count(*) filter (where status = 'failed')::integer as failed_count
  from email_outbox;
$$;

revoke all on function email_outbox_operational_counts() from public;
grant execute on function email_outbox_operational_counts() to auctionpro_worker;

reset role;
