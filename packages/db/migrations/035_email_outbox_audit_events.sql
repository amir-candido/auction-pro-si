set role auctionpro_system_functions;

create or replace function audit_email_outbox_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text;
  v_actor_type text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    v_action := 'email.queued';
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'sent' then
    v_action := 'email.sent';
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'failed' then
    v_action := 'email.failed';
  else
    return new;
  end if;

  v_actor_type := coalesce(nullif(current_setting('app.current_actor_type', true), ''), 'system');

  if v_actor_type not in ('bidder', 'staff_user', 'system', 'system_worker', 'support_operator') then
    v_actor_type := 'system';
  end if;

  insert into audit_events (
    tenant_id,
    auction_id,
    lot_id,
    bidder_profile_id,
    auction_registration_id,
    actor_type,
    actor_user_id,
    action,
    metadata,
    request_id
  )
  values (
    new.tenant_id,
    new.auction_id,
    new.lot_id,
    new.bidder_profile_id,
    new.auction_registration_id,
    v_actor_type,
    nullif(current_setting('app.current_actor_user_id', true), '')::uuid,
    v_action,
    jsonb_build_object(
      'emailOutboxId', new.id,
      'templateKey', new.template_key,
      'dedupeKey', new.dedupe_key,
      'status', new.status,
      'retryCount', new.retry_count
    ),
    nullif(current_setting('app.current_request_id', true), '')
  );

  return new;
end;
$$;

revoke all on function audit_email_outbox_event() from public;
grant execute on function audit_email_outbox_event() to auctionpro_migrator;

reset role;

drop trigger if exists email_outbox_audit_event on email_outbox;

create trigger email_outbox_audit_event
after insert or update of status on email_outbox
for each row
execute function audit_email_outbox_event();
