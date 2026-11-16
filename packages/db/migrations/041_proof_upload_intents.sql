create table proof_upload_intents (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  auction_registration_id uuid not null,
  bidder_profile_id uuid not null,
  proof_upload_reference uuid not null,
  s3_bucket text not null,
  s3_object_key text not null,
  original_filename text not null,
  mime_type text not null,
  file_size_bytes bigint not null,
  checksum_sha256 text not null,
  expires_at timestamptz not null,
  status text not null default 'pending_upload',
  proof_upload_id uuid,
  completed_at timestamptz,
  created_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, proof_upload_reference),
  unique (tenant_id, auction_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),
  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),
  foreign key (tenant_id, auction_id, proof_upload_id)
    references proof_uploads(tenant_id, auction_id, id),

  constraint proof_upload_intents_bucket_chk
    check (btrim(s3_bucket) <> ''),
  constraint proof_upload_intents_object_key_chk
    check (btrim(s3_object_key) <> ''),
  constraint proof_upload_intents_size_chk
    check (file_size_bytes > 0),
  constraint proof_upload_intents_checksum_chk
    check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint proof_upload_intents_expiry_chk
    check (expires_at > created_at),
  constraint proof_upload_intents_state_chk
    check (
      (status = 'pending_upload' and proof_upload_id is null and completed_at is null)
      or (status = 'completed' and proof_upload_id is not null and completed_at is not null)
      or (status = 'expired' and proof_upload_id is null and completed_at is null)
    )
);

create index proof_upload_intents_registration_idx
  on proof_upload_intents (tenant_id, auction_registration_id, created_at desc);

alter table proof_upload_intents enable row level security;
alter table proof_upload_intents force row level security;

create policy proof_upload_intents_app_select
  on proof_upload_intents
  for select
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'bidder'
    and exists (
      select 1
      from auction_registrations ar
      where ar.tenant_id = proof_upload_intents.tenant_id
        and ar.auction_id = proof_upload_intents.auction_id
        and ar.id = proof_upload_intents.auction_registration_id
        and ar.bidder_profile_id = proof_upload_intents.bidder_profile_id
        and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    )
  );

create policy proof_upload_intents_app_insert
  on proof_upload_intents
  for insert
  to auctionpro_app
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'bidder'
    and exists (
      select 1
      from auction_registrations ar
      where ar.tenant_id = proof_upload_intents.tenant_id
        and ar.auction_id = proof_upload_intents.auction_id
        and ar.id = proof_upload_intents.auction_registration_id
        and ar.bidder_profile_id = proof_upload_intents.bidder_profile_id
        and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    )
  );

create policy proof_upload_intents_app_update
  on proof_upload_intents
  for update
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'bidder'
    and exists (
      select 1
      from auction_registrations ar
      where ar.tenant_id = proof_upload_intents.tenant_id
        and ar.auction_id = proof_upload_intents.auction_id
        and ar.id = proof_upload_intents.auction_registration_id
        and ar.bidder_profile_id = proof_upload_intents.bidder_profile_id
        and ar.user_id = nullif(current_setting('app.current_actor_user_id', true), '')::uuid
    )
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    and current_setting('app.current_actor_type', true) = 'bidder'
  );

create policy proof_upload_intents_migrator_tenant_isolation
  on proof_upload_intents
  for all
  to auctionpro_migrator
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

grant select, insert, update on proof_upload_intents to auctionpro_app;
