create table auctions (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),

  title text not null,
  description text,
  timezone text not null,
  currency char(3) not null default 'CAD',

  preview_starts_at timestamptz,
  bidding_opens_at timestamptz not null,
  bidding_closes_at timestamptz not null,

  status text not null default 'draft',

  deposit_required boolean not null default false,
  deposit_instructions text,
  payment_instructions text,
  pickup_instructions text,
  shipping_notes text,
  terms_and_conditions text,

  soft_close_enabled boolean not null default true,
  soft_close_trigger_seconds integer not null default 120,
  soft_close_extension_seconds integer not null default 120,
  soft_close_max_extensions integer,

  published_at timestamptz,
  closed_at timestamptz,
  archived_at timestamptz,

  created_by_user_id uuid references users(id),
  updated_by_user_id uuid references users(id),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, id),

  constraint auctions_title_chk
    check (btrim(title) <> ''),

  constraint auctions_timezone_chk
    check (btrim(timezone) <> ''),

  constraint auctions_currency_chk
    check (currency ~ '^[A-Z]{3}$'),

  constraint auctions_status_chk
    check (status in ('draft', 'published', 'open', 'closing', 'closed', 'archived')),

  constraint auctions_time_chk
    check (bidding_closes_at > bidding_opens_at),

  constraint auctions_soft_close_chk
    check (
      soft_close_trigger_seconds >= 0
      and soft_close_extension_seconds >= 0
      and (soft_close_max_extensions is null or soft_close_max_extensions >= 0)
    )
);

create index auctions_tenant_status_idx
  on auctions (tenant_id, status);

create index auctions_tenant_dates_idx
  on auctions (tenant_id, bidding_opens_at, bidding_closes_at);

alter table auctions enable row level security;
alter table auctions force row level security;

create policy auctions_tenant_isolation
  on auctions
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auctions_migrator_tenant_isolation
  on auctions
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert on auctions to auctionpro_app;

create table lots (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,

  lot_number text not null,
  title text not null,
  description text,
  category text,

  opening_bid_amount numeric(12,2) not null,
  minimum_bid_increment numeric(12,2) not null,

  current_bid_amount numeric(12,2),
  current_leading_bidder_profile_id uuid,
  current_leading_auction_registration_id uuid,
  bid_count integer not null default 0,

  scheduled_close_at timestamptz not null,
  effective_close_at timestamptz not null,
  soft_close_extension_count integer not null default 0,

  status text not null default 'draft',

  final_winner_bidder_profile_id uuid,
  final_winner_auction_registration_id uuid,
  final_sale_amount numeric(12,2),
  finalized_at timestamptz,

  withdrawn_reason text,
  passed_reason text,

  created_by_user_id uuid references users(id),
  updated_by_user_id uuid references users(id),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, auction_id, id),
  unique (tenant_id, auction_id, lot_number),

  foreign key (tenant_id, auction_id)
    references auctions (tenant_id, id),

  constraint lots_lot_number_chk
    check (btrim(lot_number) <> ''),

  constraint lots_title_chk
    check (btrim(title) <> ''),

  constraint lots_status_chk
    check (status in ('draft', 'published', 'open', 'sold', 'passed', 'withdrawn', 'archived')),

  constraint lots_amount_chk
    check (
      opening_bid_amount >= 0
      and minimum_bid_increment > 0
      and (current_bid_amount is null or current_bid_amount >= opening_bid_amount)
      and (final_sale_amount is null or final_sale_amount >= 0)
    ),

  constraint lots_close_chk
    check (effective_close_at >= scheduled_close_at),

  constraint lots_bid_count_chk
    check (
      bid_count >= 0
      and soft_close_extension_count >= 0
    )
);

create index lots_auction_status_idx
  on lots (tenant_id, auction_id, status);

create index lots_due_close_idx
  on lots (tenant_id, status, effective_close_at)
  where status = 'open';

create index lots_current_leader_idx
  on lots (tenant_id, auction_id, current_leading_auction_registration_id)
  where current_leading_auction_registration_id is not null;

alter table lots enable row level security;
alter table lots force row level security;

create policy lots_tenant_isolation
  on lots
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy lots_migrator_tenant_isolation
  on lots
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert on lots to auctionpro_app;

create table audit_events (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),

  auction_id uuid,
  lot_id uuid,
  bidder_profile_id uuid,
  auction_registration_id uuid,

  actor_type text not null,
  actor_user_id uuid references users(id),
  actor_label text,

  action text not null,
  before_state jsonb,
  after_state jsonb,
  reason text,
  metadata jsonb,

  request_id text,
  ip_address inet,
  user_agent text,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id)
    references auctions (tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots (tenant_id, auction_id, id),

  constraint audit_events_lot_requires_auction_chk
    check (lot_id is null or auction_id is not null),

  constraint audit_events_actor_type_chk
    check (actor_type in ('bidder', 'staff_user', 'system', 'support_operator')),

  constraint audit_events_action_chk
    check (btrim(action) <> '')
);

create index audit_events_tenant_time_idx
  on audit_events (tenant_id, created_at desc);

create index audit_events_auction_time_idx
  on audit_events (tenant_id, auction_id, created_at desc);

create index audit_events_lot_time_idx
  on audit_events (tenant_id, lot_id, created_at desc);

create index audit_events_bidder_time_idx
  on audit_events (tenant_id, bidder_profile_id, created_at desc);

alter table audit_events enable row level security;
alter table audit_events force row level security;

create policy audit_events_tenant_isolation
  on audit_events
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy audit_events_migrator_tenant_isolation
  on audit_events
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant insert on audit_events to auctionpro_app;
