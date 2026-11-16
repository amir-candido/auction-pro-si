alter table tenants
  add column public_display_name text,
  add column public_brand_color text,
  add column public_accent_color text,
  add constraint tenants_public_display_name_chk
    check (public_display_name is null or btrim(public_display_name) <> ''),
  add constraint tenants_public_brand_color_chk
    check (public_brand_color is null or public_brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  add constraint tenants_public_accent_color_chk
    check (public_accent_color is null or public_accent_color ~ '^#[0-9A-Fa-f]{6}$');

create table tenant_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  hostname citext not null,
  domain_type text not null default 'auctionpro_subdomain',
  status text not null default 'active',
  is_primary boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tenant_domains_hostname_key
    unique (hostname),

  constraint tenant_domains_tenant_hostname_key
    unique (tenant_id, hostname),

  constraint tenant_domains_domain_type_chk
    check (domain_type in ('auctionpro_subdomain')),

  constraint tenant_domains_status_chk
    check (status in ('active', 'disabled')),

  constraint tenant_domains_hostname_chk
    check (
      hostname::text = lower(btrim(hostname::text))
      and length(hostname::text) <= 253
      and hostname::text ~ '^[a-z0-9][a-z0-9.-]*[a-z0-9]$'
      and hostname::text !~ '\\.\\.'
    ),

  constraint tenant_domains_reserved_hostname_chk
    check (
      split_part(hostname::text, '.', 1)
      not in ('app', 'admin', 'api', 'www', 'support', 'billing', 'status', 'static', 'assets')
    )
);

create index tenant_domains_tenant_idx
  on tenant_domains (tenant_id, status);

alter table tenant_domains enable row level security;

create policy tenant_domains_no_direct_app_rows
  on tenant_domains
  for all
  to auctionpro_app
  using (false)
  with check (false);

create or replace function resolve_public_tenant_by_host(hostname_input text)
returns table (
  tenant_id uuid,
  tenant_slug text,
  company_name text,
  public_display_name text,
  public_brand_color text,
  public_accent_color text,
  hostname text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    t.id,
    t.slug,
    t.company_name,
    coalesce(t.public_display_name, t.company_name),
    t.public_brand_color,
    t.public_accent_color,
    td.hostname::text
  from tenant_domains td
  join tenants t on t.id = td.tenant_id
  where td.hostname = lower(btrim(hostname_input))::citext
    and td.status = 'active'
    and t.status = 'active'
  limit 1
$$;

revoke all on tenant_domains from auctionpro_app;
revoke all on function resolve_public_tenant_by_host(text) from public;
grant execute on function resolve_public_tenant_by_host(text) to auctionpro_app;
