-- Preserve legacy draft deadlines on unrelated edits and audit all deadline changes.
set role auctionpro_system_functions;
create or replace function edit_staff_draft(p_auction_id uuid, p_lot_id uuid, p_version uuid, p_input jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tenant uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_actor uuid := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
  v_auction auctions%rowtype;
  v_lot lots%rowtype;
  v_before jsonb;
  v_after jsonb;
begin
  if v_tenant is null or v_actor is null or current_setting('app.current_actor_type', true) is distinct from 'staff_user'
    or not exists (select 1 from users u join staff_memberships m on m.user_id = u.id where u.id = v_actor and u.status = 'active' and m.tenant_id = v_tenant and m.status = 'active' and m.role in ('account_owner', 'auction_manager')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_auction from auctions where tenant_id = v_tenant and id = p_auction_id for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if v_auction.status <> 'draft' then raise exception 'not draft' using errcode = 'P0001'; end if;
  if p_lot_id is null then
    if p_version is distinct from v_auction.edit_version then raise exception 'stale' using errcode = 'P0001'; end if;
    if length(trim(coalesce(p_input->>'title', ''))) not between 1 and 200 or length(coalesce(p_input->>'description','')) > 5000 or coalesce(p_input->>'currency','') !~ '^[A-Z]{3}$' or (p_input->>'bidding_closes_at')::timestamptz <= (p_input->>'bidding_opens_at')::timestamptz then raise exception 'invalid input' using errcode = '22023'; end if;
    v_before := jsonb_build_object('title', v_auction.title, 'description', v_auction.description, 'currency', v_auction.currency, 'biddingOpensAt', v_auction.bidding_opens_at, 'biddingClosesAt', v_auction.bidding_closes_at, 'effectiveCloseAt', v_auction.effective_close_at);
    update auctions set title = trim(p_input->>'title'), description = nullif(trim(p_input->>'description'), ''), currency = p_input->>'currency', bidding_opens_at = case when (p_input->>'bidding_opens_at')::timestamptz = date_trunc('milliseconds', v_auction.bidding_opens_at) then v_auction.bidding_opens_at else (p_input->>'bidding_opens_at')::timestamptz end, bidding_closes_at = case when (p_input->>'bidding_closes_at')::timestamptz = date_trunc('milliseconds', v_auction.bidding_closes_at) then v_auction.bidding_closes_at else (p_input->>'bidding_closes_at')::timestamptz end, effective_close_at = case when (p_input->>'bidding_closes_at')::timestamptz is distinct from date_trunc('milliseconds', v_auction.bidding_closes_at) then (p_input->>'bidding_closes_at')::timestamptz else v_auction.effective_close_at end, updated_at = clock_timestamp(), updated_by_user_id = v_actor where tenant_id = v_tenant and id = p_auction_id returning jsonb_build_object('title', title, 'description', description, 'currency', currency, 'biddingOpensAt', bidding_opens_at, 'biddingClosesAt', bidding_closes_at, 'effectiveCloseAt', effective_close_at) into v_after;
  else
    select * into v_lot from lots where tenant_id = v_tenant and auction_id = p_auction_id and id = p_lot_id for update;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    if v_lot.status <> 'draft' or p_version is distinct from v_lot.edit_version then raise exception 'stale or not draft' using errcode = 'P0001'; end if;
    if length(trim(coalesce(p_input->>'lot_number',''))) not between 1 and 50 or length(trim(coalesce(p_input->>'title',''))) not between 1 and 200 or length(coalesce(p_input->>'description','')) > 5000 or length(coalesce(p_input->>'category','')) > 200 or coalesce(p_input->>'opening_bid_amount','') !~ '^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$' or coalesce(p_input->>'minimum_bid_increment','') !~ '^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$' or (p_input->>'minimum_bid_increment')::numeric <= 0 then raise exception 'invalid input' using errcode = '22023'; end if;
    v_before := jsonb_build_object('lotNumber', v_lot.lot_number, 'title', v_lot.title, 'description', v_lot.description, 'category', v_lot.category, 'openingBidAmount', v_lot.opening_bid_amount, 'minimumBidIncrement', v_lot.minimum_bid_increment, 'scheduledCloseAt', v_lot.scheduled_close_at, 'effectiveCloseAt', v_lot.effective_close_at);
    update lots set lot_number = trim(p_input->>'lot_number'), title = trim(p_input->>'title'), description = nullif(trim(p_input->>'description'), ''), category = nullif(trim(p_input->>'category'), ''), opening_bid_amount = (p_input->>'opening_bid_amount')::numeric, minimum_bid_increment = (p_input->>'minimum_bid_increment')::numeric, scheduled_close_at = case when (p_input->>'scheduled_close_at')::timestamptz = date_trunc('milliseconds', v_lot.scheduled_close_at) then v_lot.scheduled_close_at else (p_input->>'scheduled_close_at')::timestamptz end, effective_close_at = case when (p_input->>'scheduled_close_at')::timestamptz is distinct from date_trunc('milliseconds', v_lot.scheduled_close_at) then (p_input->>'scheduled_close_at')::timestamptz else v_lot.effective_close_at end, updated_at = clock_timestamp(), updated_by_user_id = v_actor where tenant_id = v_tenant and auction_id = p_auction_id and id = p_lot_id returning jsonb_build_object('lotNumber', lot_number, 'title', title, 'description', description, 'category', category, 'openingBidAmount', opening_bid_amount, 'minimumBidIncrement', minimum_bid_increment, 'scheduledCloseAt', scheduled_close_at, 'effectiveCloseAt', effective_close_at) into v_after;
  end if;
  insert into audit_events (tenant_id, auction_id, lot_id, actor_type, actor_user_id, action, before_state, after_state, request_id) values (v_tenant, p_auction_id, p_lot_id, 'staff_user', v_actor, case when p_lot_id is null then 'auction.updated' else 'lot.updated' end, v_before, v_after, nullif(current_setting('app.current_request_id', true), ''));
end $$;
revoke all on function edit_staff_draft(uuid, uuid, uuid, jsonb) from public;
grant execute on function edit_staff_draft(uuid, uuid, uuid, jsonb) to auctionpro_app;
reset role;
