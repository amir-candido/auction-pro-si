set role auctionpro_system_functions;

create or replace function queue_outbid_email_from_bid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_alerts_enabled text;
  v_previous_registration auction_registrations%rowtype;
  v_previous_bidder bidder_profiles%rowtype;
  v_lot lots%rowtype;
  v_auction auctions%rowtype;
begin
  if new.previous_leading_auction_registration_id is null
    or new.previous_leading_auction_registration_id = new.auction_registration_id then
    return new;
  end if;

  v_alerts_enabled := lower(coalesce(nullif(current_setting('app.outbid_email_alerts_enabled', true), ''), 'true'));

  if v_alerts_enabled in ('false', 'off', '0', 'disabled', 'no') then
    return new;
  end if;

  select *
  into v_previous_registration
  from auction_registrations
  where tenant_id = new.tenant_id
    and auction_id = new.auction_id
    and id = new.previous_leading_auction_registration_id;

  if not found then
    raise exception 'previous leading registration % not found for outbid notification',
      new.previous_leading_auction_registration_id;
  end if;

  select *
  into v_previous_bidder
  from bidder_profiles
  where tenant_id = new.tenant_id
    and id = v_previous_registration.bidder_profile_id;

  if not found or v_previous_bidder.email is null then
    raise exception 'previous leading bidder profile email not found for outbid notification';
  end if;

  select *
  into v_lot
  from lots
  where tenant_id = new.tenant_id
    and auction_id = new.auction_id
    and id = new.lot_id;

  if not found then
    raise exception 'lot % not found for outbid notification', new.lot_id;
  end if;

  select *
  into v_auction
  from auctions
  where tenant_id = new.tenant_id
    and id = new.auction_id;

  if not found then
    raise exception 'auction % not found for outbid notification', new.auction_id;
  end if;

  perform queue_email_outbox(
    p_tenant_id := new.tenant_id,
    p_auction_id := new.auction_id,
    p_lot_id := new.lot_id,
    p_bidder_profile_id := v_previous_registration.bidder_profile_id,
    p_auction_registration_id := v_previous_registration.id,
    p_recipient_email := v_previous_bidder.email,
    p_template_key := 'outbid_notification',
    p_payload := jsonb_build_object(
      'auctionId', new.auction_id,
      'auctionTitle', v_auction.title,
      'lotId', new.lot_id,
      'lotTitle', v_lot.title,
      'nextRequiredBidAmount', (new.resulting_bid_amount + v_lot.minimum_bid_increment)::text
    ),
    p_dedupe_key := 'outbid:' || new.tenant_id::text || ':' || new.auction_id::text || ':' ||
      new.lot_id::text || ':' || v_previous_registration.id::text || ':' || new.id::text
  );

  return new;
end;
$$;

reset role;

revoke all on function queue_outbid_email_from_bid() from public;

drop trigger if exists bids_queue_outbid_email_trigger on bids;
create trigger bids_queue_outbid_email_trigger
  after insert on bids
  for each row
  execute function queue_outbid_email_from_bid();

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
  v_sold_lot_count integer;
  v_passed_lot_count integer;
  v_withdrawn_lot_count integer;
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

    perform queue_email_outbox(
      p_tenant_id := v_tenant_id,
      p_auction_id := p_auction_id,
      p_lot_id := p_lot_id,
      p_bidder_profile_id := v_lot.current_leading_bidder_profile_id,
      p_auction_registration_id := v_lot.current_leading_auction_registration_id,
      p_recipient_email := v_winner_email,
      p_template_key := 'lot_sold_winner',
      p_payload := jsonb_build_object(
        'auctionId', p_auction_id,
        'auctionTitle', v_auction.title,
        'lotId', p_lot_id,
        'lotTitle', v_lot.title,
        'auctionRegistrationId', v_lot.current_leading_auction_registration_id,
        'finalSaleAmount', v_lot.current_bid_amount
      ),
      p_dedupe_key := 'lot_sold_winner:' || v_tenant_id::text || ':' || p_auction_id::text || ':' ||
        p_lot_id::text || ':' || v_lot.current_leading_auction_registration_id::text
    );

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
      select
        count(*) filter (where status = 'sold'),
        count(*) filter (where status = 'passed'),
        count(*) filter (where status = 'withdrawn')
      into v_sold_lot_count, v_passed_lot_count, v_withdrawn_lot_count
      from lots
      where tenant_id = v_tenant_id
        and auction_id = p_auction_id;

      perform queue_email_outbox(
        p_tenant_id := v_tenant_id,
        p_auction_id := p_auction_id,
        p_lot_id := null,
        p_bidder_profile_id := null,
        p_auction_registration_id := null,
        p_recipient_email := v_staff_email,
        p_template_key := 'auction_closed_summary',
        p_payload := jsonb_build_object(
          'auctionId', p_auction_id,
          'auctionTitle', v_auction.title,
          'soldLotCount', v_sold_lot_count,
          'passedLotCount', v_passed_lot_count,
          'withdrawnLotCount', v_withdrawn_lot_count
        ),
        p_dedupe_key := 'auction_closed_summary:' || v_tenant_id::text || ':' || p_auction_id::text
      );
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
