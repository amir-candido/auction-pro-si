create table proxy_bid_maximums (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,
  bidder_profile_id uuid not null,
  auction_registration_id uuid not null,
  bidder_user_id uuid not null references users(id),

  maximum_amount numeric(12,2) not null,
  currency char(3) not null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  constraint proxy_bid_maximums_amount_chk
    check (maximum_amount > 0),

  constraint proxy_bid_maximums_currency_chk
    check (currency ~ '^[A-Z]{3}$')
);

create unique index proxy_bid_maximums_lot_registration_unique_idx
  on proxy_bid_maximums (tenant_id, auction_id, lot_id, auction_registration_id);

create index proxy_bid_maximums_lot_priority_idx
  on proxy_bid_maximums (tenant_id, lot_id, maximum_amount desc, created_at asc);

alter table proxy_bid_maximums enable row level security;
alter table proxy_bid_maximums force row level security;

create policy proxy_bid_maximums_app_select
  on proxy_bid_maximums
  for select
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and (
      (
        current_setting('app.current_actor_type', true) = 'bidder'
        and bidder_user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
      )
      or (
        current_setting('app.current_actor_type', true) = 'staff_user'
        and exists (
          select 1
          from staff_memberships sm
          where sm.tenant_id = proxy_bid_maximums.tenant_id
            and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
            and sm.status = 'active'
        )
      )
    )
  );

create policy proxy_bid_maximums_migrator_tenant_isolation
  on proxy_bid_maximums
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select on proxy_bid_maximums to auctionpro_app;
