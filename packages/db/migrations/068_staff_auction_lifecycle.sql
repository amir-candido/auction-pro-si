-- Narrow staff lifecycle operations. All identity and tenant values come from SET LOCAL context.
set role auctionpro_system_functions;

create or replace function publish_staff_lot(p_auction_id uuid, p_lot_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_actor_id uuid := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
  v_auction auctions%rowtype;
  v_lot lots%rowtype;
begin
  if v_tenant_id is null or v_actor_id is null
     or current_setting('app.current_actor_type', true) <> 'staff_user' then
    raise exception 'missing staff lifecycle context' using errcode = '42501';
  end if;
  if not exists (
    select 1 from users u join staff_memberships sm on sm.user_id = u.id
    where u.id = v_actor_id and u.status = 'active' and sm.tenant_id = v_tenant_id
      and sm.status = 'active' and sm.role in ('account_owner', 'auction_manager')
  ) then
    raise exception 'staff member cannot publish lot' using errcode = '42501';
  end if;

  select * into v_auction from auctions
  where tenant_id = v_tenant_id and id = p_auction_id for update;
  if not found or v_auction.status <> 'published' or now() >= v_auction.bidding_closes_at then
    raise exception 'auction is not publishable' using errcode = 'P0001';
  end if;
  select * into v_lot from lots
  where tenant_id = v_tenant_id and auction_id = p_auction_id and id = p_lot_id for update;
  if not found then raise exception 'lot not found' using errcode = 'P0002'; end if;
  if v_lot.status <> 'draft' or now() >= v_lot.effective_close_at then
    raise exception 'lot is not publishable' using errcode = 'P0001';
  end if;

  update lots set status = 'published', updated_by_user_id = v_actor_id, updated_at = now()
  where tenant_id = v_tenant_id and auction_id = p_auction_id and id = p_lot_id;
  insert into audit_events (tenant_id, auction_id, lot_id, actor_type, actor_user_id,
                            action, before_state, after_state, request_id)
  values (v_tenant_id, p_auction_id, p_lot_id, 'staff_user', v_actor_id,
          'lot.published', jsonb_build_object('status', 'draft'),
          jsonb_build_object('status', 'published'),
          nullif(current_setting('app.current_request_id', true), ''));
  return jsonb_build_object('auctionId', p_auction_id, 'lotId', p_lot_id, 'status', 'published');
end;
$$;

create or replace function open_staff_auction(p_auction_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_actor_id uuid := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
  v_auction auctions%rowtype;
  v_lot_count integer;
begin
  if v_tenant_id is null or v_actor_id is null
     or current_setting('app.current_actor_type', true) <> 'staff_user' then
    raise exception 'missing staff lifecycle context' using errcode = '42501';
  end if;
  if not exists (
    select 1 from users u join staff_memberships sm on sm.user_id = u.id
    where u.id = v_actor_id and u.status = 'active' and sm.tenant_id = v_tenant_id
      and sm.status = 'active' and sm.role in ('account_owner', 'auction_manager')
  ) then
    raise exception 'staff member cannot open auction' using errcode = '42501';
  end if;

  select * into v_auction from auctions
  where tenant_id = v_tenant_id and id = p_auction_id for update;
  if not found then raise exception 'auction not found' using errcode = 'P0002'; end if;
  if v_auction.status <> 'published'
     or now() < v_auction.bidding_opens_at or now() >= v_auction.bidding_closes_at
     or now() >= v_auction.effective_close_at then
    raise exception 'auction is not openable' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from auction_settlement_configurations
    where tenant_id = v_tenant_id and auction_id = p_auction_id and frozen_at is not null
  ) then
    raise exception 'auction configuration is not frozen' using errcode = 'P0001';
  end if;
  select count(*) into v_lot_count from lots
  where tenant_id = v_tenant_id and auction_id = p_auction_id;
  if v_lot_count = 0 or exists (
    select 1 from lots where tenant_id = v_tenant_id and auction_id = p_auction_id
      and (status <> 'published' or now() >= effective_close_at)
  ) then
    raise exception 'auction lots are not openable' using errcode = 'P0001';
  end if;

  update lots set status = 'open', updated_by_user_id = v_actor_id, updated_at = now()
  where tenant_id = v_tenant_id and auction_id = p_auction_id and status = 'published';
  insert into audit_events (tenant_id, auction_id, lot_id, actor_type, actor_user_id,
                            action, before_state, after_state, request_id)
  select v_tenant_id, p_auction_id, id, 'staff_user', v_actor_id, 'lot.opened',
         jsonb_build_object('status', 'published'), jsonb_build_object('status', 'open'),
         nullif(current_setting('app.current_request_id', true), '')
  from lots where tenant_id = v_tenant_id and auction_id = p_auction_id;
  update auctions set status = 'open', updated_by_user_id = v_actor_id, updated_at = now()
  where tenant_id = v_tenant_id and id = p_auction_id;
  insert into audit_events (tenant_id, auction_id, actor_type, actor_user_id,
                            action, before_state, after_state, request_id)
  values (v_tenant_id, p_auction_id, 'staff_user', v_actor_id, 'auction.opened',
          jsonb_build_object('status', 'published'), jsonb_build_object('status', 'open'),
          nullif(current_setting('app.current_request_id', true), ''));
  return jsonb_build_object('auctionId', p_auction_id, 'status', 'open', 'openedLotCount', v_lot_count);
end;
$$;

revoke all on function publish_staff_lot(uuid, uuid) from public;
revoke all on function open_staff_auction(uuid) from public;
grant execute on function publish_staff_lot(uuid, uuid) to auctionpro_app;
grant execute on function open_staff_auction(uuid) to auctionpro_app;

reset role;
