-- Coordinate staff lot creation with publication without granting auction updates to the API.
set role auctionpro_system_functions;

create function lock_staff_draft_auction_for_lot_creation(p_auction_id uuid)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_actor_id uuid := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
  v_status text;
begin
  if v_tenant_id is null or v_actor_id is null
     or current_setting('app.current_actor_type', true) is distinct from 'staff_user'
     or not exists (
       select 1 from users u join staff_memberships sm on sm.user_id = u.id
       where u.id = v_actor_id and u.status = 'active' and sm.tenant_id = v_tenant_id
         and sm.status = 'active' and sm.role in ('account_owner', 'auction_manager')
     ) then
    return 'forbidden';
  end if;

  select status into v_status from auctions
  where tenant_id = v_tenant_id and id = p_auction_id for update;
  if not found then return 'not_found'; end if;
  if v_status <> 'draft' then return 'not_draft'; end if;
  return 'ready';
end;
$$;

revoke all on function lock_staff_draft_auction_for_lot_creation(uuid) from public;
grant execute on function lock_staff_draft_auction_for_lot_creation(uuid) to auctionpro_app;
reset role;
