insert into tenants (slug, company_name, status, public_display_name, public_brand_color, public_accent_color)
values
  ('tenant-a', 'Tenant A Auctioneers', 'active', 'Tenant A Auctioneers', '#1F6FEB', '#2DA44E'),
  ('tenant-b', 'Tenant B Auctioneers', 'active', 'Tenant B Auctioneers', '#8250DF', '#BF8700')
on conflict (slug) do update
set
  company_name = excluded.company_name,
  status = excluded.status,
  public_display_name = excluded.public_display_name,
  public_brand_color = excluded.public_brand_color,
  public_accent_color = excluded.public_accent_color,
  updated_at = now();

insert into tenant_domains (tenant_id, hostname, domain_type, status, is_primary)
select id, slug || '.auction-pro.test', 'auctionpro_subdomain', 'active', true
from tenants
where slug in ('tenant-a', 'tenant-b')
on conflict (hostname) do update
set
  tenant_id = excluded.tenant_id,
  domain_type = excluded.domain_type,
  status = excluded.status,
  is_primary = excluded.is_primary,
  updated_at = now();
