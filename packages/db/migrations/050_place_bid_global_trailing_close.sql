do $$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'place_bid_decide(uuid, uuid, uuid, numeric, text, text, jsonb)'::regprocedure
  )
  into v_definition;

  if position('v_soft_close_extended boolean := false;' in v_definition) = 0
    or position('if now() >= v_lot.effective_close_at then' in v_definition) = 0
    or position('if v_auction.soft_close_enabled' in v_definition) = 0 then
    raise exception 'unexpected place_bid_decide definition for global trailing close';
  end if;

  v_definition := replace(
    v_definition,
    '  v_soft_close_extended boolean := false;',
    '  v_soft_close_extended boolean := false;\n'
    || '  v_global_trailing_close_extended boolean := false;\n'
    || '  v_global_trailing_close_extension_count integer;'
  );

  v_definition := replace(
    v_definition,
    '  <<bid_decision>>\n'
    || '  begin\n'
    || '    select *\n'
    || '    into v_lot',
    '  <<bid_decision>>\n'
    || '  begin\n'
    || '    perform 1\n'
    || '    from auctions\n'
    || '    where tenant_id = v_tenant_id\n'
    || '      and id = p_auction_id\n'
    || '    for update;\n\n'
    || '    select *\n'
    || '    into v_lot'
  );

  v_definition := replace(
    v_definition,
    '    if now() >= v_lot.effective_close_at then',
    '    if (\n'
    || '      (v_auction.trailing_close_enabled and now() >= v_auction.effective_close_at)\n'
    || '      or (\n'
    || '        not v_auction.trailing_close_enabled\n'
    || '        and now() >= v_lot.effective_close_at\n'
    || '      )\n'
    || '    ) then'
  );

  v_definition := replace(
    v_definition,
    '    v_previous_effective_close_at := v_lot.effective_close_at;\n'
    || '    v_new_effective_close_at := v_lot.effective_close_at;',
    '    v_previous_effective_close_at := case\n'
    || '      when v_auction.trailing_close_enabled then v_auction.effective_close_at\n'
    || '      else v_lot.effective_close_at\n'
    || '    end;\n'
    || '    v_new_effective_close_at := v_previous_effective_close_at;'
  );

  v_definition := replace(
    v_definition,
    '    if v_auction.soft_close_enabled\n'
    || '      and v_lot.status = ''open''',
    '    if v_auction.trailing_close_enabled\n'
    || '      and now() < v_auction.effective_close_at\n'
    || '      and now() >= v_auction.effective_close_at - (v_auction.trailing_close_trigger_seconds * interval ''1 second'')\n'
    || '      and (\n'
    || '        v_auction.trailing_close_max_extensions is null\n'
    || '        or v_auction.trailing_close_extension_count < v_auction.trailing_close_max_extensions\n'
    || '      ) then\n'
    || '      v_global_trailing_close_extended := true;\n'
    || '      v_new_effective_close_at :=\n'
    || '        v_auction.effective_close_at + (v_auction.trailing_close_extension_seconds * interval ''1 second'');\n\n'
    || '      update auctions\n'
    || '      set\n'
    || '        effective_close_at = v_new_effective_close_at,\n'
    || '        trailing_close_extension_count = trailing_close_extension_count + 1,\n'
    || '        updated_at = now()\n'
    || '      where tenant_id = v_tenant_id\n'
    || '        and id = p_auction_id\n'
    || '      returning trailing_close_extension_count into v_global_trailing_close_extension_count;\n\n'
    || '      update lots\n'
    || '      set\n'
    || '        effective_close_at = v_new_effective_close_at,\n'
    || '        updated_at = now()\n'
    || '      where tenant_id = v_tenant_id\n'
    || '        and auction_id = p_auction_id\n'
    || '        and status = ''open'';\n\n'
    || '      insert into audit_events (\n'
    || '        tenant_id,\n'
    || '        auction_id,\n'
    || '        bidder_profile_id,\n'
    || '        auction_registration_id,\n'
    || '        actor_type,\n'
    || '        actor_user_id,\n'
    || '        action,\n'
    || '        before_state,\n'
    || '        after_state,\n'
    || '        reason,\n'
    || '        metadata,\n'
    || '        request_id\n'
    || '      )\n'
    || '      values (\n'
    || '        v_tenant_id,\n'
    || '        p_auction_id,\n'
    || '        v_bidder.id,\n'
    || '        v_registration.id,\n'
    || '        ''bidder'',\n'
    || '        p_bidder_user_id,\n'
    || '        ''auction.close_extended'',\n'
    || '        jsonb_build_object(\n'
    || '          ''effectiveCloseAt'', v_previous_effective_close_at,\n'
    || '          ''extensionCount'', v_auction.trailing_close_extension_count\n'
    || '        ),\n'
    || '        jsonb_build_object(\n'
    || '          ''previousEffectiveCloseAt'', v_previous_effective_close_at,\n'
    || '          ''effectiveCloseAt'', v_new_effective_close_at,\n'
    || '          ''extensionCount'', v_global_trailing_close_extension_count\n'
    || '        ),\n'
    || '        ''accepted_bid_inside_global_trailing_close_window'',\n'
    || '        jsonb_build_object(\n'
    || '          ''bidId'', v_bid_id,\n'
    || '          ''idempotencyKey'', p_idempotency_key,\n'
    || '          ''bidMode'', v_bid_mode,\n'
    || '          ''trailingCloseTriggerSeconds'', v_auction.trailing_close_trigger_seconds,\n'
    || '          ''trailingCloseExtensionSeconds'', v_auction.trailing_close_extension_seconds,\n'
    || '          ''trailingCloseMaxExtensions'', v_auction.trailing_close_max_extensions\n'
    || '        ),\n'
    || '        p_request_id\n'
    || '      );\n'
    || '    end if;\n\n'
    || '    if v_auction.soft_close_enabled\n'
    || '      and not v_auction.trailing_close_enabled\n'
    || '      and v_lot.status = ''open'''
  );

  v_definition := replace(
    v_definition,
    '      ''softClose'', jsonb_build_object(\n'
    || '        ''extended'', v_soft_close_extended,\n'
    || '        ''previousEffectiveCloseAt'', v_previous_effective_close_at,\n'
    || '        ''effectiveCloseAt'', v_new_effective_close_at,\n'
    || '        ''extensionCount'', v_soft_close_extension_count\n'
    || '      ),',
    '      ''softClose'', jsonb_build_object(\n'
    || '        ''extended'', v_soft_close_extended,\n'
    || '        ''previousEffectiveCloseAt'', v_previous_effective_close_at,\n'
    || '        ''effectiveCloseAt'', v_new_effective_close_at,\n'
    || '        ''extensionCount'', v_soft_close_extension_count\n'
    || '      ),\n'
    || '      ''trailingClose'', jsonb_build_object(\n'
    || '        ''enabled'', v_auction.trailing_close_enabled,\n'
    || '        ''extended'', v_global_trailing_close_extended,\n'
    || '        ''previousEffectiveCloseAt'', v_previous_effective_close_at,\n'
    || '        ''effectiveCloseAt'', v_new_effective_close_at,\n'
    || '        ''extensionCount'', case\n'
    || '          when v_auction.trailing_close_enabled then coalesce(v_global_trailing_close_extension_count, v_auction.trailing_close_extension_count)\n'
    || '          else null\n'
    || '        end\n'
    || '      ),'
  );

  v_definition := replace(v_definition, E'\\n', E'\n');

  execute v_definition || ';';
end;
$$;
