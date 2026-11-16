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
    or new.previous_leading_auction_registration_id = new.auction_registration_id
    or new.previous_leading_auction_registration_id = new.resulting_leading_auction_registration_id then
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
