create table tenant_settlement_defaults (
  tenant_id uuid primary key references tenants(id),

  settlement_contract_version smallint not null default 1,
  buyer_premium_rate numeric(7,4),
  tax_rate numeric(7,4),
  tax_base text,
  rounding_policy text not null default 'per_line_half_up_2dp',
  invoice_approval_mode text,
  payment_terms text,
  invoice_footer text,

  revision bigint not null default 1,

  created_by_user_id uuid references users(id),
  updated_by_user_id uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tenant_settlement_defaults_contract_version_chk
    check (settlement_contract_version = 1),

  constraint tenant_settlement_defaults_buyer_premium_rate_chk
    check (buyer_premium_rate is null or buyer_premium_rate between 0.0000 and 100.0000),

  constraint tenant_settlement_defaults_tax_rate_chk
    check (tax_rate is null or tax_rate between 0.0000 and 100.0000),

  constraint tenant_settlement_defaults_tax_base_chk
    check (tax_base is null or tax_base in ('hammer', 'premium', 'hammer_plus_premium')),

  constraint tenant_settlement_defaults_tax_rate_base_chk
    check ((tax_rate is null) = (tax_base is null)),

  constraint tenant_settlement_defaults_rounding_policy_chk
    check (rounding_policy = 'per_line_half_up_2dp'),

  constraint tenant_settlement_defaults_invoice_approval_mode_chk
    check (
      invoice_approval_mode is null
      or invoice_approval_mode in ('approval_required', 'automatic')
    ),

  constraint tenant_settlement_defaults_payment_terms_chk
    check (
      payment_terms is null
      or (char_length(payment_terms) <= 4000 and btrim(payment_terms) <> '')
    ),

  constraint tenant_settlement_defaults_invoice_footer_chk
    check (invoice_footer is null or char_length(invoice_footer) <= 4000),

  constraint tenant_settlement_defaults_revision_chk
    check (revision >= 1)
);

alter table tenant_settlement_defaults enable row level security;
alter table tenant_settlement_defaults force row level security;

create policy tenant_settlement_defaults_app_tenant_isolation
  on tenant_settlement_defaults
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy tenant_settlement_defaults_migrator_tenant_isolation
  on tenant_settlement_defaults
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert, update on tenant_settlement_defaults to auctionpro_app;
