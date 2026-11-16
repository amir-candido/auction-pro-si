set role auctionpro_system_functions;

create or replace function recover_stale_email_outbox_processing(
  p_limit integer default 50,
  p_lease_seconds integer default 300
)
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  with candidates as (
    select eo.tenant_id, eo.id
    from email_outbox eo
    where eo.status = 'processing'
      and eo.processing_started_at < now() - make_interval(secs => least(greatest(coalesce(p_lease_seconds, 300), 60), 3600))
    order by eo.processing_started_at asc, eo.tenant_id asc, eo.id asc
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update skip locked
  ), recovered as (
    update email_outbox eo
    set
      status = 'retrying',
      processing_started_at = null,
      next_attempt_at = now(),
      updated_at = now()
    from candidates c
    where eo.tenant_id = c.tenant_id
      and eo.id = c.id
      and eo.status = 'processing'
    returning eo.id
  )
  select count(*)::integer from recovered;
$$;

revoke all on function recover_stale_email_outbox_processing(integer, integer) from public;
grant execute on function recover_stale_email_outbox_processing(integer, integer) to auctionpro_worker;

reset role;
