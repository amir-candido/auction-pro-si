create table auction_settlement_configurations (
  tenant_id uuid not null,
  auction_id uuid not null,

  settlement_contract_version smallint not null default 1,
  currency_minor_unit_scale smallint not null default 2,
  buyer_premium_rate numeric(7,4),
  tax_rate numeric(7,4),
  tax_base text,
  rounding_policy text not null default 'per_line_half_up_2dp',
  invoice_approval_mode text,
  payment_terms text,
  invoice_footer text,

  revision bigint not null default 1,
  frozen_at timestamptz,

  created_by_user_id uuid references users(id),
  updated_by_user_id uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, auction_id),

  foreign key (tenant_id, auction_id)
    references auctions (tenant_id, id),

  constraint auction_settlement_configurations_contract_version_chk
    check (settlement_contract_version = 1),

  constraint auction_settlement_configurations_currency_scale_chk
    check (currency_minor_unit_scale = 2),

  constraint auction_settlement_configurations_buyer_premium_rate_chk
    check (buyer_premium_rate is null or buyer_premium_rate between 0.0000 and 100.0000),

  constraint auction_settlement_configurations_tax_rate_chk
    check (tax_rate is null or tax_rate between 0.0000 and 100.0000),

  constraint auction_settlement_configurations_tax_base_chk
    check (tax_base is null or tax_base in ('hammer', 'premium', 'hammer_plus_premium')),

  constraint auction_settlement_configurations_tax_rate_base_chk
    check ((tax_rate is null) = (tax_base is null)),

  constraint auction_settlement_configurations_rounding_policy_chk
    check (rounding_policy = 'per_line_half_up_2dp'),

  constraint auction_settlement_configurations_invoice_approval_mode_chk
    check (
      invoice_approval_mode is null
      or invoice_approval_mode in ('approval_required', 'automatic')
    ),

  constraint auction_settlement_configurations_payment_terms_chk
    check (
      payment_terms is null
      or (char_length(payment_terms) <= 4000 and btrim(payment_terms) <> '')
    ),

  constraint auction_settlement_configurations_invoice_footer_chk
    check (invoice_footer is null or char_length(invoice_footer) <= 4000),

  constraint auction_settlement_configurations_revision_chk
    check (revision >= 1)
);

create index auction_settlement_configurations_tenant_revision_idx
  on auction_settlement_configurations (tenant_id, revision);

-- Existing draft auctions are the only historical records that may safely
-- receive a new settlement snapshot. Published and later states deliberately
-- remain without reconstructed financial rules.
do $$
declare
  v_auction record;
  v_default tenant_settlement_defaults%rowtype;
begin
  for v_auction in
    select a.tenant_id, a.id, a.currency, a.created_by_user_id, a.updated_by_user_id
    from auctions a
    where a.status = 'draft'
    order by a.tenant_id, a.id
  loop
    select *
    into v_default
    from tenant_settlement_defaults d
    where d.tenant_id = v_auction.tenant_id;

    perform set_config('app.current_tenant_id', v_auction.tenant_id::text, true);
    perform set_config('app.current_actor_type', 'system', true);
    perform set_config('app.current_actor_user_id', '', true);
    perform set_config(
      'app.current_request_id',
      'slice-24-settlement-configuration-backfill-' || v_auction.id::text,
      true
    );

    insert into auction_settlement_configurations (
      tenant_id,
      auction_id,
      currency_minor_unit_scale,
      buyer_premium_rate,
      tax_rate,
      tax_base,
      invoice_approval_mode,
      payment_terms,
      invoice_footer,
      created_by_user_id,
      updated_by_user_id
    )
    values (
      v_auction.tenant_id,
      v_auction.id,
      2,
      v_default.buyer_premium_rate,
      v_default.tax_rate,
      v_default.tax_base,
      v_default.invoice_approval_mode,
      v_default.payment_terms,
      v_default.invoice_footer,
      v_auction.created_by_user_id,
      v_auction.updated_by_user_id
    )
    on conflict (tenant_id, auction_id) do nothing;

    if found then
      insert into audit_events (
        tenant_id,
        auction_id,
        actor_type,
        action,
        after_state,
        metadata,
        request_id
      )
      values (
        v_auction.tenant_id,
        v_auction.id,
        'system',
        'auction.settlement_configuration_initialized',
        jsonb_build_object(
          'revision', 1,
          'buyerPremiumRate', v_default.buyer_premium_rate::text,
          'taxRate', v_default.tax_rate::text,
          'taxBase', v_default.tax_base,
          'roundingPolicy', 'per_line_half_up_2dp',
          'invoiceApprovalMode', v_default.invoice_approval_mode,
          'paymentTermsPresent', v_default.payment_terms is not null,
          'invoiceFooterPresent', v_default.invoice_footer is not null
        ),
        jsonb_build_object(
          'source', 'migration_backfill',
          'sourceRevision', v_default.revision
        ),
        current_setting('app.current_request_id', true)
      );
    end if;
  end loop;
end;
$$;

alter table auction_settlement_configurations enable row level security;
alter table auction_settlement_configurations force row level security;

create policy auction_settlement_configurations_app_tenant_isolation
  on auction_settlement_configurations
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auction_settlement_configurations_migrator_tenant_isolation
  on auction_settlement_configurations
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auction_settlement_configurations_system_function_isolation
  on auction_settlement_configurations
  for select
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auction_settlement_configurations_system_function_update
  on auction_settlement_configurations
  for update
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant select, insert, update on auction_settlement_configurations to auctionpro_app;
grant usage on schema public to auctionpro_system_functions;
grant select, update on auction_settlement_configurations to auctionpro_system_functions;

set role auctionpro_system_functions;

create or replace function settlement_configuration_readiness(p_auction_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid;
  v_auction auctions%rowtype;
  v_configuration auction_settlement_configurations%rowtype;
  v_missing text[] := array[]::text[];
begin
  v_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;

  if v_tenant_id is null then
    raise exception 'missing app.current_tenant_id' using errcode = '42501';
  end if;

  select * into v_auction
  from auctions
  where tenant_id = v_tenant_id and id = p_auction_id;

  if not found then
    raise exception 'auction not found' using errcode = 'P0002';
  end if;

  select * into v_configuration
  from auction_settlement_configurations
  where tenant_id = v_tenant_id and auction_id = p_auction_id;

  if not found then
    return jsonb_build_object(
      'isReady', false,
      'missingFields', jsonb_build_array('settlement_configuration')
    );
  end if;

  if v_auction.currency not in ('CAD', 'USD', 'EUR', 'GBP', 'AUD', 'NZD')
     or v_configuration.currency_minor_unit_scale <> 2 then
    v_missing := array_append(v_missing, 'currency');
  end if;
  if v_configuration.settlement_contract_version <> 1 then
    v_missing := array_append(v_missing, 'settlement_contract_version');
  end if;
  if v_configuration.rounding_policy <> 'per_line_half_up_2dp' then
    v_missing := array_append(v_missing, 'rounding_policy');
  end if;
  if v_configuration.buyer_premium_rate is null then
    v_missing := array_append(v_missing, 'buyer_premium_rate');
  end if;
  if v_configuration.tax_rate is null then
    v_missing := array_append(v_missing, 'tax_rate');
  end if;
  if v_configuration.tax_base is null then
    v_missing := array_append(v_missing, 'tax_base');
  end if;
  if v_configuration.invoice_approval_mode is null then
    v_missing := array_append(v_missing, 'invoice_approval_mode');
  end if;
  if v_configuration.payment_terms is null or btrim(v_configuration.payment_terms) = '' then
    v_missing := array_append(v_missing, 'payment_terms');
  end if;

  return jsonb_build_object(
    'isReady', cardinality(v_missing) = 0,
    'missingFields', to_jsonb(v_missing),
    'currencyMinorUnitScale', v_configuration.currency_minor_unit_scale
  );
end;
$$;

revoke all on function settlement_configuration_readiness(uuid) from public;
grant execute on function settlement_configuration_readiness(uuid)
  to auctionpro_app, auctionpro_system_functions;

create or replace function enforce_auction_settlement_configuration_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.revision <> 1 or new.frozen_at is not null then
      raise exception 'new settlement configuration must be an unfrozen revision one snapshot'
        using errcode = 'P0001';
    end if;
    return new;
  end if;

  if old.frozen_at is not null then
    raise exception 'settlement configuration is frozen'
      using errcode = 'P0001';
  end if;

  if new.tenant_id is distinct from old.tenant_id
     or new.auction_id is distinct from old.auction_id
     or new.settlement_contract_version is distinct from old.settlement_contract_version
     or new.currency_minor_unit_scale is distinct from old.currency_minor_unit_scale
     or new.created_by_user_id is distinct from old.created_by_user_id
     or new.created_at is distinct from old.created_at
     or (new.frozen_at is not null and new.frozen_at < old.updated_at)
  then
    raise exception 'invalid settlement configuration lifecycle transition'
      using errcode = 'P0001';
  end if;

  if new.frozen_at is not null and new.revision <> old.revision + 1 then
    raise exception 'freezing settlement configuration must advance revision once'
      using errcode = 'P0001';
  end if;

  if new.frozen_at is null and new.revision <> old.revision + 1 then
    raise exception 'updating settlement configuration must advance revision once'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function enforce_auction_settlement_configuration_lifecycle() from public;
grant execute on function enforce_auction_settlement_configuration_lifecycle()
  to auctionpro_app, auctionpro_migrator, auctionpro_system_functions;

reset role;

create trigger auction_settlement_configuration_lifecycle
before insert or update on auction_settlement_configurations
for each row
execute function enforce_auction_settlement_configuration_lifecycle();

set role auctionpro_system_functions;

create or replace function publish_auction_with_settlement_configuration(
  p_auction_id uuid,
  p_expected_revision bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid;
  v_actor_user_id uuid;
  v_auction auctions%rowtype;
  v_configuration auction_settlement_configurations%rowtype;
  v_readiness jsonb;
  v_request_id text;
begin
  v_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_actor_user_id := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
  v_request_id := nullif(current_setting('app.current_request_id', true), '');

  if v_tenant_id is null or v_actor_user_id is null
     or current_setting('app.current_actor_type', true) <> 'staff_user' then
    raise exception 'missing staff publication context' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from users u
    join staff_memberships sm on sm.user_id = u.id
    where u.id = v_actor_user_id
      and u.status = 'active'
      and sm.tenant_id = v_tenant_id
      and sm.status = 'active'
      and sm.role in ('account_owner', 'auction_manager')
  ) then
    raise exception 'staff member cannot publish auction' using errcode = '42501';
  end if;

  select * into v_auction
  from auctions
  where tenant_id = v_tenant_id and id = p_auction_id
  for update;

  if not found or v_auction.status <> 'draft' then
    raise exception 'auction is not a draft' using errcode = 'P0002';
  end if;

  select * into v_configuration
  from auction_settlement_configurations
  where tenant_id = v_tenant_id and auction_id = p_auction_id
  for update;

  if not found then
    raise exception 'settlement configuration not found' using errcode = 'P0002';
  end if;

  if v_configuration.frozen_at is not null then
    raise exception 'settlement configuration is frozen' using errcode = 'P0001';
  end if;

  if p_expected_revision is null or p_expected_revision <> v_configuration.revision then
    raise exception 'settlement configuration revision conflict' using errcode = 'P0001';
  end if;

  v_readiness := settlement_configuration_readiness(p_auction_id);
  if coalesce((v_readiness ->> 'isReady')::boolean, false) = false then
    raise exception 'settlement configuration is incomplete: %', v_readiness -> 'missingFields'
      using errcode = 'P0001';
  end if;

  update auction_settlement_configurations
  set frozen_at = now(),
      revision = revision + 1,
      updated_by_user_id = v_actor_user_id,
      updated_at = now()
  where tenant_id = v_tenant_id and auction_id = p_auction_id;

  insert into audit_events (
    tenant_id,
    auction_id,
    actor_type,
    actor_user_id,
    action,
    before_state,
    after_state,
    metadata,
    request_id
  )
  values (
    v_tenant_id,
    p_auction_id,
    'staff_user',
    v_actor_user_id,
    'auction.settlement_configuration_frozen',
    jsonb_build_object('revision', v_configuration.revision, 'frozenAt', null),
    jsonb_build_object(
      'revision', v_configuration.revision + 1,
      'frozenAt', now(),
      'buyerPremiumRate', v_configuration.buyer_premium_rate::text,
      'taxRate', v_configuration.tax_rate::text,
      'taxBase', v_configuration.tax_base,
      'roundingPolicy', v_configuration.rounding_policy,
      'invoiceApprovalMode', v_configuration.invoice_approval_mode,
      'paymentTermsPresent', v_configuration.payment_terms is not null,
      'invoiceFooterPresent', v_configuration.invoice_footer is not null
    ),
    jsonb_build_object('source', 'publication'),
    v_request_id
  );

  update auctions
  set status = 'published',
      published_at = now(),
      updated_by_user_id = v_actor_user_id,
      updated_at = now()
  where tenant_id = v_tenant_id and id = p_auction_id;

  return jsonb_build_object(
    'status', 'published',
    'auctionId', p_auction_id,
    'revision', v_configuration.revision + 1,
    'frozenAt', (select frozen_at from auction_settlement_configurations
                 where tenant_id = v_tenant_id and auction_id = p_auction_id)
  );
end;
$$;

revoke all on function publish_auction_with_settlement_configuration(uuid, bigint) from public;
grant execute on function publish_auction_with_settlement_configuration(uuid, bigint)
  to auctionpro_app;

reset role;
