create table bidder_profiles (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  user_id uuid not null references users(id),

  first_name text not null,
  last_name text not null,
  email citext not null,
  phone text,
  country text,
  address jsonb,

  status text not null default 'active',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, user_id),

  constraint bidder_profiles_first_name_chk
    check (btrim(first_name) <> ''),

  constraint bidder_profiles_last_name_chk
    check (btrim(last_name) <> ''),

  constraint bidder_profiles_email_chk
    check (btrim(email::text) <> ''),

  constraint bidder_profiles_status_chk
    check (status in ('active', 'suspended', 'closed'))
);

create index bidder_profiles_user_idx
  on bidder_profiles (user_id);

create index bidder_profiles_tenant_status_idx
  on bidder_profiles (tenant_id, status);

alter table bidder_profiles enable row level security;
alter table bidder_profiles force row level security;

create policy bidder_profiles_tenant_isolation
  on bidder_profiles
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy bidder_profiles_migrator_tenant_isolation
  on bidder_profiles
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert on bidder_profiles to auctionpro_app;

create table auction_registrations (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  bidder_profile_id uuid not null,
  user_id uuid not null references users(id),

  registration_status text not null default 'pending',
  accepted_terms_at timestamptz,

  proof_status text not null default 'not_required',
  deposit_status text not null default 'not_required',

  verified_deposit_amount numeric(12,2),
  verified_deposit_currency char(3),

  max_winning_lot_limit integer,
  is_limit_unlimited boolean not null default false,

  current_leading_lot_count integer not null default 0,
  sold_lot_count integer not null default 0,
  total_winning_lot_count integer not null default 0,

  manual_blocked boolean not null default false,
  manual_block_reason text,
  manual_blocked_at timestamptz,
  manual_blocked_by_user_id uuid references users(id),

  readiness_status text not null default 'awaiting_review',
  readiness_blockers text[] not null default '{}',

  staff_notes text,
  reviewed_by_user_id uuid references users(id),
  reviewed_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, auction_id, id),
  unique (tenant_id, auction_id, bidder_profile_id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  constraint auction_registrations_status_chk
    check (
      registration_status in (
        'pending',
        'awaiting_deposit',
        'awaiting_review',
        'approved',
        'blocked',
        'rejected'
      )
    ),

  constraint auction_registrations_proof_status_chk
    check (
      proof_status in (
        'not_required',
        'requested',
        'uploaded',
        'pending_review',
        'verified',
        'rejected',
        'resubmission_requested',
        'superseded'
      )
    ),

  constraint auction_registrations_deposit_status_chk
    check (
      deposit_status in (
        'not_required',
        'missing',
        'proof_uploaded',
        'pending_review',
        'verified',
        'rejected',
        'resubmission_requested'
      )
    ),

  constraint auction_registrations_deposit_amount_chk
    check (verified_deposit_amount is null or verified_deposit_amount >= 0),

  constraint auction_registrations_deposit_currency_chk
    check (verified_deposit_currency is null or verified_deposit_currency ~ '^[A-Z]{3}$'),

  constraint auction_registrations_readiness_chk
    check (
      readiness_status in (
        'ready',
        'awaiting_deposit',
        'awaiting_review',
        'blocked',
        'rejected',
        'limit_reached',
        'account_issue'
      )
    ),

  constraint auction_registrations_limit_chk
    check (max_winning_lot_limit is null or max_winning_lot_limit >= 0),

  constraint auction_registrations_counts_chk
    check (
      current_leading_lot_count >= 0
      and sold_lot_count >= 0
      and total_winning_lot_count = current_leading_lot_count + sold_lot_count
    ),

  constraint auction_registrations_manual_block_chk
    check (
      manual_blocked
      or (
        manual_block_reason is null
        and manual_blocked_at is null
        and manual_blocked_by_user_id is null
      )
    )
);

create index registrations_auction_status_idx
  on auction_registrations (tenant_id, auction_id, registration_status);

create index registrations_readiness_idx
  on auction_registrations (tenant_id, auction_id, readiness_status);

create index registrations_bidder_idx
  on auction_registrations (tenant_id, bidder_profile_id);

create index registrations_user_idx
  on auction_registrations (user_id);

alter table auction_registrations enable row level security;
alter table auction_registrations force row level security;

create policy auction_registrations_tenant_isolation
  on auction_registrations
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auction_registrations_migrator_tenant_isolation
  on auction_registrations
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert on auction_registrations to auctionpro_app;

alter table lots
  add constraint lots_current_leading_registration_fk
  foreign key (tenant_id, auction_id, current_leading_auction_registration_id)
  references auction_registrations(tenant_id, auction_id, id),

  add constraint lots_final_winner_registration_fk
  foreign key (tenant_id, auction_id, final_winner_auction_registration_id)
  references auction_registrations(tenant_id, auction_id, id),

  add constraint lots_current_leading_bidder_profile_fk
  foreign key (tenant_id, current_leading_bidder_profile_id)
  references bidder_profiles(tenant_id, id),

  add constraint lots_final_winner_bidder_profile_fk
  foreign key (tenant_id, final_winner_bidder_profile_id)
  references bidder_profiles(tenant_id, id);
