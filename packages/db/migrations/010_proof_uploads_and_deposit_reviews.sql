create table proof_uploads (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  auction_registration_id uuid not null,
  bidder_profile_id uuid not null,

  s3_bucket text not null,
  s3_object_key text not null,
  original_filename text,
  mime_type text,
  file_size_bytes bigint,
  checksum_sha256 text,

  status text not null default 'uploaded',

  uploaded_by_user_id uuid references users(id),
  uploaded_at timestamptz not null default now(),

  superseded_by_proof_upload_id uuid,
  superseded_at timestamptz,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, auction_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, superseded_by_proof_upload_id)
    references proof_uploads(tenant_id, auction_id, id),

  constraint proof_uploads_bucket_chk
    check (btrim(s3_bucket) <> ''),

  constraint proof_uploads_object_key_chk
    check (btrim(s3_object_key) <> ''),

  constraint proof_uploads_status_chk
    check (
      status in (
        'uploaded',
        'pending_review',
        'verified',
        'rejected',
        'resubmission_requested',
        'superseded'
      )
    ),

  constraint proof_uploads_size_chk
    check (file_size_bytes is null or file_size_bytes >= 0),

  constraint proof_uploads_checksum_chk
    check (checksum_sha256 is null or checksum_sha256 ~ '^[a-f0-9]{64}$'),

  constraint proof_uploads_superseded_chk
    check (
      (
        status = 'superseded'
        and superseded_by_proof_upload_id is not null
        and superseded_at is not null
      )
      or (
        status <> 'superseded'
        and superseded_by_proof_upload_id is null
        and superseded_at is null
      )
    )
);

create index proof_uploads_registration_idx
  on proof_uploads (tenant_id, auction_registration_id, uploaded_at desc);

create index proof_uploads_review_idx
  on proof_uploads (tenant_id, auction_id, status, uploaded_at);

create index proof_uploads_bidder_idx
  on proof_uploads (tenant_id, bidder_profile_id, uploaded_at desc);

alter table proof_uploads enable row level security;
alter table proof_uploads force row level security;

create policy proof_uploads_app_select
  on proof_uploads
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
          where ar.tenant_id = proof_uploads.tenant_id
            and ar.auction_id = proof_uploads.auction_id
            and ar.id = proof_uploads.auction_registration_id
            and ar.bidder_profile_id = proof_uploads.bidder_profile_id
            and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
        )
      )
      or (
        current_setting('app.current_actor_type', true) = 'staff_user'
        and exists (
          select 1
          from staff_memberships sm
          where sm.tenant_id = proof_uploads.tenant_id
            and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
            and sm.status = 'active'
        )
      )
    )
  );

create policy proof_uploads_app_insert
  on proof_uploads
  for insert
  to auctionpro_app
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'bidder'
    and uploaded_by_user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    and exists (
      select 1
      from auction_registrations ar
      where ar.tenant_id = proof_uploads.tenant_id
        and ar.auction_id = proof_uploads.auction_id
        and ar.id = proof_uploads.auction_registration_id
        and ar.bidder_profile_id = proof_uploads.bidder_profile_id
        and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    )
  );

create policy proof_uploads_app_update
  on proof_uploads
  for update
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and (
      (
        current_setting('app.current_actor_type', true) = 'bidder'
        and exists (
          select 1
          from auction_registrations ar
          where ar.tenant_id = proof_uploads.tenant_id
            and ar.auction_id = proof_uploads.auction_id
            and ar.id = proof_uploads.auction_registration_id
            and ar.bidder_profile_id = proof_uploads.bidder_profile_id
            and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
        )
      )
      or (
        current_setting('app.current_actor_type', true) = 'staff_user'
        and exists (
          select 1
          from staff_memberships sm
          where sm.tenant_id = proof_uploads.tenant_id
            and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
            and sm.status = 'active'
        )
      )
    )
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and (
      (
        current_setting('app.current_actor_type', true) = 'bidder'
        and exists (
          select 1
          from auction_registrations ar
          where ar.tenant_id = proof_uploads.tenant_id
            and ar.auction_id = proof_uploads.auction_id
            and ar.id = proof_uploads.auction_registration_id
            and ar.bidder_profile_id = proof_uploads.bidder_profile_id
            and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
        )
      )
      or (
        current_setting('app.current_actor_type', true) = 'staff_user'
        and exists (
          select 1
          from staff_memberships sm
          where sm.tenant_id = proof_uploads.tenant_id
            and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
            and sm.status = 'active'
        )
      )
    )
  );

create policy proof_uploads_migrator_tenant_isolation
  on proof_uploads
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert, update on proof_uploads to auctionpro_app;

create table deposit_reviews (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  auction_registration_id uuid not null,
  bidder_profile_id uuid not null,
  proof_upload_id uuid,

  decision text not null,
  verified_amount numeric(12,2),
  verified_currency char(3),
  payment_reference text,
  payment_date date,
  review_notes text,

  reviewed_by_user_id uuid not null references users(id),
  reviewed_at timestamptz not null default now(),

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, proof_upload_id)
    references proof_uploads(tenant_id, auction_id, id),

  constraint deposit_reviews_decision_chk
    check (decision in ('verified', 'rejected', 'resubmission_requested')),

  constraint deposit_reviews_verified_amount_chk
    check (verified_amount is null or verified_amount >= 0),

  constraint deposit_reviews_verified_currency_chk
    check (verified_currency is null or verified_currency ~ '^[A-Z]{3}$'),

  constraint deposit_reviews_verified_fields_chk
    check (
      decision <> 'verified'
      or (
        verified_amount is not null
        and verified_currency is not null
      )
    ),

  constraint deposit_reviews_unverified_fields_chk
    check (
      decision = 'verified'
      or (
        verified_amount is null
        and verified_currency is null
      )
    )
);

create index deposit_reviews_registration_idx
  on deposit_reviews (tenant_id, auction_registration_id, reviewed_at desc);

create index deposit_reviews_proof_upload_idx
  on deposit_reviews (tenant_id, auction_id, proof_upload_id)
  where proof_upload_id is not null;

alter table deposit_reviews enable row level security;
alter table deposit_reviews force row level security;

create policy deposit_reviews_app_select
  on deposit_reviews
  for select
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'staff_user'
    and exists (
      select 1
      from staff_memberships sm
      where sm.tenant_id = deposit_reviews.tenant_id
        and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
        and sm.status = 'active'
    )
  );

create policy deposit_reviews_app_insert
  on deposit_reviews
  for insert
  to auctionpro_app
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'staff_user'
    and reviewed_by_user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    and exists (
      select 1
      from staff_memberships sm
      where sm.tenant_id = deposit_reviews.tenant_id
        and sm.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
        and sm.status = 'active'
    )
  );

create policy deposit_reviews_migrator_tenant_isolation
  on deposit_reviews
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert on deposit_reviews to auctionpro_app;

grant update (
  proof_status,
  deposit_status,
  verified_deposit_amount,
  verified_deposit_currency,
  reviewed_by_user_id,
  reviewed_at,
  updated_at
) on auction_registrations to auctionpro_app;
