do $$
declare
  v_definition text;
  v_soft_close_condition text :=
    '    if v_auction.soft_close_enabled' || E'\n'
    || '      and v_lot.status = ''open''';
  v_global_branch text :=
    '    if v_auction.trailing_close_enabled' || E'\n'
    || '      and now() < v_auction.effective_close_at' || E'\n'
    || '      and now() >= v_auction.effective_close_at - (v_auction.trailing_close_trigger_seconds * interval ''1 second'')' || E'\n'
    || '      and (' || E'\n'
    || '        v_auction.trailing_close_max_extensions is null' || E'\n'
    || '        or v_auction.trailing_close_extension_count < v_auction.trailing_close_max_extensions' || E'\n'
    || '      ) then' || E'\n'
    || '      v_global_trailing_close_extended := true;' || E'\n'
    || '      v_previous_effective_close_at := v_auction.effective_close_at;' || E'\n'
    || '      v_new_effective_close_at :=' || E'\n'
    || '        v_auction.effective_close_at + (v_auction.trailing_close_extension_seconds * interval ''1 second'');' || E'\n\n'
    || '      update auctions' || E'\n'
    || '      set' || E'\n'
    || '        effective_close_at = v_new_effective_close_at,' || E'\n'
    || '        trailing_close_extension_count = trailing_close_extension_count + 1,' || E'\n'
    || '        updated_at = now()' || E'\n'
    || '      where tenant_id = v_tenant_id' || E'\n'
    || '        and id = p_auction_id' || E'\n'
    || '      returning trailing_close_extension_count into v_global_trailing_close_extension_count;' || E'\n\n'
    || '      update lots' || E'\n'
    || '      set' || E'\n'
    || '        effective_close_at = v_new_effective_close_at,' || E'\n'
    || '        updated_at = now()' || E'\n'
    || '      where tenant_id = v_tenant_id' || E'\n'
    || '        and auction_id = p_auction_id' || E'\n'
    || '        and status = ''open'';' || E'\n\n'
    || '      insert into audit_events (' || E'\n'
    || '        tenant_id, auction_id, bidder_profile_id, auction_registration_id,' || E'\n'
    || '        actor_type, actor_user_id, action, before_state, after_state,' || E'\n'
    || '        reason, metadata, request_id' || E'\n'
    || '      ) values (' || E'\n'
    || '        v_tenant_id, p_auction_id, v_bidder.id, v_registration.id,' || E'\n'
    || '        ''bidder'', p_bidder_user_id, ''auction.close_extended'',' || E'\n'
    || '        jsonb_build_object(''effectiveCloseAt'', v_previous_effective_close_at, ''extensionCount'', v_auction.trailing_close_extension_count),' || E'\n'
    || '        jsonb_build_object(''previousEffectiveCloseAt'', v_previous_effective_close_at, ''effectiveCloseAt'', v_new_effective_close_at, ''extensionCount'', v_global_trailing_close_extension_count),' || E'\n'
    || '        ''accepted_bid_inside_global_trailing_close_window'',' || E'\n'
    || '        jsonb_build_object(''bidId'', v_bid_id, ''idempotencyKey'', p_idempotency_key, ''bidMode'', v_bid_mode, ''trailingCloseTriggerSeconds'', v_auction.trailing_close_trigger_seconds, ''trailingCloseExtensionSeconds'', v_auction.trailing_close_extension_seconds, ''trailingCloseMaxExtensions'', v_auction.trailing_close_max_extensions),' || E'\n'
    || '        p_request_id' || E'\n'
    || '      );' || E'\n'
    || '    end if;' || E'\n\n';
begin
  select pg_get_functiondef(
    'place_bid_decide(uuid,uuid,uuid,numeric,text,text,jsonb)'::regprocedure
  )
  into v_definition;

  if position('v_global_trailing_close_extended boolean := false;' in v_definition) = 0
    or position('v_global_trailing_close_extended := true;' in v_definition) > 0
    or position(v_soft_close_condition in v_definition) = 0 then
    raise exception 'unexpected place_bid_decide definition for global trailing-close branch repair';
  end if;

  v_definition := replace(
    v_definition,
    v_soft_close_condition,
    v_global_branch
    || '    if v_auction.soft_close_enabled' || E'\n'
    || '      and not v_auction.trailing_close_enabled' || E'\n'
    || '      and v_lot.status = ''open'''
  );

  execute v_definition || ';';
end;
$$;
