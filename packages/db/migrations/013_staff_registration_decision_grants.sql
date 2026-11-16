grant update (
  registration_status,
  manual_blocked,
  manual_block_reason,
  manual_blocked_at,
  manual_blocked_by_user_id,
  reviewed_by_user_id,
  reviewed_at,
  updated_at
) on auction_registrations to auctionpro_app;
