create table auction_increment_tiers (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,

  starts_at_amount numeric not null,
  increment_amount numeric not null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id)
    references auctions (tenant_id, id),

  constraint auction_increment_tiers_start_amount_chk
    check (
      starts_at_amount >= 0
      and starts_at_amount <= 9999999999.99
      and scale(starts_at_amount) <= 2
    ),

  constraint auction_increment_tiers_increment_amount_chk
    check (
      increment_amount > 0
      and increment_amount <= 9999999999.99
      and scale(increment_amount) <= 2
    ),

  unique (tenant_id, auction_id, starts_at_amount)
);

create index auction_increment_tiers_auction_start_idx
  on auction_increment_tiers (tenant_id, auction_id, starts_at_amount desc);

alter table auction_increment_tiers enable row level security;
alter table auction_increment_tiers force row level security;

create policy auction_increment_tiers_app_select
  on auction_increment_tiers
  for select
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auction_increment_tiers_migrator_tenant_isolation
  on auction_increment_tiers
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select on auction_increment_tiers to auctionpro_app;

create or replace function validate_auction_increment_schedule(
  p_auction_id uuid
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tier_count integer;
  v_first_start_amount numeric;
begin
  if p_auction_id is null then
    raise exception 'auction id is required';
  end if;

  select
    count(*)::integer,
    min(starts_at_amount)
  into
    v_tier_count,
    v_first_start_amount
  from auction_increment_tiers
  where tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and auction_id = p_auction_id;

  -- No rows deliberately selects the existing lot-level flat increment fallback.
  if v_tier_count = 0 then
    return;
  end if;

  if v_first_start_amount <> 0 then
    raise exception 'increment schedule must start at 0.00';
  end if;
end;
$$;

revoke all on function validate_auction_increment_schedule(uuid) from public;
grant execute on function validate_auction_increment_schedule(uuid)
  to auctionpro_app, auctionpro_migrator;
