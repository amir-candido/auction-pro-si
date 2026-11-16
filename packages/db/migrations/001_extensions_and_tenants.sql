create extension if not exists pgcrypto;

create table tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  company_name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tenants_status_check
    check (status in ('active', 'suspended', 'closed')),

  constraint tenants_slug_format_check
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$')
);

grant select on tenants to auctionpro_app;
