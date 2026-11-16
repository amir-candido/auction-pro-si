create or replace function recalculate_registration_readiness(
  p_auction_registration_id uuid
)
returns table (
  auction_registration_id uuid,
  readiness_status text,
  readiness_blockers text[]
)
language plpgsql
as $$
declare
  v_registration auction_registrations%rowtype;
  v_bidder_status text;
  v_current_tenant_id uuid;
  v_actor_type text;
  v_actor_user_id uuid;
  v_request_id text;
  v_next_status text;
  v_next_blockers text[] := '{}';
begin
  v_current_tenant_id := nullif(current_setting('app.current_tenant_id', true), '')::uuid;

  if v_current_tenant_id is null then
    raise exception 'missing tenant context'
      using errcode = '42501';
  end if;

  select ar.*
  into v_registration
  from auction_registrations ar
  join bidder_profiles bp
    on bp.tenant_id = ar.tenant_id
    and bp.id = ar.bidder_profile_id
  where ar.tenant_id = v_current_tenant_id
    and ar.id = p_auction_registration_id
  for update of ar;

  if not found then
    raise exception 'auction registration not found'
      using errcode = 'P0002';
  end if;

  select bp.status
  into v_bidder_status
  from bidder_profiles bp
  where bp.tenant_id = v_registration.tenant_id
    and bp.id = v_registration.bidder_profile_id;

  if v_bidder_status <> 'active' then
    v_next_status := 'account_issue';
    v_next_blockers := v_next_blockers || array['account_issue'];
  end if;

  if v_registration.manual_blocked or v_registration.registration_status = 'blocked' then
    v_next_status := coalesce(v_next_status, 'blocked');
    v_next_blockers := v_next_blockers || array['manual_blocked'];
  end if;

  if v_registration.registration_status = 'rejected' then
    v_next_status := coalesce(v_next_status, 'rejected');
    v_next_blockers := v_next_blockers || array['registration_rejected'];
  elsif v_registration.registration_status = 'pending' then
    v_next_status := coalesce(v_next_status, 'awaiting_review');
    v_next_blockers := v_next_blockers || array['registration_pending'];
  elsif v_registration.registration_status = 'awaiting_review' then
    v_next_status := coalesce(v_next_status, 'awaiting_review');
    v_next_blockers := v_next_blockers || array['registration_awaiting_review'];
  elsif v_registration.registration_status = 'awaiting_deposit' then
    v_next_status := coalesce(v_next_status, 'awaiting_deposit');
    v_next_blockers := v_next_blockers || array['registration_awaiting_deposit'];
  end if;

  if v_registration.accepted_terms_at is null then
    v_next_status := coalesce(v_next_status, 'awaiting_review');
    v_next_blockers := v_next_blockers || array['terms_not_accepted'];
  end if;

  if v_registration.proof_status in ('requested', 'uploaded', 'pending_review') then
    v_next_status := coalesce(v_next_status, 'awaiting_review');
    v_next_blockers := v_next_blockers || array['proof_awaiting_review'];
  elsif v_registration.proof_status in ('rejected', 'resubmission_requested') then
    v_next_status := coalesce(v_next_status, 'awaiting_review');
    v_next_blockers := v_next_blockers || array['proof_not_approved'];
  end if;

  if v_registration.deposit_status in ('missing', 'proof_uploaded') then
    v_next_status := coalesce(v_next_status, 'awaiting_deposit');
    v_next_blockers := v_next_blockers || array['deposit_missing'];
  elsif v_registration.deposit_status = 'pending_review' then
    v_next_status := coalesce(v_next_status, 'awaiting_review');
    v_next_blockers := v_next_blockers || array['deposit_awaiting_review'];
  elsif v_registration.deposit_status in ('rejected', 'resubmission_requested') then
    v_next_status := coalesce(v_next_status, 'awaiting_review');
    v_next_blockers := v_next_blockers || array['deposit_not_approved'];
  end if;

  if not v_registration.is_limit_unlimited then
    if coalesce(v_registration.max_winning_lot_limit, 0) = 0 then
      v_next_status := coalesce(v_next_status, 'awaiting_review');
      v_next_blockers := v_next_blockers || array['limit_zero'];
    elsif v_registration.total_winning_lot_count >= v_registration.max_winning_lot_limit then
      v_next_status := coalesce(v_next_status, 'limit_reached');
      v_next_blockers := v_next_blockers || array['limit_reached'];
    end if;
  end if;

  v_next_status := coalesce(v_next_status, 'ready');

  update auction_registrations
  set
    readiness_status = v_next_status,
    readiness_blockers = v_next_blockers,
    updated_at = now()
  where tenant_id = v_current_tenant_id
    and id = p_auction_registration_id;

  if v_registration.readiness_status <> v_next_status
    or v_registration.readiness_blockers is distinct from v_next_blockers then
    v_actor_type := coalesce(nullif(current_setting('app.current_actor_type', true), ''), 'system');
    v_actor_user_id := nullif(current_setting('app.current_actor_user_id', true), '')::uuid;
    v_request_id := nullif(current_setting('app.current_request_id', true), '');

    insert into audit_events (
      tenant_id,
      auction_id,
      bidder_profile_id,
      auction_registration_id,
      actor_type,
      actor_user_id,
      action,
      before_state,
      after_state,
      request_id
    )
    values (
      v_registration.tenant_id,
      v_registration.auction_id,
      v_registration.bidder_profile_id,
      v_registration.id,
      v_actor_type,
      v_actor_user_id,
      'registration.readiness_changed',
      jsonb_build_object(
        'readiness_status', v_registration.readiness_status,
        'readiness_blockers', v_registration.readiness_blockers
      ),
      jsonb_build_object(
        'readiness_status', v_next_status,
        'readiness_blockers', v_next_blockers
      ),
      v_request_id
    );
  end if;

  auction_registration_id := v_registration.id;
  readiness_status := v_next_status;
  readiness_blockers := v_next_blockers;
  return next;
end;
$$;

revoke all on function recalculate_registration_readiness(uuid) from public;
grant execute on function recalculate_registration_readiness(uuid) to auctionpro_app;
