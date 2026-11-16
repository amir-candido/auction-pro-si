-- Slice 23: keep broadcast enqueueing in the same transaction as the state change. The API and
-- scheduled worker receive only the returned durable IDs and may wake delivery after commit.

alter function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb)
  rename to place_bid_without_broadcast;

create function place_bid(
  p_auction_id uuid, p_lot_id uuid, p_bidder_user_id uuid, p_amount numeric,
  p_idempotency_key text, p_request_id text, p_request_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_tenant_id uuid;
  v_ids jsonb := '[]'::jsonb;
  v_outbox_id uuid;
begin
  v_result := place_bid_without_broadcast(
    p_auction_id, p_lot_id, p_bidder_user_id, p_amount, p_idempotency_key, p_request_id, p_request_metadata
  );
  if v_result->>'status' <> 'accepted' then return v_result; end if;

  v_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_outbox_id := queue_broadcast_outbox(
    v_tenant_id, p_auction_id, p_lot_id, 'lot_state_changed',
    jsonb_build_object('auctionId', p_auction_id, 'lotId', p_lot_id),
    'bid:' || v_result->>'bidId'
  );
  v_ids := v_ids || to_jsonb(v_outbox_id);

  if coalesce((v_result->'softClose'->>'extended')::boolean, false) then
    v_outbox_id := queue_broadcast_outbox(
      v_tenant_id, p_auction_id, null, 'auction_close_extended',
      jsonb_build_object('auctionId', p_auction_id),
      'close-extension:' || v_result->>'bidId'
    );
    v_ids := v_ids || to_jsonb(v_outbox_id);
  end if;
  return v_result || jsonb_build_object('broadcastOutboxIds', v_ids);
end;
$$;

revoke all on function place_bid_without_broadcast(uuid, uuid, uuid, numeric, text, text, jsonb) from public, auctionpro_app;
revoke all on function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb) from public;
grant execute on function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb) to auctionpro_app;

alter function close_lot(uuid, uuid, text) rename to close_lot_without_broadcast;

create function close_lot(p_auction_id uuid, p_lot_id uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_tenant_id uuid := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_before_status text;
  v_after_status text;
  v_ids jsonb := '[]'::jsonb;
  v_outbox_id uuid;
begin
  select status into v_before_status from auctions where tenant_id = v_tenant_id and id = p_auction_id for update;
  v_result := close_lot_without_broadcast(p_auction_id, p_lot_id, p_request_id);
  if v_result->>'status' not in ('sold', 'passed') then return v_result; end if;

  v_outbox_id := queue_broadcast_outbox(
    v_tenant_id, p_auction_id, p_lot_id,
    case when v_result->>'status' = 'sold' then 'lot_sold' else 'lot_passed' end,
    jsonb_build_object('auctionId', p_auction_id, 'lotId', p_lot_id),
    'lot-final:' || p_lot_id::text || ':' || v_result->>'status'
  );
  v_ids := v_ids || to_jsonb(v_outbox_id);
  v_outbox_id := queue_broadcast_outbox(v_tenant_id, p_auction_id, p_lot_id, 'lot_state_changed',
    jsonb_build_object('auctionId', p_auction_id, 'lotId', p_lot_id), 'lot-state-final:' || p_lot_id::text);
  v_ids := v_ids || to_jsonb(v_outbox_id);

  select status into v_after_status from auctions where tenant_id = v_tenant_id and id = p_auction_id;
  if v_before_status = 'open' and v_after_status = 'closing' then
    v_outbox_id := queue_broadcast_outbox(v_tenant_id, p_auction_id, null, 'auction_closing', jsonb_build_object('auctionId', p_auction_id), 'auction-closing:' || p_auction_id::text);
    v_ids := v_ids || to_jsonb(v_outbox_id);
  elsif v_before_status <> 'closed' and v_after_status = 'closed' then
    v_outbox_id := queue_broadcast_outbox(v_tenant_id, p_auction_id, null, 'auction_closed', jsonb_build_object('auctionId', p_auction_id), 'auction-closed:' || p_auction_id::text);
    v_ids := v_ids || to_jsonb(v_outbox_id);
  end if;
  return v_result || jsonb_build_object('broadcastOutboxIds', v_ids);
end;
$$;

revoke all on function close_lot_without_broadcast(uuid, uuid, text) from public, auctionpro_worker;
revoke all on function close_lot(uuid, uuid, text) from public;
grant execute on function close_lot(uuid, uuid, text) to auctionpro_worker;

reset role;
