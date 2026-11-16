set role auctionpro_system_functions;

create or replace function close_due_lots(
  p_limit integer default 50,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 50);
  v_request_id text := coalesce(nullif(p_request_id, ''), gen_random_uuid()::text);
  v_due_lot record;
  v_close_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_processed integer := 0;
  v_sold integer := 0;
  v_passed integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_overdue_open_lots integer := 0;
  v_error_message text;
begin
  for v_due_lot in
    select tenant_id, auction_id, id as lot_id, effective_close_at
    from lots
    where status = 'open'
      and effective_close_at <= now()
    order by effective_close_at asc, tenant_id asc, auction_id asc, id asc
    limit v_limit
    for update skip locked
  loop
    v_processed := v_processed + 1;

    begin
      perform set_config('app.current_tenant_id', v_due_lot.tenant_id::text, true);
      perform set_config('app.current_actor_type', 'system_worker', true);
      perform set_config('app.current_actor_user_id', '', true);
      perform set_config('app.current_request_id', v_request_id, true);

      v_close_result := close_lot(v_due_lot.auction_id, v_due_lot.lot_id, v_request_id);

      if v_close_result->>'status' = 'sold' then
        v_sold := v_sold + 1;
      elsif v_close_result->>'status' = 'passed' then
        v_passed := v_passed + 1;
      elsif v_close_result->>'status' = 'skipped' then
        v_skipped := v_skipped + 1;
      end if;

      v_results := v_results || jsonb_build_array(
        jsonb_build_object(
          'tenantId', v_due_lot.tenant_id,
          'auctionId', v_due_lot.auction_id,
          'lotId', v_due_lot.lot_id,
          'effectiveCloseAt', v_due_lot.effective_close_at,
          'result', v_close_result
        )
      );
    exception
      when others then
        v_failed := v_failed + 1;
        v_error_message := SQLERRM;

        perform set_config('app.current_tenant_id', v_due_lot.tenant_id::text, true);
        perform set_config('app.current_actor_type', 'system_worker', true);
        perform set_config('app.current_actor_user_id', '', true);
        perform set_config('app.current_request_id', v_request_id, true);

        insert into audit_events (
          tenant_id,
          auction_id,
          lot_id,
          actor_type,
          action,
          reason,
          metadata,
          request_id
        )
        values (
          v_due_lot.tenant_id,
          v_due_lot.auction_id,
          v_due_lot.lot_id,
          'system_worker',
          'lot.close_failed',
          v_error_message,
          jsonb_build_object('effectiveCloseAt', v_due_lot.effective_close_at),
          v_request_id
        );

        v_results := v_results || jsonb_build_array(
          jsonb_build_object(
            'tenantId', v_due_lot.tenant_id,
            'auctionId', v_due_lot.auction_id,
            'lotId', v_due_lot.lot_id,
            'effectiveCloseAt', v_due_lot.effective_close_at,
            'result', jsonb_build_object('status', 'failed', 'message', v_error_message)
          )
        );
    end;
  end loop;

  select count(*)::integer
  into v_overdue_open_lots
  from lots
  where status = 'open'
    and effective_close_at < now() - interval '2 minutes';

  return jsonb_build_object(
    'status', 'completed',
    'requestId', v_request_id,
    'processed', v_processed,
    'sold', v_sold,
    'passed', v_passed,
    'skipped', v_skipped,
    'failed', v_failed,
    'overdueOpenLots', v_overdue_open_lots,
    'results', v_results
  );
end;
$$;

revoke all on function close_due_lots(integer, text) from public;
grant execute on function close_due_lots(integer, text) to auctionpro_worker;

reset role;
