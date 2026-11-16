create table bids (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,
  bidder_profile_id uuid not null,
  auction_registration_id uuid not null,
  bidder_user_id uuid not null references users(id),

  amount numeric(12,2) not null,
  currency char(3) not null,

  previous_bid_amount numeric(12,2),
  resulting_bid_amount numeric(12,2) not null,

  previous_leading_auction_registration_id uuid,
  resulting_leading_auction_registration_id uuid not null,

  idempotency_key text not null,
  request_id text,

  submitted_at timestamptz not null default now(),
  accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  foreign key (tenant_id, auction_id, resulting_leading_auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  foreign key (tenant_id, auction_id, previous_leading_auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  constraint bids_amount_chk
    check (
      amount > 0
      and resulting_bid_amount > 0
      and (previous_bid_amount is null or previous_bid_amount >= 0)
    ),

  constraint bids_currency_chk
    check (currency ~ '^[A-Z]{3}$'),

  constraint bids_idempotency_key_chk
    check (btrim(idempotency_key) <> '')
);

create unique index bids_idempotency_idx
  on bids (tenant_id, auction_id, lot_id, auction_registration_id, idempotency_key);

create index bids_lot_time_idx
  on bids (tenant_id, lot_id, accepted_at desc);

create index bids_registration_time_idx
  on bids (tenant_id, auction_registration_id, accepted_at desc);

alter table bids enable row level security;
alter table bids force row level security;

create policy bids_app_select
  on bids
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
          where sm.tenant_id = bids.tenant_id
            and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
            and sm.status = 'active'
        )
      )
    )
  );

create policy bids_app_insert
  on bids
  for insert
  to auctionpro_app
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'bidder'
    and bidder_user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    and auction_registration_id = resulting_leading_auction_registration_id
    and exists (
      select 1
      from auction_registrations ar
      where ar.tenant_id = bids.tenant_id
        and ar.auction_id = bids.auction_id
        and ar.id = bids.auction_registration_id
        and ar.bidder_profile_id = bids.bidder_profile_id
        and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    )
  );

create policy bids_migrator_tenant_isolation
  on bids
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select on bids to auctionpro_app;
grant insert (
  tenant_id,
  auction_id,
  lot_id,
  bidder_profile_id,
  auction_registration_id,
  bidder_user_id,
  amount,
  currency,
  previous_bid_amount,
  resulting_bid_amount,
  previous_leading_auction_registration_id,
  resulting_leading_auction_registration_id,
  idempotency_key,
  request_id
) on bids to auctionpro_app;

create table bid_attempts (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,
  bidder_profile_id uuid,
  auction_registration_id uuid,
  bidder_user_id uuid references users(id),

  attempted_amount numeric(12,2),
  currency char(3),
  status text not null,
  rejection_reason text,
  idempotency_key text,
  request_metadata jsonb,
  request_id text,

  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  constraint bid_attempts_status_chk
    check (status in ('rejected', 'duplicate', 'system_error')),

  constraint bid_attempts_amount_chk
    check (attempted_amount is null or attempted_amount > 0),

  constraint bid_attempts_currency_chk
    check (currency is null or currency ~ '^[A-Z]{3}$')
);

create index bid_attempts_lot_time_idx
  on bid_attempts (tenant_id, lot_id, submitted_at desc);

create index bid_attempts_registration_time_idx
  on bid_attempts (tenant_id, auction_registration_id, submitted_at desc)
  where auction_registration_id is not null;

alter table bid_attempts enable row level security;
alter table bid_attempts force row level security;

create policy bid_attempts_app_select
  on bid_attempts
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
          where sm.tenant_id = bid_attempts.tenant_id
            and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
            and sm.status = 'active'
        )
      )
    )
  );

create policy bid_attempts_migrator_tenant_isolation
  on bid_attempts
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select on bid_attempts to auctionpro_app;

create table bid_idempotency_keys (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,
  auction_registration_id uuid not null,
  idempotency_key text not null,

  bid_id uuid,
  bid_attempt_id uuid,
  result_status text not null,
  response_payload jsonb not null,

  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  foreign key (tenant_id, bid_id)
    references bids(tenant_id, id),

  foreign key (tenant_id, bid_attempt_id)
    references bid_attempts(tenant_id, id),

  constraint bid_idempotency_key_chk
    check (btrim(idempotency_key) <> ''),

  constraint bid_idempotency_result_chk
    check (result_status in ('accepted', 'rejected', 'duplicate', 'system_error')),

  constraint bid_idempotency_expiry_chk
    check (expires_at > created_at),

  constraint bid_idempotency_completed_chk
    check (completed_at is null or completed_at >= created_at)
);

create unique index bid_idempotency_keys_unique_idx
  on bid_idempotency_keys (tenant_id, auction_id, lot_id, auction_registration_id, idempotency_key);

alter table bid_idempotency_keys enable row level security;
alter table bid_idempotency_keys force row level security;

create policy bid_idempotency_keys_app_select
  on bid_idempotency_keys
  for select
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and (
      (
        current_setting('app.current_actor_type', true) = 'bidder'
        and exists (
          select 1
          from auction_registrations ar
          where ar.tenant_id = bid_idempotency_keys.tenant_id
            and ar.auction_id = bid_idempotency_keys.auction_id
            and ar.id = bid_idempotency_keys.auction_registration_id
            and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
        )
      )
      or (
        current_setting('app.current_actor_type', true) = 'staff_user'
        and exists (
          select 1
          from staff_memberships sm
          where sm.tenant_id = bid_idempotency_keys.tenant_id
            and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
            and sm.status = 'active'
        )
      )
    )
  );

create policy bid_idempotency_keys_migrator_tenant_isolation
  on bid_idempotency_keys
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select on bid_idempotency_keys to auctionpro_app;
