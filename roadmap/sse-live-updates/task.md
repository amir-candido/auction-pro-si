> **Task:** Review and implement SSE-driven live updates without periodic polling or WebSockets.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/decisions/single-instance-client-deployment.md`, `docs/decisions/single-instance-extraction-inventory.md`, `docs/reviews/open-findings.md`.

The user selected SSE and removed periodic polling as a fallback. Existing polling and WebSocket
code is legacy and has not yet been replaced. First complete the clean local baseline with synthetic
data. Do not deploy or use real client data.

## Reviewable implementation proposal

- Add authorized SSE streams to the local Node API for the actual bidder and staff journeys. Use
  one multiplexed stream per view where practical. Resolve tenant and audience on the server; public
  hints contain no private bidder, proof or payment information. Review session expiration,
  revocation, origin, credentials and connection limits. Native EventSource cannot send arbitrary
  authorization headers; select a reviewed credential mechanism or fetch streaming.
- Preserve the bid and close transactions and the existing transactional broadcast enqueue. Review
  a narrow local dispatcher that consumes committed outbox records, fans hints out to authorized
  streams and handles retries, shutdown, worker failures, bounded queues and outbox cleanup. Do not
  assume the current AWS worker or its delivery status provides browser replay or end-to-end proof.
  Resolve how a process restart or lost event makes every affected client stale or forces resync.
- Use hints to trigger coalesced authorized HTTP snapshots. Establish the stream before fetching its
  initial snapshot, queue hints while fetching, and refresh again if a hint arrives during the read;
  prove this ordering and reconnect recovery in tests. Reconnect after failures with backoff and
  obtain a fresh snapshot. Show stale state when a stream, dispatcher or snapshot is unhealthy;
  heartbeat alone does not prove event delivery. Define how end-to-end delivery health is detected
  even when a socket remains open, without periodic client polling.
- Preserve effective-close behavior and server-side bid validation. Do not treat SSE payloads,
  browser state or dispatcher memory as authoritative. Handle finalizing, soft close, duplicate and
  delayed hints, failed reads, suspended tabs and authorization expiry. Document what users can do
  while the stream is unavailable; no periodic polling fallback.
- Configure the reviewed proxy for streaming, no buffering, timeouts and heartbeats. Test connection
  limits, slow clients, reconnect storms, cross-tenant and private-data isolation, committed bid and
  close delivery, rollback, snapshot races, dispatcher and API restart, and stale-state behavior.
  Verify actual authenticated browser wiring, not only helper tests. Load-test representative traffic.
- Remove legacy polling and WebSocket paths only as the corresponding working SSE paths are verified;
  account for all remaining consumers, tests, configuration, dependencies and outbox retention.
  Record migration and rollback behavior. Do not silently disable event production or leave an
  unbounded queue.

Review is required before changing API route exposure, authentication/authorization, worker grants,
outbox behavior, database functions or infrastructure under the hard stops in `AGENTS.md`. This
task is a proposed design for that review, not evidence that SSE is implemented or production-ready.
