alter table audit_events
  drop constraint audit_events_actor_type_chk,
  add constraint audit_events_actor_type_chk
    check (actor_type in ('bidder', 'staff_user', 'system', 'system_worker', 'support_operator'));

create table email_outbox (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),

  auction_id uuid,
  lot_id uuid,
  bidder_profile_id uuid,
  auction_registration_id uuid,

  recipient_email citext not null,
  template_key text not null,
  payload jsonb not null,

  status text not null default 'pending',
  retry_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),

  processing_started_at timestamptz,
  sent_at timestamptz,
  failed_at timestamptz,
  last_error text,

  dedupe_key text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, dedupe_key),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  constraint email_outbox_lot_requires_auction_chk
    check (lot_id is null or auction_id is not null),

  constraint email_outbox_registration_requires_auction_chk
    check (auction_registration_id is null or auction_id is not null),

  constraint email_outbox_template_chk
    check (btrim(template_key) <> ''),

  constraint email_outbox_recipient_chk
    check (btrim(recipient_email::text) <> ''),

  constraint email_outbox_status_chk
    check (status in ('pending', 'processing', 'sent', 'failed', 'retrying', 'cancelled', 'bounced', 'complained')),

  constraint email_outbox_retry_chk
    check (retry_count >= 0)
);

create index email_outbox_worker_idx
  on email_outbox (status, next_attempt_at, created_at);

create index email_outbox_tenant_time_idx
  on email_outbox (tenant_id, created_at desc);

alter table email_outbox enable row level security;
alter table email_outbox force row level security;

create policy email_outbox_tenant_isolation
  on email_outbox
  for all
  to auctionpro_app
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy email_outbox_migrator_tenant_isolation
  on email_outbox
  for all
  to auctionpro_migrator
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy email_outbox_system_function_insert
  on email_outbox
  for insert
  to auctionpro_system_functions
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy lots_system_function_close
  on lots
  for all
  to auctionpro_system_functions
  using (
    (
      status = 'open'
      and effective_close_at <= now()
    )
    or tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auctions_system_function_close
  on auctions
  for all
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy auction_registrations_system_function_close
  on auction_registrations
  for all
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  )
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy bidder_profiles_system_function_close
  on bidder_profiles
  for select
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy staff_memberships_system_function_close
  on staff_memberships
  for select
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

create policy audit_events_system_function_insert
  on audit_events
  for insert
  to auctionpro_system_functions
  with check (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );

grant usage on schema public to auctionpro_system_functions;
grant select, update on lots to auctionpro_system_functions;
grant select, update on auctions to auctionpro_system_functions;
grant select, update on auction_registrations to auctionpro_system_functions;
grant select on bidder_profiles to auctionpro_system_functions;
grant select on staff_memberships to auctionpro_system_functions;
grant select on users to auctionpro_system_functions;
grant insert on audit_events to auctionpro_system_functions;
grant insert on email_outbox to auctionpro_system_functions;
grant select on tenants to auctionpro_system_functions;

create or replace function close_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_request_id text default null
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid;
  v_lot lots%rowtype;
  v_auction auctions%rowtype;
  v_winner_registration auction_registrations%rowtype;
  v_winner_email citext;
  v_staff_email citext;
  v_request_id text;
  v_all_lots_final boolean;
  v_result jsonb;
begin
  v_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;
  v_request_id := coalesce(nullif(p_request_id, ''), nullif(current_setting('app.current_request_id', true), ''));

  if v_tenant_id is null then
    raise exception 'missing app.current_tenant_id'
      using errcode = '42501';
  end if;

  perform set_config('app.current_actor_type', 'system_worker', true);
  perform set_config('app.current_request_id', coalesce(v_request_id, 'close-lot'), true);

  select *
  into v_lot
  from lots
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and id = p_lot_id
  for update;

  if not found then
    return jsonb_build_object('status', 'skipped', 'reason', 'LOT_NOT_FOUND', 'lotId', p_lot_id);
  end if;

  if v_lot.status in ('sold', 'passed', 'withdrawn', 'archived') then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_ALREADY_FINAL',
      'lotStatus', v_lot.status,
      'lotId', p_lot_id
    );
  end if;

  if v_lot.status <> 'open' then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_NOT_OPEN',
      'lotStatus', v_lot.status,
      'lotId', p_lot_id
    );
  end if;

  if now() < v_lot.effective_close_at then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_NOT_DUE',
      'effectiveCloseAt', v_lot.effective_close_at,
      'lotId', p_lot_id
    );
  end if;

  select *
  into v_auction
  from auctions
  where tenant_id = v_tenant_id
    and id = p_auction_id
  for update;

  if not found then
    raise exception 'auction % not found while closing lot %', p_auction_id, p_lot_id;
  end if;

  if v_lot.current_bid_amount is not null
    and v_lot.current_leading_bidder_profile_id is not null
    and v_lot.current_leading_auction_registration_id is not null then
    perform pg_advisory_xact_lock(
      hashtextextended(v_lot.current_leading_auction_registration_id::text, 0)
    );

    select *
    into v_winner_registration
    from auction_registrations
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = v_lot.current_leading_auction_registration_id
    for update;

    if not found then
      raise exception 'current leading auction registration not found for lot %', p_lot_id;
    end if;

    select email
    into v_winner_email
    from bidder_profiles
    where tenant_id = v_tenant_id
      and id = v_lot.current_leading_bidder_profile_id;

    if v_winner_email is null then
      raise exception 'winner bidder profile email not found for lot %', p_lot_id;
    end if;

    update lots
    set
      status = 'sold',
      final_winner_bidder_profile_id = v_lot.current_leading_bidder_profile_id,
      final_winner_auction_registration_id = v_lot.current_leading_auction_registration_id,
      final_sale_amount = v_lot.current_bid_amount,
      finalized_at = now(),
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id;

    update auction_registrations
    set
      current_leading_lot_count = current_leading_lot_count - 1,
      sold_lot_count = sold_lot_count + 1,
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = v_lot.current_leading_auction_registration_id;

    perform recalculate_registration_readiness(v_lot.current_leading_auction_registration_id);

    insert into audit_events (
      tenant_id,
      auction_id,
      lot_id,
      bidder_profile_id,
      auction_registration_id,
      actor_type,
      action,
      before_state,
      after_state,
      request_id
    )
    values (
      v_tenant_id,
      p_auction_id,
      p_lot_id,
      v_lot.current_leading_bidder_profile_id,
      v_lot.current_leading_auction_registration_id,
      'system_worker',
      'lot.sold',
      jsonb_build_object(
        'status', v_lot.status,
        'currentBidAmount', v_lot.current_bid_amount,
        'currentLeadingAuctionRegistrationId', v_lot.current_leading_auction_registration_id
      ),
      jsonb_build_object(
        'status', 'sold',
        'finalWinnerBidderProfileId', v_lot.current_leading_bidder_profile_id,
        'finalWinnerAuctionRegistrationId', v_lot.current_leading_auction_registration_id,
        'finalSaleAmount', v_lot.current_bid_amount
      ),
      v_request_id
    );

    insert into email_outbox (
      tenant_id,
      auction_id,
      lot_id,
      bidder_profile_id,
      auction_registration_id,
      recipient_email,
      template_key,
      payload,
      dedupe_key
    )
    values (
      v_tenant_id,
      p_auction_id,
      p_lot_id,
      v_lot.current_leading_bidder_profile_id,
      v_lot.current_leading_auction_registration_id,
      v_winner_email,
      'lot_sold_winner',
      jsonb_build_object(
        'auctionId', p_auction_id,
        'lotId', p_lot_id,
        'auctionRegistrationId', v_lot.current_leading_auction_registration_id,
        'finalSaleAmount', v_lot.current_bid_amount
      ),
      'lot_sold_winner:' || v_tenant_id::text || ':' || p_auction_id::text || ':' ||
        p_lot_id::text || ':' || v_lot.current_leading_auction_registration_id::text
    )
    on conflict (tenant_id, dedupe_key) do nothing;

    v_result := jsonb_build_object(
      'status', 'sold',
      'lotId', p_lot_id,
      'winnerBidderProfileId', v_lot.current_leading_bidder_profile_id,
      'winnerAuctionRegistrationId', v_lot.current_leading_auction_registration_id,
      'finalSaleAmount', v_lot.current_bid_amount
    );
  elsif v_lot.current_bid_amount is null
    and v_lot.current_leading_bidder_profile_id is null
    and v_lot.current_leading_auction_registration_id is null then
    update lots
    set
      status = 'passed',
      final_winner_bidder_profile_id = null,
      final_winner_auction_registration_id = null,
      final_sale_amount = null,
      passed_reason = 'no_accepted_bids',
      finalized_at = now(),
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id;

    insert into audit_events (
      tenant_id,
      auction_id,
      lot_id,
      actor_type,
      action,
      before_state,
      after_state,
      request_id
    )
    values (
      v_tenant_id,
      p_auction_id,
      p_lot_id,
      'system_worker',
      'lot.passed',
      jsonb_build_object('status', v_lot.status),
      jsonb_build_object('status', 'passed', 'passedReason', 'no_accepted_bids'),
      v_request_id
    );

    v_result := jsonb_build_object(
      'status', 'passed',
      'lotId', p_lot_id,
      'reason', 'no_accepted_bids'
    );
  else
    raise exception 'inconsistent lot current leader state for lot %', p_lot_id;
  end if;

  select not exists (
    select 1
    from lots
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and status in ('published', 'open')
  )
  into v_all_lots_final;

  if v_all_lots_final and v_auction.status <> 'closed' then
    update auctions
    set
      status = 'closed',
      closed_at = coalesce(closed_at, now()),
      updated_at = now()
    where tenant_id = v_tenant_id
      and id = p_auction_id;

    insert into audit_events (
      tenant_id,
      auction_id,
      actor_type,
      action,
      before_state,
      after_state,
      request_id
    )
    values (
      v_tenant_id,
      p_auction_id,
      'system_worker',
      'auction.closed',
      jsonb_build_object('status', v_auction.status),
      jsonb_build_object('status', 'closed'),
      v_request_id
    );

    select u.email
    into v_staff_email
    from staff_memberships sm
    join users u on u.id = sm.user_id
    where sm.tenant_id = v_tenant_id
      and sm.status = 'active'
      and sm.role in ('account_owner', 'auction_manager')
      and u.status = 'active'
    order by
      case sm.role when 'account_owner' then 0 else 1 end,
      sm.created_at,
      sm.id
    limit 1;

    if v_staff_email is not null then
      insert into email_outbox (
        tenant_id,
        auction_id,
        recipient_email,
        template_key,
        payload,
        dedupe_key
      )
      values (
        v_tenant_id,
        p_auction_id,
        v_staff_email,
        'auction_closed_staff_summary',
        jsonb_build_object('auctionId', p_auction_id),
        'auction_closed_summary:' || v_tenant_id::text || ':' || p_auction_id::text
      )
      on conflict (tenant_id, dedupe_key) do nothing;
    end if;
  elsif not v_all_lots_final and v_auction.status = 'open' then
    update auctions
    set status = 'closing', updated_at = now()
    where tenant_id = v_tenant_id
      and id = p_auction_id;

    insert into audit_events (
      tenant_id,
      auction_id,
      actor_type,
      action,
      before_state,
      after_state,
      request_id
    )
    values (
      v_tenant_id,
      p_auction_id,
      'system_worker',
      'auction.closing',
      jsonb_build_object('status', v_auction.status),
      jsonb_build_object('status', 'closing'),
      v_request_id
    );
  end if;

  return v_result;
end;
$$;

revoke all on function close_lot(uuid, uuid, text) from public;
grant execute on function close_lot(uuid, uuid, text) to auctionpro_worker;
grant execute on function close_lot(uuid, uuid, text) to auctionpro_system_functions;

set role auctionpro_system_functions;

create or replace function close_due_lots(
  p_limit integer default 50,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 50);
  v_request_id text := coalesce(nullif(p_request_id, ''), gen_random_uuid()::text);
  v_due_lot record;
  v_close_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_processed integer := 0;
  v_sold integer := 0;
  v_passed integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_error_message text;
begin
  for v_due_lot in
    select tenant_id, auction_id, id as lot_id, effective_close_at
    from lots
    where status = 'open'
      and effective_close_at <= now()
    order by effective_close_at asc, tenant_id asc, auction_id asc, id asc
    limit v_limit
    for update skip locked
  loop
    v_processed := v_processed + 1;

    begin
      perform set_config('app.current_tenant_id', v_due_lot.tenant_id::text, true);
      perform set_config('app.current_actor_type', 'system_worker', true);
      perform set_config('app.current_actor_user_id', '', true);
      perform set_config('app.current_request_id', v_request_id, true);

      v_close_result := close_lot(v_due_lot.auction_id, v_due_lot.lot_id, v_request_id);

      if v_close_result->>'status' = 'sold' then
        v_sold := v_sold + 1;
      elsif v_close_result->>'status' = 'passed' then
        v_passed := v_passed + 1;
      elsif v_close_result->>'status' = 'skipped' then
        v_skipped := v_skipped + 1;
      end if;

      v_results := v_results || jsonb_build_array(
        jsonb_build_object(
          'tenantId', v_due_lot.tenant_id,
          'auctionId', v_due_lot.auction_id,
          'lotId', v_due_lot.lot_id,
          'effectiveCloseAt', v_due_lot.effective_close_at,
          'result', v_close_result
        )
      );
    exception
      when others then
        v_failed := v_failed + 1;
        v_error_message := SQLERRM;

        perform set_config('app.current_tenant_id', v_due_lot.tenant_id::text, true);
        perform set_config('app.current_actor_type', 'system_worker', true);
        perform set_config('app.current_actor_user_id', '', true);
        perform set_config('app.current_request_id', v_request_id, true);

        insert into audit_events (
          tenant_id,
          auction_id,
          lot_id,
          actor_type,
          action,
          reason,
          metadata,
          request_id
        )
        values (
          v_due_lot.tenant_id,
          v_due_lot.auction_id,
          v_due_lot.lot_id,
          'system_worker',
          'lot.close_failed',
          v_error_message,
          jsonb_build_object('effectiveCloseAt', v_due_lot.effective_close_at),
          v_request_id
        );

        v_results := v_results || jsonb_build_array(
          jsonb_build_object(
            'tenantId', v_due_lot.tenant_id,
            'auctionId', v_due_lot.auction_id,
            'lotId', v_due_lot.lot_id,
            'effectiveCloseAt', v_due_lot.effective_close_at,
            'result', jsonb_build_object('status', 'failed', 'message', v_error_message)
          )
        );
    end;
  end loop;

  return jsonb_build_object(
    'status', 'completed',
    'requestId', v_request_id,
    'processed', v_processed,
    'sold', v_sold,
    'passed', v_passed,
    'skipped', v_skipped,
    'failed', v_failed,
    'results', v_results
  );
end;
$$;

reset role;

revoke all on function close_due_lots(integer, text) from public;
grant execute on function close_due_lots(integer, text) to auctionpro_worker;

grant execute on function recalculate_registration_readiness(uuid) to auctionpro_system_functions;
