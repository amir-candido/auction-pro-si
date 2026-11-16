create or replace function place_bid_decide(
  p_auction_id uuid,
  p_lot_id uuid,
  p_bidder_user_id uuid,
  p_amount numeric,
  p_idempotency_key text,
  p_request_id text,
  p_request_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid;
  v_user users%rowtype;
  v_auction auctions%rowtype;
  v_lot lots%rowtype;
  v_bidder bidder_profiles%rowtype;
  v_registration auction_registrations%rowtype;
  v_old_registration auction_registrations%rowtype;
  v_readiness record;
  v_bid_id uuid;
  v_idempotency bid_idempotency_keys%rowtype;
  v_requester_proxy proxy_bid_maximums%rowtype;
  v_leader_proxy proxy_bid_maximums%rowtype;
  v_next_required numeric(12,2);
  v_next_after_accept numeric(12,2);
  v_resulting_count integer;
  v_count_delta integer;
  v_previous_leading_registration_changed boolean;
  v_old_current_leading_lot_count integer;
  v_old_total_winning_lot_count integer;
  v_old_readiness_status text;
  v_new_current_leading_lot_count integer;
  v_new_total_winning_lot_count integer;
  v_new_readiness_status text;
  v_affected_registration_ids uuid[];
  v_request_hash text;
  v_request_metadata jsonb := coalesce(p_request_metadata, '{}'::jsonb);
  v_response jsonb;
  v_result_status text := 'rejected';
  v_soft_close_extended boolean := false;
  v_previous_effective_close_at timestamptz;
  v_new_effective_close_at timestamptz;
  v_soft_close_extension_count integer;
  v_bid_mode text := 'manual';
  v_is_proxy_bid boolean := false;
  v_current_leader_maximum numeric(12,2);
  v_effective_request_maximum numeric(12,2);
  v_resulting_current_bid numeric(12,2);
  v_resulting_leader_registration_id uuid;
  v_resulting_leader_bidder_profile_id uuid;
  v_resulting_leader_is_requester boolean := false;
  v_recorded_bid_amount numeric(12,2);
  v_accepted_message text;
begin
  v_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;

  if v_tenant_id is null then
    raise exception 'missing app.current_tenant_id'
      using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'INVALID_AMOUNT',
      'message', 'Enter a bid amount greater than zero.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  if p_amount <> round(p_amount, 2) then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'INVALID_CURRENCY_PRECISION',
      'message', 'Enter a bid amount with no more than two decimal places.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  if p_idempotency_key is null or btrim(p_idempotency_key) = '' or length(p_idempotency_key) > 128 then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'INVALID_IDEMPOTENCY_KEY',
      'message', 'Use a valid bid request key.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  v_bid_mode := lower(coalesce(v_request_metadata->>'bidMode', 'manual'));
  if v_bid_mode <> 'proxy' then
    v_bid_mode := 'manual';
  end if;
  v_is_proxy_bid := v_bid_mode = 'proxy';

  select *
  into v_user
  from users
  where id = p_bidder_user_id;

  if not found then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'BIDDER_NOT_LOGGED_IN',
      'message', 'Sign in before placing a bid.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  if v_user.status <> 'active' then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'BIDDER_ACCOUNT_NOT_ACTIVE',
      'message', 'This bidder account cannot place bids.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  select *
  into v_bidder
  from bidder_profiles
  where tenant_id = v_tenant_id
    and user_id = p_bidder_user_id;

  if not found or v_bidder.status <> 'active' then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'BIDDER_NOT_REGISTERED',
      'message', 'Register for this auction before placing a bid.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  select *
  into v_registration
  from auction_registrations
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and bidder_profile_id = v_bidder.id;

  if not found then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'BIDDER_NOT_REGISTERED',
      'message', 'Register for this auction before placing a bid.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_registration.id::text, 0));

  v_request_hash := encode(
    digest(v_bid_mode || ':' || to_char(round(p_amount, 2), 'FM9999999990.00'), 'sha256'),
    'hex'
  );

  begin
    insert into bid_idempotency_keys (
      tenant_id,
      auction_id,
      lot_id,
      auction_registration_id,
      idempotency_key,
      request_hash,
      result_status,
      response_payload,
      expires_at
    )
    values (
      v_tenant_id,
      p_auction_id,
      p_lot_id,
      v_registration.id,
      p_idempotency_key,
      v_request_hash,
      'processing',
      null,
      now() + interval '30 days'
    )
    returning * into v_idempotency;
  exception
    when unique_violation then
      select *
      into v_idempotency
      from bid_idempotency_keys
      where tenant_id = v_tenant_id
        and auction_id = p_auction_id
        and lot_id = p_lot_id
        and auction_registration_id = v_registration.id
        and idempotency_key = p_idempotency_key
      for update;

      if not found then
        raise;
      end if;

      if v_idempotency.request_hash is not null
        and v_idempotency.request_hash <> v_request_hash then
        return jsonb_build_object(
          'status', 'rejected',
          'reason', 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST',
          'message', 'This bid request key was already used for a different bid. Please refresh and try again.',
          'lotId', p_lot_id,
          'auctionId', p_auction_id
        );
      end if;

      if v_idempotency.result_status = 'processing'
        or v_idempotency.response_payload is null then
        raise exception 'bid idempotency key is already processing'
          using errcode = '40001';
      end if;

      return v_idempotency.response_payload
        || jsonb_build_object(
          'status', 'duplicate',
          'originalStatus', v_idempotency.response_payload->>'status',
          'message', 'This bid request was already processed.'
        );
  end;

  <<bid_decision>>
  begin
    select *
    into v_lot
    from lots
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id
    for update;

    if not found then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'LOT_NOT_FOUND',
        'message', 'This lot is not available.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    select *
    into v_auction
    from auctions
    where tenant_id = v_tenant_id
      and id = p_auction_id;

    if not found or v_auction.status not in ('open', 'closing') or now() < v_auction.bidding_opens_at then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'AUCTION_NOT_OPEN',
        'message', 'This auction is not open for bidding.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_lot.status = 'withdrawn' then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'LOT_WITHDRAWN',
        'message', 'This lot has been withdrawn.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_lot.status <> 'open' then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'LOT_NOT_OPEN',
        'message', 'This lot is not open for bidding.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if now() >= v_lot.effective_close_at then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'LOT_CLOSED',
        'message', 'This lot is closed.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    select array_agg(registration_id order by registration_id)
    into v_affected_registration_ids
    from (
      select distinct registration_id
      from unnest(array[
        v_registration.id,
        v_lot.current_leading_auction_registration_id
      ]) as affected(registration_id)
      where registration_id is not null
    ) affected_ids;

    perform 1
    from auction_registrations
    where tenant_id = v_tenant_id
      and id = any(v_affected_registration_ids)
    order by id
    for update;

    select *
    into v_registration
    from auction_registrations
    where tenant_id = v_tenant_id
      and id = v_registration.id;

    if v_lot.current_leading_auction_registration_id is not null then
      select *
      into v_old_registration
      from auction_registrations
      where tenant_id = v_tenant_id
        and id = v_lot.current_leading_auction_registration_id;

      if not found then
        raise exception 'current leading registration not found for lot %', p_lot_id
          using errcode = 'P0002';
      end if;
    end if;

    select *
    into v_readiness
    from recalculate_registration_readiness(v_registration.id);

    select *
    into v_registration
    from auction_registrations
    where tenant_id = v_tenant_id
      and id = v_registration.id;

    if v_registration.registration_status = 'blocked' or v_registration.manual_blocked then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'BIDDER_BLOCKED',
        'message', 'This bidder is blocked from bidding.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.registration_status = 'rejected' then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'REGISTRATION_REJECTED',
        'message', 'This auction registration was rejected.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.registration_status <> 'approved' then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'REGISTRATION_PENDING',
        'message', 'This auction registration is not approved yet.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.accepted_terms_at is null then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'TERMS_NOT_ACCEPTED',
        'message', 'Accept the auction terms before placing a bid.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.proof_status in ('requested', 'uploaded', 'pending_review') then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'PROOF_PENDING_REVIEW',
        'message', 'Proof of payment is still pending review.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.proof_status in ('rejected', 'resubmission_requested') then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'PROOF_REJECTED',
        'message', 'Proof of payment is not approved.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.deposit_status in ('missing', 'proof_uploaded') then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'DEPOSIT_REQUIRED',
        'message', 'A verified deposit is required before bidding.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.deposit_status = 'pending_review' then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'DEPOSIT_NOT_VERIFIED',
        'message', 'Deposit verification is pending.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    if v_registration.deposit_status in ('rejected', 'resubmission_requested') then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'DEPOSIT_NOT_VERIFIED',
        'message', 'Deposit verification is not approved.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id
      );
      exit bid_decision;
    end if;

    v_next_required := case
      when v_lot.current_bid_amount is null then v_lot.opening_bid_amount
      else v_lot.current_bid_amount + v_lot.minimum_bid_increment
    end;

    if p_amount < v_next_required then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'BID_TOO_LOW',
        'message', 'Your bid is below the next required amount.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id,
        'currentBidAmount', v_lot.current_bid_amount::text,
        'nextRequiredBidAmount', v_next_required::text
      );
      exit bid_decision;
    end if;

    select *
    into v_requester_proxy
    from proxy_bid_maximums
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and lot_id = p_lot_id
      and auction_registration_id = v_registration.id
    for update;

    if v_lot.current_leading_auction_registration_id is not null then
      select *
      into v_leader_proxy
      from proxy_bid_maximums
      where tenant_id = v_tenant_id
        and auction_id = p_auction_id
        and lot_id = p_lot_id
        and auction_registration_id = v_lot.current_leading_auction_registration_id
      for update;
    end if;

    if v_readiness.readiness_status <> 'ready'
      and not (
        v_readiness.readiness_status = 'limit_reached'
        and not v_registration.is_limit_unlimited
        and v_registration.max_winning_lot_limit > 0
        and v_registration.total_winning_lot_count >= v_registration.max_winning_lot_limit
      )
      and not (
        not v_registration.is_limit_unlimited
        and coalesce(v_registration.max_winning_lot_limit, 0) = 0
        and 'limit_zero' = any(v_readiness.readiness_blockers)
      ) then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', upper(coalesce(v_readiness.readiness_status, 'not_ready')),
        'message', 'This registration is not ready to bid.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id,
        'readinessStatus', v_readiness.readiness_status,
        'readinessBlockers', v_readiness.readiness_blockers
      );
      exit bid_decision;
    end if;

    v_effective_request_maximum := p_amount;

    if v_lot.current_leading_auction_registration_id is null then
      v_resulting_leader_is_requester := true;
      v_resulting_leader_registration_id := v_registration.id;
      v_resulting_leader_bidder_profile_id := v_bidder.id;
      v_resulting_current_bid := case
        when v_is_proxy_bid then v_lot.opening_bid_amount
        else p_amount
      end;
    elsif v_lot.current_leading_auction_registration_id = v_registration.id then
      v_resulting_leader_is_requester := true;
      v_resulting_leader_registration_id := v_registration.id;
      v_resulting_leader_bidder_profile_id := v_bidder.id;
      v_resulting_current_bid := case
        when v_is_proxy_bid then v_lot.current_bid_amount
        else p_amount
      end;
    else
      v_current_leader_maximum := greatest(
        coalesce(v_leader_proxy.maximum_amount, v_lot.current_bid_amount),
        v_lot.current_bid_amount
      );

      if v_effective_request_maximum > v_current_leader_maximum then
        v_resulting_leader_is_requester := true;
        v_resulting_leader_registration_id := v_registration.id;
        v_resulting_leader_bidder_profile_id := v_bidder.id;
        v_resulting_current_bid := case
          when v_is_proxy_bid then least(
            v_effective_request_maximum,
            v_current_leader_maximum + v_lot.minimum_bid_increment
          )
          else p_amount
        end;
      else
        v_resulting_leader_is_requester := false;
        v_resulting_leader_registration_id := v_old_registration.id;
        v_resulting_leader_bidder_profile_id := v_old_registration.bidder_profile_id;
        v_resulting_current_bid := least(
          v_current_leader_maximum,
          v_effective_request_maximum + v_lot.minimum_bid_increment
        );
      end if;
    end if;

    v_previous_leading_registration_changed :=
      v_lot.current_leading_auction_registration_id is not null
      and v_lot.current_leading_auction_registration_id <> v_resulting_leader_registration_id;
    v_count_delta := case
      when v_resulting_leader_is_requester
        and v_lot.current_leading_auction_registration_id is distinct from v_registration.id then 1
      else 0
    end;
    v_resulting_count := v_registration.total_winning_lot_count + v_count_delta;

    if not v_registration.is_limit_unlimited then
      if coalesce(v_registration.max_winning_lot_limit, 0) = 0
        and v_count_delta = 1 then
        v_response := jsonb_build_object(
          'status', 'rejected',
          'reason', 'LIMIT_ZERO',
          'message', 'This registration has no approved winning-lot limit.',
          'lotId', p_lot_id,
          'auctionId', p_auction_id,
          'winningLotCount', jsonb_build_object(
            'currentLeadingLotCount', v_registration.current_leading_lot_count,
            'soldLotCount', v_registration.sold_lot_count,
            'totalWinningLotCount', v_registration.total_winning_lot_count,
            'maxWinningLotLimit', v_registration.max_winning_lot_limit,
            'isLimitReached', false,
            'isLimitUnlimited', v_registration.is_limit_unlimited
          )
        );
        exit bid_decision;
      end if;

      if v_resulting_count > v_registration.max_winning_lot_limit
        or (
          v_count_delta = 0
          and v_resulting_leader_is_requester
          and v_registration.total_winning_lot_count > v_registration.max_winning_lot_limit
        ) then
        v_response := jsonb_build_object(
          'status', 'rejected',
          'reason', 'LIMIT_REACHED',
          'message', 'You have reached your approved winning-lot limit for this auction.',
          'lotId', p_lot_id,
          'auctionId', p_auction_id,
          'winningLotCount', jsonb_build_object(
            'currentLeadingLotCount', v_registration.current_leading_lot_count,
            'soldLotCount', v_registration.sold_lot_count,
            'totalWinningLotCount', v_registration.total_winning_lot_count,
            'maxWinningLotLimit', v_registration.max_winning_lot_limit,
            'isLimitReached', case
              when coalesce(v_registration.max_winning_lot_limit, 0) <= 0 then false
              else v_registration.total_winning_lot_count >= v_registration.max_winning_lot_limit
            end,
            'isLimitUnlimited', v_registration.is_limit_unlimited
          )
        );
        exit bid_decision;
      end if;
    end if;

    if v_is_proxy_bid then
      insert into proxy_bid_maximums (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
        bidder_user_id,
        maximum_amount,
        currency
      )
      values (
        v_tenant_id,
        p_auction_id,
        p_lot_id,
        v_bidder.id,
        v_registration.id,
        p_bidder_user_id,
        p_amount,
        v_auction.currency
      )
      on conflict (tenant_id, auction_id, lot_id, auction_registration_id)
      do update
      set
        bidder_profile_id = excluded.bidder_profile_id,
        bidder_user_id = excluded.bidder_user_id,
        maximum_amount = excluded.maximum_amount,
        currency = excluded.currency,
        updated_at = now();
    end if;

    v_recorded_bid_amount := case
      when v_is_proxy_bid then v_resulting_current_bid
      else p_amount
    end;

    insert into bids (
      tenant_id,
      auction_id,
      lot_id,
      bidder_profile_id,
      auction_registration_id,
      bidder_user_id,
      amount,
      currency,
      previous_bid_amount,
      resulting_bid_amount,
      previous_leading_auction_registration_id,
      resulting_leading_auction_registration_id,
      idempotency_key,
      request_id
    )
    values (
      v_tenant_id,
      p_auction_id,
      p_lot_id,
      v_bidder.id,
      v_registration.id,
      p_bidder_user_id,
      v_recorded_bid_amount,
      v_auction.currency,
      v_lot.current_bid_amount,
      v_resulting_current_bid,
      v_lot.current_leading_auction_registration_id,
      v_resulting_leader_registration_id,
      p_idempotency_key,
      p_request_id
    )
    returning id into v_bid_id;

    update lots
    set
      current_bid_amount = v_resulting_current_bid,
      current_leading_bidder_profile_id = v_resulting_leader_bidder_profile_id,
      current_leading_auction_registration_id = v_resulting_leader_registration_id,
      bid_count = bid_count + 1,
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id;

    if v_previous_leading_registration_changed then
      update auction_registrations
      set
        current_leading_lot_count = greatest(current_leading_lot_count - 1, 0),
        total_winning_lot_count = greatest(total_winning_lot_count - 1, sold_lot_count),
        updated_at = now()
      where tenant_id = v_tenant_id
        and id = v_old_registration.id;

      perform recalculate_registration_readiness(v_old_registration.id);

      select
        current_leading_lot_count,
        total_winning_lot_count,
        readiness_status
      into
        v_old_current_leading_lot_count,
        v_old_total_winning_lot_count,
        v_old_readiness_status
      from auction_registrations
      where tenant_id = v_tenant_id
        and id = v_old_registration.id;
    end if;

    if v_count_delta = 1 then
      update auction_registrations
      set
        current_leading_lot_count = current_leading_lot_count + 1,
        total_winning_lot_count = total_winning_lot_count + 1,
        updated_at = now()
      where tenant_id = v_tenant_id
        and id = v_registration.id;

      perform recalculate_registration_readiness(v_registration.id);
    end if;

    select
      current_leading_lot_count,
      total_winning_lot_count,
      readiness_status
    into
      v_new_current_leading_lot_count,
      v_new_total_winning_lot_count,
      v_new_readiness_status
    from auction_registrations
    where tenant_id = v_tenant_id
      and id = v_registration.id;

    v_next_after_accept := v_resulting_current_bid + v_lot.minimum_bid_increment;
    v_result_status := 'accepted';
    v_previous_effective_close_at := v_lot.effective_close_at;
    v_new_effective_close_at := v_lot.effective_close_at;
    v_soft_close_extension_count := v_lot.soft_close_extension_count;

    if v_auction.soft_close_enabled
      and v_lot.status = 'open'
      and now() < v_lot.effective_close_at
      and now() >= v_lot.effective_close_at - (v_auction.soft_close_trigger_seconds * interval '1 second')
      and (
        v_auction.soft_close_max_extensions is null
        or v_lot.soft_close_extension_count < v_auction.soft_close_max_extensions
      ) then
      v_soft_close_extended := true;
      v_new_effective_close_at :=
        v_previous_effective_close_at + (v_auction.soft_close_extension_seconds * interval '1 second');

      update lots
      set
        effective_close_at = v_new_effective_close_at,
        soft_close_extension_count = soft_close_extension_count + 1,
        updated_at = now()
      where tenant_id = v_tenant_id
        and auction_id = p_auction_id
        and id = p_lot_id
      returning soft_close_extension_count into v_soft_close_extension_count;

      insert into audit_events (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
        actor_type,
        actor_user_id,
        action,
        before_state,
        after_state,
        reason,
        metadata,
        request_id
      )
      values (
        v_tenant_id,
        p_auction_id,
        p_lot_id,
        v_bidder.id,
        v_registration.id,
        'bidder',
        p_bidder_user_id,
        'lot.close_extended',
        jsonb_build_object(
          'effectiveCloseAt', v_previous_effective_close_at,
          'extensionCount', v_lot.soft_close_extension_count
        ),
        jsonb_build_object(
          'previousEffectiveCloseAt', v_previous_effective_close_at,
          'effectiveCloseAt', v_new_effective_close_at,
          'extensionCount', v_soft_close_extension_count
        ),
        'accepted_bid_inside_soft_close_window',
        jsonb_build_object(
          'bidId', v_bid_id,
          'idempotencyKey', p_idempotency_key,
          'bidMode', v_bid_mode,
          'softCloseTriggerSeconds', v_auction.soft_close_trigger_seconds,
          'softCloseExtensionSeconds', v_auction.soft_close_extension_seconds,
          'softCloseMaxExtensions', v_auction.soft_close_max_extensions
        ),
        p_request_id
      );
    end if;

    v_accepted_message := case
      when v_resulting_leader_is_requester and v_is_proxy_bid and v_lot.current_leading_auction_registration_id = v_registration.id
        then 'Your maximum bid was recorded.'
      when v_resulting_leader_is_requester then 'Your bid was accepted.'
      else 'Your bid was accepted, but another bidder remains ahead.'
    end;

    insert into audit_events (
      tenant_id,
      auction_id,
      lot_id,
      bidder_profile_id,
      auction_registration_id,
      actor_type,
      actor_user_id,
      action,
      after_state,
      metadata,
      request_id
    )
    values (
      v_tenant_id,
      p_auction_id,
      p_lot_id,
      v_bidder.id,
      v_registration.id,
      'bidder',
      p_bidder_user_id,
      'bid.accepted',
      jsonb_build_object(
        'bidId', v_bid_id,
        'amount', v_recorded_bid_amount,
        'currency', v_auction.currency,
        'currentBidAmount', v_resulting_current_bid,
        'previousLeadingAuctionRegistrationId', v_lot.current_leading_auction_registration_id,
        'resultingLeadingAuctionRegistrationId', v_resulting_leader_registration_id
      ),
      jsonb_build_object(
        'idempotencyKey', p_idempotency_key,
        'bidMode', v_bid_mode,
        'requestMetadata', v_request_metadata - 'bidMode'
      ),
      p_request_id
    );

    if v_count_delta = 1 then
      insert into audit_events (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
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
        p_lot_id,
        v_bidder.id,
        v_registration.id,
        'bidder',
        p_bidder_user_id,
        'bidder.became_leading_bidder',
        jsonb_build_object(
          'currentLeadingLotCount', v_registration.current_leading_lot_count,
          'totalWinningLotCount', v_registration.total_winning_lot_count
        ),
        jsonb_build_object(
          'lotId', p_lot_id,
          'auctionRegistrationId', v_registration.id,
          'bidderProfileId', v_bidder.id,
          'currentLeadingLotCount', v_new_current_leading_lot_count,
          'totalWinningLotCount', v_new_total_winning_lot_count
        ),
        jsonb_build_object(
          'bidId', v_bid_id,
          'previousLeadingAuctionRegistrationId', v_lot.current_leading_auction_registration_id
        ),
        p_request_id
      );

      insert into audit_events (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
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
        p_lot_id,
        v_bidder.id,
        v_registration.id,
        'bidder',
        p_bidder_user_id,
        'winning_lot_count.changed',
        jsonb_build_object(
          'currentLeadingLotCount', v_registration.current_leading_lot_count,
          'totalWinningLotCount', v_registration.total_winning_lot_count
        ),
        jsonb_build_object(
          'currentLeadingLotCount', v_new_current_leading_lot_count,
          'totalWinningLotCount', v_new_total_winning_lot_count
        ),
        jsonb_build_object(
          'bidId', v_bid_id,
          'changeReason', case
            when v_previous_leading_registration_changed then 'outbid_new_leader'
            else 'opening_bid'
          end
        ),
        p_request_id
      );
    end if;

    if v_count_delta = 1
      and not v_registration.is_limit_unlimited
      and coalesce(v_registration.max_winning_lot_limit, 0) > 0
      and v_registration.total_winning_lot_count < v_registration.max_winning_lot_limit
      and v_new_total_winning_lot_count >= v_registration.max_winning_lot_limit then
      insert into audit_events (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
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
        p_lot_id,
        v_bidder.id,
        v_registration.id,
        'bidder',
        p_bidder_user_id,
        'bidder.limit_reached',
        jsonb_build_object(
          'currentLeadingLotCount', v_registration.current_leading_lot_count,
          'totalWinningLotCount', v_registration.total_winning_lot_count,
          'maxWinningLotLimit', v_registration.max_winning_lot_limit,
          'readinessStatus', v_registration.readiness_status
        ),
        jsonb_build_object(
          'currentLeadingLotCount', v_new_current_leading_lot_count,
          'totalWinningLotCount', v_new_total_winning_lot_count,
          'maxWinningLotLimit', v_registration.max_winning_lot_limit,
          'readinessStatus', v_new_readiness_status
        ),
        jsonb_build_object(
          'bidId', v_bid_id,
          'changeReason', case
            when v_previous_leading_registration_changed then 'outbid_new_leader'
            else 'opening_bid'
          end
        ),
        p_request_id
      );
    end if;

    if v_previous_leading_registration_changed then
      insert into audit_events (
        tenant_id,
        auction_id,
        lot_id,
        bidder_profile_id,
        auction_registration_id,
        actor_type,
        actor_user_id,
        action,
        before_state,
        after_state,
        metadata,
        request_id
      )
      values
        (
          v_tenant_id,
          p_auction_id,
          p_lot_id,
          v_old_registration.bidder_profile_id,
          v_old_registration.id,
          'bidder',
          p_bidder_user_id,
          'bidder.outbid',
          jsonb_build_object(
            'currentLeadingLotCount', v_old_registration.current_leading_lot_count,
            'totalWinningLotCount', v_old_registration.total_winning_lot_count
          ),
          jsonb_build_object(
            'newLeadingAuctionRegistrationId', v_registration.id,
            'currentLeadingLotCount', v_old_current_leading_lot_count,
            'totalWinningLotCount', v_old_total_winning_lot_count
          ),
          jsonb_build_object(
            'bidId', v_bid_id,
            'outbidByAuctionRegistrationId', v_registration.id
          ),
          p_request_id
        ),
        (
          v_tenant_id,
          p_auction_id,
          p_lot_id,
          v_old_registration.bidder_profile_id,
          v_old_registration.id,
          'bidder',
          p_bidder_user_id,
          'winning_lot_count.changed',
          jsonb_build_object(
            'currentLeadingLotCount', v_old_registration.current_leading_lot_count,
            'totalWinningLotCount', v_old_registration.total_winning_lot_count
          ),
          jsonb_build_object(
            'currentLeadingLotCount', v_old_current_leading_lot_count,
            'totalWinningLotCount', v_old_total_winning_lot_count
          ),
          jsonb_build_object(
            'bidId', v_bid_id,
            'changeReason', 'outbid_old_leader'
          ),
          p_request_id
        );

      if not v_old_registration.is_limit_unlimited
        and coalesce(v_old_registration.max_winning_lot_limit, 0) > 0
        and v_old_registration.total_winning_lot_count >= v_old_registration.max_winning_lot_limit
        and v_old_total_winning_lot_count < v_old_registration.max_winning_lot_limit then
        insert into audit_events (
          tenant_id,
          auction_id,
          lot_id,
          bidder_profile_id,
          auction_registration_id,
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
          p_lot_id,
          v_old_registration.bidder_profile_id,
          v_old_registration.id,
          'bidder',
          p_bidder_user_id,
          'bidder.fell_below_limit',
          jsonb_build_object(
            'currentLeadingLotCount', v_old_registration.current_leading_lot_count,
            'totalWinningLotCount', v_old_registration.total_winning_lot_count,
            'maxWinningLotLimit', v_old_registration.max_winning_lot_limit,
            'readinessStatus', v_old_registration.readiness_status
          ),
          jsonb_build_object(
            'currentLeadingLotCount', v_old_current_leading_lot_count,
            'totalWinningLotCount', v_old_total_winning_lot_count,
            'maxWinningLotLimit', v_old_registration.max_winning_lot_limit,
            'readinessStatus', v_old_readiness_status
          ),
          jsonb_build_object(
            'bidId', v_bid_id,
            'outbidByAuctionRegistrationId', v_registration.id
          ),
          p_request_id
        );
      end if;
    end if;

    v_response := jsonb_build_object(
      'status', 'accepted',
      'bidId', v_bid_id,
      'lotId', p_lot_id,
      'auctionId', p_auction_id,
      'acceptedAmount', p_amount::text,
      'currency', v_auction.currency,
      'currentBidAmount', v_resulting_current_bid::text,
      'nextRequiredBidAmount', v_next_after_accept::text,
      'isCurrentLeader', v_resulting_leader_is_requester,
      'previousLeadingRegistrationChanged', v_previous_leading_registration_changed,
      'winningLotCount', jsonb_build_object(
        'currentLeadingLotCount', v_new_current_leading_lot_count,
        'soldLotCount', v_registration.sold_lot_count,
        'totalWinningLotCount', v_new_total_winning_lot_count,
        'maxWinningLotLimit', v_registration.max_winning_lot_limit,
        'isLimitReached', case
          when v_registration.is_limit_unlimited then false
          else v_new_total_winning_lot_count >= v_registration.max_winning_lot_limit
        end,
        'isLimitUnlimited', v_registration.is_limit_unlimited
      ),
      'softClose', jsonb_build_object(
        'extended', v_soft_close_extended,
        'previousEffectiveCloseAt', v_previous_effective_close_at,
        'effectiveCloseAt', v_new_effective_close_at,
        'extensionCount', v_soft_close_extension_count
      ),
      'message', v_accepted_message
    );
  end;

  update bid_idempotency_keys
  set
    bid_id = case when v_result_status = 'accepted' then v_bid_id else null end,
    result_status = v_result_status,
    response_payload = v_response,
    completed_at = now()
  where tenant_id = v_tenant_id
    and id = v_idempotency.id;

  return v_response;
end;
$$;

revoke all on function place_bid_decide(uuid, uuid, uuid, numeric, text, text, jsonb) from public;
revoke all on function place_bid_decide(uuid, uuid, uuid, numeric, text, text, jsonb) from auctionpro_app;
