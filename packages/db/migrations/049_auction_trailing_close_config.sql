alter table auctions
  add column trailing_close_enabled boolean not null default false,
  add column trailing_close_trigger_seconds integer not null default 120,
  add column trailing_close_extension_seconds integer not null default 120,
  add column trailing_close_max_extensions integer,
  add column trailing_close_extension_count integer not null default 0,
  add column effective_close_at timestamptz;

alter table auctions
  add constraint auctions_trailing_close_configuration_chk
    check (
      trailing_close_trigger_seconds > 0
      and trailing_close_extension_seconds > 0
      and (trailing_close_max_extensions is null or trailing_close_max_extensions > 0)
      and trailing_close_extension_count >= 0
      and (
        trailing_close_max_extensions is null
        or trailing_close_extension_count <= trailing_close_max_extensions
      )
      and (not trailing_close_enabled or not soft_close_enabled)
      and (
        not trailing_close_enabled
        or (effective_close_at is not null and effective_close_at >= bidding_closes_at)
      )
    );

create or replace function enforce_global_trailing_close_lot_schedule()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_trailing_close_enabled boolean;
  v_bidding_closes_at timestamptz;
begin
  select trailing_close_enabled, bidding_closes_at
  into v_trailing_close_enabled, v_bidding_closes_at
  from auctions
  where tenant_id = new.tenant_id
    and id = new.auction_id;

  if not found then
    raise exception 'auction % not found for lot %', new.auction_id, new.id
      using errcode = '23503';
  end if;

  if v_trailing_close_enabled and new.scheduled_close_at <> v_bidding_closes_at then
    raise exception 'global trailing-close auctions require every lot scheduled close to match the auction close'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function enforce_global_trailing_close_lot_schedule() from public;

create trigger lots_enforce_global_trailing_close_schedule
  before insert or update of auction_id, scheduled_close_at
  on lots
  for each row
  execute function enforce_global_trailing_close_lot_schedule();
