create policy email_outbox_system_function_recovery_select
  on email_outbox
  for select
  to auctionpro_system_functions
  using (
    status = 'processing'
    and processing_started_at < now() - interval '5 minutes'
  );

create policy email_outbox_system_function_recovery_update
  on email_outbox
  for update
  to auctionpro_system_functions
  using (
    status = 'processing'
    and processing_started_at < now() - interval '5 minutes'
  )
  with check (
    status = 'retrying'
    and processing_started_at is null
  );
