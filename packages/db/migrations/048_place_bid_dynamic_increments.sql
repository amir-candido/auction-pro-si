create policy auction_increment_tiers_system_function_read
  on auction_increment_tiers
  for select
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select on auction_increment_tiers to auctionpro_system_functions;
grant execute on function validate_auction_increment_schedule(uuid)
  to auctionpro_system_functions;

set role auctionpro_system_functions;

create or replace function auction_increment_for_amount(
  p_auction_id uuid,
  p_amount numeric,
  p_flat_increment numeric
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_increment numeric;
begin
  if p_amount is null or p_amount < 0 then
    raise exception 'increment amount must be nonnegative';
  end if;

  if p_flat_increment is null or p_flat_increment <= 0 then
    raise exception 'flat increment must be positive';
  end if;

  perform validate_auction_increment_schedule(p_auction_id);

  select increment_amount
  into v_increment
  from auction_increment_tiers
  where tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and auction_id = p_auction_id
    and starts_at_amount <= p_amount
  order by starts_at_amount desc
  limit 1;

  return coalesce(v_increment, p_flat_increment);
end;
$$;

reset role;

revoke all on function auction_increment_for_amount(uuid, numeric, numeric) from public;
grant execute on function auction_increment_for_amount(uuid, numeric, numeric)
  to auctionpro_migrator;

do $$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'place_bid_decide(uuid, uuid, uuid, numeric, text, text, jsonb)'::regprocedure
  )
  into v_definition;

  if (
    length(v_definition) - length(replace(v_definition, 'v_lot.minimum_bid_increment', ''))
  ) / length('v_lot.minimum_bid_increment') <> 4 then
    raise exception 'unexpected place_bid_decide increment expression count';
  end if;

  v_definition := replace(
    v_definition,
    'else v_lot.current_bid_amount + v_lot.minimum_bid_increment',
    'else v_lot.current_bid_amount + auction_increment_for_amount(p_auction_id, v_lot.current_bid_amount, v_lot.minimum_bid_increment)'
  );
  v_definition := replace(
    v_definition,
    'v_current_leader_maximum + v_lot.minimum_bid_increment',
    'v_current_leader_maximum + auction_increment_for_amount(p_auction_id, v_current_leader_maximum, v_lot.minimum_bid_increment)'
  );
  v_definition := replace(
    v_definition,
    'v_effective_request_maximum + v_lot.minimum_bid_increment',
    'v_effective_request_maximum + auction_increment_for_amount(p_auction_id, v_effective_request_maximum, v_lot.minimum_bid_increment)'
  );
  v_definition := replace(
    v_definition,
    'v_resulting_current_bid + v_lot.minimum_bid_increment',
    'v_resulting_current_bid + auction_increment_for_amount(p_auction_id, v_resulting_current_bid, v_lot.minimum_bid_increment)'
  );

  execute v_definition;
end;
$$;

set role auctionpro_system_functions;

do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('queue_outbid_email_from_bid()'::regprocedure)
  into v_definition;

  if position('(new.resulting_bid_amount + v_lot.minimum_bid_increment)::text' in v_definition) = 0 then
    raise exception 'unexpected outbid email increment expression';
  end if;

  v_definition := replace(
    v_definition,
    '(new.resulting_bid_amount + v_lot.minimum_bid_increment)::text',
    '(new.resulting_bid_amount + auction_increment_for_amount(new.auction_id, new.resulting_bid_amount, v_lot.minimum_bid_increment))::text'
  );

  execute v_definition;
end;
$$;

reset role;
