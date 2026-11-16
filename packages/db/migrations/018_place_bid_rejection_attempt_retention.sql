alter function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb)
  rename to place_bid_decide;

revoke all on function place_bid_decide(uuid, uuid, uuid, numeric, text, text, jsonb) from public;
revoke all on function place_bid_decide(uuid, uuid, uuid, numeric, text, text, jsonb) from auctionpro_app;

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
  v_response jsonb;
  v_reason text;
  v_bidder bidder_profiles%rowtype;
  v_registration auction_registrations%rowtype;
  v_auction auctions%rowtype;
  v_attempt_id uuid;
  v_request_metadata jsonb := coalesce(p_request_metadata, '{}'::jsonb);
begin
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    return jsonb_build_object(
      'status', 'rejected',
      'reason', 'MISSING_IDEMPOTENCY_KEY',
      'message', 'Use a bid request key.',
      'lotId', p_lot_id,
      'auctionId', p_auction_id
    );
  end if;

  v_response := place_bid_decide(
    p_auction_id,
    p_lot_id,
    p_bidder_user_id,
    p_amount,
    p_idempotency_key,
    p_request_id,
    v_request_metadata
  );

  if v_response->>'status' <> 'rejected' then
    return v_response;
  end if;

  v_reason := v_response->>'reason';

  v_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;

  if v_tenant_id is null then
    return v_response;
  end if;

  select *
  into v_bidder
  from bidder_profiles
  where tenant_id = v_tenant_id
    and user_id = p_bidder_user_id;

  select *
  into v_registration
  from auction_registrations
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and bidder_profile_id = v_bidder.id;

  if v_reason in ('LIMIT_REACHED', 'AWAITING_REVIEW')
    and coalesce(v_registration.max_winning_lot_limit, 0) = 0
    and not coalesce(v_registration.is_limit_unlimited, false) then
    v_reason := 'LIMIT_ZERO';
  end if;

  v_response := v_response || jsonb_build_object(
    'reason', v_reason,
    'message', case v_reason
      when 'INVALID_AMOUNT' then 'Enter a valid bid amount.'
      when 'INVALID_CURRENCY_PRECISION' then 'Enter a bid amount with no more than two decimal places.'
      when 'MISSING_IDEMPOTENCY_KEY' then 'Use a bid request key.'
      when 'INVALID_IDEMPOTENCY_KEY' then 'Use a valid bid request key.'
      when 'BIDDER_ACCOUNT_NOT_ACTIVE' then 'Your account is not currently eligible to bid.'
      when 'BIDDER_NOT_REGISTERED' then 'You must register for this auction before bidding.'
      when 'TERMS_NOT_ACCEPTED' then 'Please accept the auction terms before bidding.'
      when 'REGISTRATION_PENDING' then 'Your registration is still awaiting approval.'
      when 'REGISTRATION_REJECTED' then 'Your registration was not approved for this auction.'
      when 'BIDDER_BLOCKED' then 'Your bidding access is currently blocked. Please contact the auction team.'
      when 'DEPOSIT_REQUIRED' then 'A deposit is required before you can bid.'
      when 'DEPOSIT_NOT_VERIFIED' then 'Your deposit has not been verified yet.'
      when 'PROOF_PENDING_REVIEW' then 'Your proof of payment is still under review.'
      when 'PROOF_REJECTED' then 'Your proof of payment was not approved.'
      when 'LIMIT_ZERO' then 'Your bidding limit has not been approved yet.'
      when 'LIMIT_REACHED' then 'You have reached your approved winning-lot limit for this auction.'
      when 'AUCTION_NOT_OPEN' then 'This auction is not open for bidding.'
      when 'LOT_NOT_OPEN' then 'This lot is not open for bidding.'
      when 'LOT_CLOSED' then 'This lot has closed.'
      when 'LOT_WITHDRAWN' then 'This lot has been withdrawn.'
      when 'BID_TOO_LOW' then 'Your bid must be at least the next required bid.'
      when 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' then 'This bid request key was already used for a different bid. Please refresh and try again.'
      when 'SYSTEM_ERROR' then 'We could not safely place your bid. Please refresh and try again.'
      else v_response->>'message'
    end
  );

  if v_reason not in (
    'BID_TOO_LOW',
    'LIMIT_ZERO',
    'LIMIT_REACHED',
    'LOT_CLOSED',
    'LOT_WITHDRAWN',
    'BIDDER_BLOCKED',
    'DEPOSIT_NOT_VERIFIED',
    'PROOF_PENDING_REVIEW',
    'PROOF_REJECTED',
    'SYSTEM_ERROR',
    'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST'
  ) then
    return v_response;
  end if;

  select *
  into v_auction
  from auctions
  where tenant_id = v_tenant_id
    and id = p_auction_id;

  insert into bid_attempts (
    tenant_id,
    auction_id,
    lot_id,
    bidder_profile_id,
    auction_registration_id,
    bidder_user_id,
    attempted_amount,
    currency,
    status,
    rejection_reason,
    idempotency_key,
    request_metadata,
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
    'rejected',
    v_reason,
    p_idempotency_key,
    v_request_metadata,
    p_request_id
  )
  returning id into v_attempt_id;

  update bid_idempotency_keys
  set
    bid_attempt_id = v_attempt_id,
    response_payload = v_response
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and lot_id = p_lot_id
    and auction_registration_id = v_registration.id
    and idempotency_key = p_idempotency_key
    and result_status = 'rejected';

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
    'bid.rejected',
    jsonb_build_object(
      'bidAttemptId', v_attempt_id,
      'attemptedAmount', p_amount,
      'currency', v_auction.currency
    ),
    v_reason,
    jsonb_build_object(
      'idempotencyKey', p_idempotency_key,
      'requestMetadata', v_request_metadata
    ),
    p_request_id
  );

  return v_response || jsonb_build_object('bidAttemptId', v_attempt_id);
end;
$$;

revoke all on function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb) from public;
grant execute on function place_bid(uuid, uuid, uuid, numeric, text, text, jsonb) to auctionpro_app;
