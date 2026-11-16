create extension if not exists citext;

create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  first_name text,
  last_name text,
  phone text,
  status text not null default 'active',
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint users_status_chk
    check (status in ('active', 'suspended', 'closed'))
);

create table auth_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  provider text not null default 'cognito',
  cognito_user_pool_id text not null,
  cognito_sub text not null,
  identity_kind text not null,
  email_at_provider citext,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,

  constraint auth_identities_provider_chk
    check (provider in ('cognito')),

  constraint auth_identities_kind_chk
    check (identity_kind in ('bidder', 'staff', 'platform_admin'))
);

create unique index auth_identities_provider_subject_idx
  on auth_identities (provider, cognito_user_pool_id, cognito_sub);

create table staff_memberships (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  user_id uuid not null references users(id),
  role text not null,
  status text not null default 'invited',
  invited_by_user_id uuid references users(id),
  invited_at timestamptz,
  accepted_at timestamptz,
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, user_id),

  constraint staff_memberships_role_chk
    check (role in ('account_owner', 'auction_manager', 'finance_staff', 'support_operator')),

  constraint staff_memberships_status_chk
    check (status in ('invited', 'active', 'disabled', 'removed'))
);

create index staff_memberships_user_idx
  on staff_memberships (user_id, status);

create index staff_memberships_tenant_role_idx
  on staff_memberships (tenant_id, role, status);

alter table staff_memberships enable row level security;
alter table staff_memberships force row level security;

create policy staff_memberships_tenant_isolation
  on staff_memberships
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select on users to auctionpro_app;
grant select on auth_identities to auctionpro_app;
grant select on staff_memberships to auctionpro_app;
