create table invoices (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  auction_id uuid not null,
  auction_registration_id uuid not null,

  invoice_number text not null,
  invoice_year integer not null,
  invoice_sequence integer not null,
  currency char(3) not null,

  auction_title_snapshot text not null,
  auction_timezone_snapshot text not null,
  settlement_contract_version smallint not null,
  currency_minor_unit_scale smallint not null,
  buyer_premium_rate numeric(7,4) not null,
  tax_rate numeric(7,4) not null,
  tax_base text not null,
  rounding_policy text not null,
  payment_terms_snapshot text not null,
  invoice_footer_snapshot text,

  subtotal numeric(12,2) not null,
  buyer_premium_total numeric(12,2) not null,
  tax_total numeric(12,2) not null,
  total numeric(12,2) not null,

  status text not null default 'draft',
  approved_at timestamptz,
  approved_by_user_id uuid references users(id),
  approval_actor_type text,
  voided_at timestamptz,
  voided_by_user_id uuid references users(id),
  void_reason text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, id),
  unique (tenant_id, invoice_number),
  unique (tenant_id, auction_id, id),
  unique (tenant_id, auction_registration_id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),
  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  constraint invoices_number_chk
    check (btrim(invoice_number) <> ''),
  constraint invoices_year_chk
    check (invoice_year between 2000 and 9999),
  constraint invoices_sequence_chk
    check (invoice_sequence >= 1),
  constraint invoices_currency_chk
    check (currency ~ '^[A-Z]{3}$'),
  constraint invoices_contract_version_chk
    check (settlement_contract_version = 1),
  constraint invoices_minor_unit_scale_chk
    check (currency_minor_unit_scale = 2),
  constraint invoices_rates_chk
    check (
      buyer_premium_rate between 0.0000 and 100.0000
      and tax_rate between 0.0000 and 100.0000
    ),
  constraint invoices_tax_base_chk
    check (tax_base in ('hammer', 'premium', 'hammer_plus_premium')),
  constraint invoices_rounding_policy_chk
    check (rounding_policy = 'per_line_half_up_2dp'),
  constraint invoices_payment_terms_chk
    check (btrim(payment_terms_snapshot) <> ''),
  constraint invoices_totals_nonnegative_chk
    check (
      subtotal >= 0
      and buyer_premium_total >= 0
      and tax_total >= 0
      and total >= 0
    ),
  constraint invoices_total_reconciliation_chk
    check (total = subtotal + buyer_premium_total + tax_total),
  constraint invoices_status_chk
    check (status in ('draft', 'approved', 'voided')),
  constraint invoices_approval_actor_chk
    check (approval_actor_type is null or approval_actor_type in ('staff_user', 'system')),
  constraint invoices_approval_state_chk
    check (
      (status = 'draft' and approved_at is null and approved_by_user_id is null and approval_actor_type is null)
      or
      (status in ('approved', 'voided') and approved_at is not null and approval_actor_type is not null)
    ),
  constraint invoices_void_state_chk
    check (
      (status <> 'voided' and voided_at is null and voided_by_user_id is null and void_reason is null)
      or
      (status = 'voided' and voided_at is not null and void_reason is not null and btrim(void_reason) <> '')
    )
);

create index invoices_tenant_created_idx
  on invoices (tenant_id, created_at desc);

create index invoices_tenant_auction_idx
  on invoices (tenant_id, auction_id, created_at desc);

create table invoice_lines (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  invoice_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,

  line_number integer not null,
  lot_number_snapshot text not null,
  lot_title_snapshot text not null,
  lot_description_snapshot text,
  currency char(3) not null,

  hammer_amount numeric(12,2) not null,
  buyer_premium_rate numeric(7,4) not null,
  buyer_premium_amount numeric(12,2) not null,
  tax_rate numeric(7,4) not null,
  tax_base text not null,
  taxable_amount numeric(12,2) not null,
  tax_amount numeric(12,2) not null,
  line_total numeric(12,2) not null,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, invoice_id, line_number),
  unique (tenant_id, invoice_id, lot_id),

  foreign key (tenant_id, auction_id, invoice_id)
    references invoices(tenant_id, auction_id, id),
  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  constraint invoice_lines_number_chk
    check (line_number >= 1),
  constraint invoice_lines_lot_number_chk
    check (btrim(lot_number_snapshot) <> ''),
  constraint invoice_lines_title_chk
    check (btrim(lot_title_snapshot) <> ''),
  constraint invoice_lines_currency_chk
    check (currency ~ '^[A-Z]{3}$'),
  constraint invoice_lines_rates_chk
    check (
      buyer_premium_rate between 0.0000 and 100.0000
      and tax_rate between 0.0000 and 100.0000
    ),
  constraint invoice_lines_tax_base_chk
    check (tax_base in ('hammer', 'premium', 'hammer_plus_premium')),
  constraint invoice_lines_amounts_nonnegative_chk
    check (
      hammer_amount >= 0
      and buyer_premium_amount >= 0
      and taxable_amount >= 0
      and tax_amount >= 0
      and line_total >= 0
    ),
  constraint invoice_lines_total_reconciliation_chk
    check (line_total = hammer_amount + buyer_premium_amount + tax_amount)
);

create index invoice_lines_tenant_invoice_idx
  on invoice_lines (tenant_id, invoice_id, line_number);

create table invoice_number_counters (
  tenant_id uuid not null references tenants(id),
  invoice_year integer not null,
  next_sequence integer not null default 1,
  updated_at timestamptz not null default now(),

  primary key (tenant_id, invoice_year),

  constraint invoice_number_counters_year_chk
    check (invoice_year between 2000 and 9999),
  constraint invoice_number_counters_sequence_chk
    check (next_sequence >= 1)
);

create index invoice_number_counters_tenant_idx
  on invoice_number_counters (tenant_id, invoice_year);

alter table email_outbox
  add column invoice_id uuid;

alter table email_outbox
  add constraint email_outbox_invoice_fk
  foreign key (tenant_id, invoice_id)
  references invoices(tenant_id, id);

alter table email_outbox
  add constraint email_outbox_invoice_auction_chk
  check (invoice_id is null or auction_id is not null);

create index email_outbox_tenant_invoice_idx
  on email_outbox (tenant_id, invoice_id)
  where invoice_id is not null;

alter table invoices enable row level security;
alter table invoices force row level security;

alter table invoice_lines enable row level security;
alter table invoice_lines force row level security;

alter table invoice_number_counters enable row level security;
alter table invoice_number_counters force row level security;

create policy invoices_app_tenant_select
  on invoices
  for select
  to auctionpro_app
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy invoices_migrator_tenant_isolation
  on invoices
  for all
  to auctionpro_migrator
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy invoices_system_function_isolation
  on invoices
  for all
  to auctionpro_system_functions
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy invoice_lines_app_tenant_select
  on invoice_lines
  for select
  to auctionpro_app
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy invoice_lines_migrator_tenant_isolation
  on invoice_lines
  for all
  to auctionpro_migrator
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy invoice_lines_system_function_isolation
  on invoice_lines
  for all
  to auctionpro_system_functions
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy invoice_number_counters_migrator_tenant_isolation
  on invoice_number_counters
  for all
  to auctionpro_migrator
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

create policy invoice_number_counters_system_function_isolation
  on invoice_number_counters
  for all
  to auctionpro_system_functions
  using (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

grant select on invoices, invoice_lines to auctionpro_app;
grant usage on schema public to auctionpro_system_functions;
grant select, insert, update on invoices to auctionpro_system_functions;
grant select, insert on invoice_lines to auctionpro_system_functions;
grant select, insert, update on invoice_number_counters to auctionpro_system_functions;

create or replace function prevent_invoice_immutable_mutation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'invoice history is immutable' using errcode = 'P0001';
  end if;

  if new.tenant_id is distinct from old.tenant_id
     or new.id is distinct from old.id
     or new.auction_id is distinct from old.auction_id
     or new.auction_registration_id is distinct from old.auction_registration_id
     or new.invoice_number is distinct from old.invoice_number
     or new.invoice_year is distinct from old.invoice_year
     or new.invoice_sequence is distinct from old.invoice_sequence
     or new.currency is distinct from old.currency
     or new.auction_title_snapshot is distinct from old.auction_title_snapshot
     or new.auction_timezone_snapshot is distinct from old.auction_timezone_snapshot
     or new.settlement_contract_version is distinct from old.settlement_contract_version
     or new.currency_minor_unit_scale is distinct from old.currency_minor_unit_scale
     or new.buyer_premium_rate is distinct from old.buyer_premium_rate
     or new.tax_rate is distinct from old.tax_rate
     or new.tax_base is distinct from old.tax_base
     or new.rounding_policy is distinct from old.rounding_policy
     or new.payment_terms_snapshot is distinct from old.payment_terms_snapshot
     or new.invoice_footer_snapshot is distinct from old.invoice_footer_snapshot
     or new.subtotal is distinct from old.subtotal
     or new.buyer_premium_total is distinct from old.buyer_premium_total
     or new.tax_total is distinct from old.tax_total
     or new.total is distinct from old.total
     or new.created_at is distinct from old.created_at
  then
    raise exception 'invoice financial content is immutable' using errcode = 'P0001';
  end if;

  if old.status = 'draft' and new.status not in ('draft', 'approved') then
    raise exception 'draft invoice can only be approved' using errcode = 'P0001';
  end if;

  if old.status = 'approved' and new.status not in ('approved', 'voided') then
    raise exception 'approved invoice can only be voided' using errcode = 'P0001';
  end if;

  if old.status = 'voided' and new.status <> 'voided' then
    raise exception 'voided invoice cannot be reopened' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace function prevent_invoice_line_mutation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'invoice lines are immutable' using errcode = 'P0001';
end;
$$;

create trigger invoices_immutable_content
before update or delete on invoices
for each row execute function prevent_invoice_immutable_mutation();

create trigger invoice_lines_immutable
before update or delete on invoice_lines
for each row execute function prevent_invoice_line_mutation();

revoke all on function prevent_invoice_immutable_mutation() from public;
revoke all on function prevent_invoice_line_mutation() from public;

