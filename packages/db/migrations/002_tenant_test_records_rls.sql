create table tenant_test_records (
  tenant_id uuid not null references tenants(id),
  id uuid primary key default gen_random_uuid(),
  label text not null,
  created_at timestamptz not null default now()
);

create index tenant_test_records_tenant_id_created_at_idx
  on tenant_test_records (tenant_id, created_at);

alter table tenant_test_records enable row level security;
alter table tenant_test_records force row level security;

create policy tenant_test_records_tenant_isolation
  on tenant_test_records
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert, update, delete on tenant_test_records to auctionpro_app;
