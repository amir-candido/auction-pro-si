create policy email_outbox_system_function_select
  on email_outbox
  for select
  to auctionpro_system_functions
  using (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
  );
