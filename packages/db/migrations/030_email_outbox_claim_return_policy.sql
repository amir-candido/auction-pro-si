create policy email_outbox_system_function_claim_return_select
  on email_outbox
  for select
  to auctionpro_system_functions
  using (
    status = 'processing'
    and processing_started_at is not null
  );
