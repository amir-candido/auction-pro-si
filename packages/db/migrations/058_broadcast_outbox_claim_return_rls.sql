-- A claim atomically transitions a pending row to processing and returns that new row.
-- Under FORCE RLS, the system-function role must be able to read the returned processing row.
alter policy broadcast_outbox_system_function_claim_select
  on broadcast_outbox
  using (
    (status = 'pending' and next_attempt_at <= now())
    or status = 'processing'
  );
