do $$
declare
  v_definition text;
  v_old_due_check text :=
    '  if now() < v_lot.effective_close_at then' || E'\n'
    || '    return jsonb_build_object(' || E'\n'
    || '      ''status'', ''skipped'',' || E'\n'
    || '      ''reason'', ''LOT_NOT_DUE'',' || E'\n'
    || '      ''effectiveCloseAt'', v_lot.effective_close_at,' || E'\n'
    || '      ''lotId'', p_lot_id' || E'\n'
    || '    );' || E'\n'
    || '  end if;' || E'\n\n'
    || '  select *' || E'\n'
    || '  into v_auction' || E'\n'
    || '  from auctions' || E'\n'
    || '  where tenant_id = v_tenant_id' || E'\n'
    || '    and id = p_auction_id' || E'\n'
    || '  for update;' || E'\n\n'
    || '  if not found then' || E'\n'
    || '    raise exception ''auction % not found while closing lot %'', p_auction_id, p_lot_id;' || E'\n'
    || '  end if;';
  v_new_due_check text :=
    '  select *' || E'\n'
    || '  into v_auction' || E'\n'
    || '  from auctions' || E'\n'
    || '  where tenant_id = v_tenant_id' || E'\n'
    || '    and id = p_auction_id' || E'\n'
    || '  for update;' || E'\n\n'
    || '  if not found then' || E'\n'
    || '    raise exception ''auction % not found while closing lot %'', p_auction_id, p_lot_id;' || E'\n'
    || '  end if;' || E'\n\n'
    || '  v_active_effective_close_at := case' || E'\n'
    || '    when v_auction.trailing_close_enabled then v_auction.effective_close_at' || E'\n'
    || '    else v_lot.effective_close_at' || E'\n'
    || '  end;' || E'\n\n'
    || '  if now() < v_active_effective_close_at then' || E'\n'
    || '    return jsonb_build_object(' || E'\n'
    || '      ''status'', ''skipped'',' || E'\n'
    || '      ''reason'', ''LOT_NOT_DUE'',' || E'\n'
    || '      ''effectiveCloseAt'', v_active_effective_close_at,' || E'\n'
    || '      ''lotId'', p_lot_id' || E'\n'
    || '    );' || E'\n'
    || '  end if;';
begin
  select pg_get_functiondef('close_lot(uuid, uuid, text)'::regprocedure)
  into v_definition;

  if position('v_result jsonb;' in v_definition) = 0
    or position(v_old_due_check in v_definition) = 0 then
    raise exception 'unexpected close_lot definition for global trailing close';
  end if;

  v_definition := replace(
    v_definition,
    '  v_result jsonb;',
    '  v_result jsonb;' || E'\n' || '  v_active_effective_close_at timestamptz;'
  );
  v_definition := replace(v_definition, v_old_due_check, v_new_due_check);

  execute v_definition || ';';
end;
$$;

set role auctionpro_system_functions;
revoke all on function close_due_lots(integer, text) from public;
grant execute on function close_due_lots(integer, text) to auctionpro_worker;
reset role;
