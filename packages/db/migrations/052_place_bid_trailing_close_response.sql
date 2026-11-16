do $$
declare
  v_definition text;
  v_old_response text :=
    '      ''softClose'', jsonb_build_object(' || E'\n'
    || '        ''extended'', v_soft_close_extended,' || E'\n'
    || '        ''previousEffectiveCloseAt'', v_previous_effective_close_at,' || E'\n'
    || '        ''effectiveCloseAt'', v_new_effective_close_at,' || E'\n'
    || '        ''extensionCount'', v_soft_close_extension_count' || E'\n'
    || '      ),';
  v_new_response text :=
    '      ''softClose'', jsonb_build_object(' || E'\n'
    || '        ''extended'', v_soft_close_extended,' || E'\n'
    || '        ''previousEffectiveCloseAt'', v_previous_effective_close_at,' || E'\n'
    || '        ''effectiveCloseAt'', v_new_effective_close_at,' || E'\n'
    || '        ''extensionCount'', v_soft_close_extension_count' || E'\n'
    || '      ),' || E'\n'
    || '      ''trailingClose'', jsonb_build_object(' || E'\n'
    || '        ''enabled'', v_auction.trailing_close_enabled,' || E'\n'
    || '        ''extended'', v_global_trailing_close_extended,' || E'\n'
    || '        ''previousEffectiveCloseAt'', v_previous_effective_close_at,' || E'\n'
    || '        ''effectiveCloseAt'', v_new_effective_close_at,' || E'\n'
    || '        ''extensionCount'', case' || E'\n'
    || '          when v_auction.trailing_close_enabled then coalesce(v_global_trailing_close_extension_count, v_auction.trailing_close_extension_count)' || E'\n'
    || '          else null' || E'\n'
    || '        end' || E'\n'
    || '      ),';
begin
  select pg_get_functiondef(
    'place_bid_decide(uuid,uuid,uuid,numeric,text,text,jsonb)'::regprocedure
  )
  into v_definition;

  if position('''trailingClose''' in v_definition) > 0 then
    raise exception 'place_bid_decide already returns trailingClose';
  end if;

  if position(v_old_response in v_definition) = 0 then
    raise exception 'place_bid_decide softClose response shape was not found';
  end if;

  v_definition := replace(v_definition, v_old_response, v_new_response);

  execute v_definition || ';';
end;
$$;
