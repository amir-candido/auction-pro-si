-- Publication and its audit event are inseparable for every authorized caller.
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
     or current_setting('app.current_actor_type', true) is distinct from 'staff_user' then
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

  insert into audit_events (
    tenant_id, auction_id, actor_type, actor_user_id, action, before_state, after_state, request_id
  ) values (
    v_tenant_id, p_auction_id, 'staff_user', v_actor_user_id, 'auction.published',
    jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'published'), v_request_id
  );

  return jsonb_build_object(
    'status', 'published',
    'auctionId', p_auction_id,
    'revision', v_configuration.revision + 1,
    'frozenAt', (select frozen_at from auction_settlement_configurations
                 where tenant_id = v_tenant_id and auction_id = p_auction_id)
  );
end;
$$;

reset role;
