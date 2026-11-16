alter table bid_idempotency_keys
  add column request_hash text;

alter table bid_idempotency_keys
  alter column response_payload drop not null;

alter table bid_idempotency_keys
  drop constraint bid_idempotency_result_chk;

alter table bid_idempotency_keys
  add constraint bid_idempotency_result_chk
    check (result_status in ('processing', 'accepted', 'rejected', 'duplicate', 'system_error'));

alter table bid_idempotency_keys
  drop constraint bid_idempotency_completed_chk;

update bid_idempotency_keys
set completed_at = coalesce(completed_at, created_at)
where result_status <> 'processing';

alter table bid_idempotency_keys
  add constraint bid_idempotency_completed_chk
    check (
      (
        result_status = 'processing'
        and response_payload is null
        and completed_at is null
      )
      or (
        result_status <> 'processing'
        and response_payload is not null
        and completed_at is not null
      )
    );

alter table bid_idempotency_keys
  add constraint bid_idempotency_request_hash_chk
    check (request_hash is null or btrim(request_hash) <> '');

create or replace function place_bid(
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
  v_readiness record;
  v_bid_id uuid;
  v_idempotency bid_idempotency_keys%rowtype;
  v_next_required numeric(12,2);
  v_next_after_accept numeric(12,2);
  v_resulting_count integer;
  v_request_hash text;
  v_request_metadata jsonb := coalesce(p_request_metadata, '{}'::jsonb);
  v_response jsonb;
  v_result_status text := 'rejected';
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

  v_request_hash := encode(
    digest(to_char(round(p_amount, 2), 'FM9999999990.00'), 'sha256'),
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

    select *
    into v_readiness
    from recalculate_registration_readiness(v_registration.id);

    select *
    into v_registration
    from auction_registrations
    where tenant_id = v_tenant_id
      and id = v_registration.id
    for update;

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

    if v_readiness.readiness_status <> 'ready' then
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

    if v_lot.current_leading_auction_registration_id is not null then
      v_response := jsonb_build_object(
        'status', 'rejected',
        'reason', 'CURRENT_LEADER_EXISTS',
        'message', 'Competitive bidding is not enabled in this slice.',
        'lotId', p_lot_id,
        'auctionId', p_auction_id,
        'currentBidAmount', v_lot.current_bid_amount::text
      );
      exit bid_decision;
    end if;

    v_resulting_count := v_registration.total_winning_lot_count + 1;

    if not v_registration.is_limit_unlimited then
      if coalesce(v_registration.max_winning_lot_limit, 0) = 0 then
        v_response := jsonb_build_object(
          'status', 'rejected',
          'reason', 'LIMIT_ZERO',
          'message', 'This registration has no approved winning-lot limit.',
          'lotId', p_lot_id,
          'auctionId', p_auction_id
        );
        exit bid_decision;
      end if;

      if v_resulting_count > v_registration.max_winning_lot_limit then
        v_response := jsonb_build_object(
          'status', 'rejected',
          'reason', 'LIMIT_REACHED',
          'message', 'You have reached your approved winning-lot limit for this auction.',
          'lotId', p_lot_id,
          'auctionId', p_auction_id
        );
        exit bid_decision;
      end if;
    end if;

    v_next_required := v_lot.opening_bid_amount;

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
      p_amount,
      v_auction.currency,
      v_lot.current_bid_amount,
      p_amount,
      v_lot.current_leading_auction_registration_id,
      v_registration.id,
      p_idempotency_key,
      p_request_id
    )
    returning id into v_bid_id;

    update lots
    set
      current_bid_amount = p_amount,
      current_leading_bidder_profile_id = v_bidder.id,
      current_leading_auction_registration_id = v_registration.id,
      bid_count = bid_count + 1,
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id;

    update auction_registrations
    set
      current_leading_lot_count = current_leading_lot_count + 1,
      total_winning_lot_count = total_winning_lot_count + 1,
      updated_at = now()
    where tenant_id = v_tenant_id
      and id = v_registration.id;

    perform recalculate_registration_readiness(v_registration.id);

    v_next_after_accept := p_amount + v_lot.minimum_bid_increment;
    v_result_status := 'accepted';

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
    values
      (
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
          'amount', p_amount,
          'currency', v_auction.currency,
          'currentBidAmount', p_amount
        ),
        jsonb_build_object(
          'idempotencyKey', p_idempotency_key,
          'requestMetadata', v_request_metadata
        ),
        p_request_id
      ),
      (
        v_tenant_id,
        p_auction_id,
        p_lot_id,
        v_bidder.id,
        v_registration.id,
        'bidder',
        p_bidder_user_id,
        'bidder.became_leading_bidder',
        jsonb_build_object(
          'lotId', p_lot_id,
          'auctionRegistrationId', v_registration.id,
          'bidderProfileId', v_bidder.id,
          'currentLeadingLotCount', v_registration.current_leading_lot_count + 1,
          'totalWinningLotCount', v_registration.total_winning_lot_count + 1
        ),
        jsonb_build_object(
          'bidId', v_bid_id
        ),
        p_request_id
      );

    v_response := jsonb_build_object(
      'status', 'accepted',
      'bidId', v_bid_id,
      'lotId', p_lot_id,
      'auctionId', p_auction_id,
      'acceptedAmount', p_amount::text,
      'currency', v_auction.currency,
      'currentBidAmount', p_amount::text,
      'nextRequiredBidAmount', v_next_after_accept::text,
      'isCurrentLeader', true,
      'winningLotCount', jsonb_build_object(
        'currentLeadingLotCount', v_registration.current_leading_lot_count + 1,
        'soldLotCount', v_registration.sold_lot_count,
        'totalWinningLotCount', v_registration.total_winning_lot_count + 1,
        'maxWinningLotLimit', v_registration.max_winning_lot_limit,
        'isLimitReached', case
          when v_registration.is_limit_unlimited then false
          else (v_registration.total_winning_lot_count + 1) >= v_registration.max_winning_lot_limit
        end,
        'isLimitUnlimited', v_registration.is_limit_unlimited
      ),
      'message', 'Your bid was accepted.'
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

revoke all on function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb) from public;
grant execute on function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb) to auctionpro_app;
