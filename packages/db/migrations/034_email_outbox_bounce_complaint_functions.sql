set role auctionpro_system_functions;

create or replace function mark_email_outbox_bounced(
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
    left(regexp_replace(coalesce(p_last_error, 'email_bounced'), '[[:cntrl:]]+', ' ', 'g'), 512),
    ''
  );

  update email_outbox
  set
    status = 'bounced',
    failed_at = now(),
    processing_started_at = null,
    last_error = coalesce(v_safe_error, 'email_bounced'),
    updated_at = now()
  where tenant_id = p_tenant_id
    and id = p_id
    and status in ('processing', 'sent', 'failed', 'retrying');

  get diagnostics v_row_count = row_count;
  return v_row_count = 1;
end;
$$;

create or replace function mark_email_outbox_complained(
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
    left(regexp_replace(coalesce(p_last_error, 'email_complained'), '[[:cntrl:]]+', ' ', 'g'), 512),
    ''
  );

  update email_outbox
  set
    status = 'complained',
    failed_at = now(),
    processing_started_at = null,
    last_error = coalesce(v_safe_error, 'email_complained'),
    updated_at = now()
  where tenant_id = p_tenant_id
    and id = p_id
    and status in ('processing', 'sent', 'failed', 'retrying');

  get diagnostics v_row_count = row_count;
  return v_row_count = 1;
end;
$$;

revoke all on function mark_email_outbox_bounced(uuid, uuid, text) from public;
revoke all on function mark_email_outbox_complained(uuid, uuid, text) from public;

grant execute on function mark_email_outbox_bounced(uuid, uuid, text) to auctionpro_worker;
grant execute on function mark_email_outbox_complained(uuid, uuid, text) to auctionpro_worker;

reset role;
