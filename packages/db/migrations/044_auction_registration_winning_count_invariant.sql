alter table auction_registrations
  add constraint auction_registration_winning_lot_count_invariant_chk
  check (
    current_leading_lot_count >= 0
    and sold_lot_count >= 0
    and total_winning_lot_count = current_leading_lot_count + sold_lot_count
  ) not valid;

alter table auction_registrations
  validate constraint auction_registration_winning_lot_count_invariant_chk;
