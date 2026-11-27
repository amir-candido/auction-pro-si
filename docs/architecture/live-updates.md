[Architecture overview](../Architecture.md) | [Active feature](../../specs/001-tenant-free-transition/spec.md)

# Architecture: SSE live-update design for review

**Transition:** Tenant-scoped references describe the legacy model. The target uses installation
and resource authorization without tenant selection; the detailed live-update protocol still needs
review and verification.

The user selected SSE and removed periodic polling as a fallback. Existing polling and WebSocket
code is legacy and awaits replacement. Use synthetic data and obtain the required authorization
before deployment or real client data use.

### Accepted product direction — 2026-11-25

The product owner approved authenticated live connections using the staff or bidder session,
server-side audience checks and ending access on credential expiry or revocation. Show “Live” only
when recent ordered delivery evidence has been reconciled with the authoritative snapshot. Start
testing with a two-second checkpoint interval and eight-second evidence expiry; these are initial
test targets, not measured guarantees or an approved end-to-end latency bound. Technical review
must define and measure the complete commit-to-display and failure-detection bounds.

If freshness cannot be established, prominently mark the last displayed information potentially
stale and disable bidding. Reconnect automatically with backoff, offer manual retry and restore
bidding only after a fresh snapshot and renewed evidence. Apply the same recovery after a tab
resumes; do not add periodic polling. The server remains authoritative for bid validity and
deadlines even while the display is live. Test delivery failures, missed or delayed updates,
sleeping tabs, slow devices, authorization expiry and revocation, restarts, reconnects and
representative load; alert operators to unhealthy delivery. The detailed proof protocol, its
implementation and release acceptance remain open.

### Reviewable implementation proposal

### Agreed checkpoint direction

The user agreed to ordered delivery checkpoints as the direction for freshness evidence. The design
contract requires technical review, implementation and release acceptance:

- Record each relevant change and its notification atomically in the business transaction. Deliver
  committed changes in an order supporting checkpoints that cover every relevant earlier commit.
  Allocation order is insufficient because transactions can commit out of order. A PostgreSQL
  commit-ordered change stream is one candidate, subject to review of permissions, operations,
  recovery, retention and alternatives.
- Send checkpoints through the same ordered dispatch, fan-out and browser stream as the hints they
  cover. Define the cursor, subscription handoff, audience filtering, checkpoint generation and
  proof, including idle periods, duplicates, gaps and restarts. A full or failed queue must invalidate
  the stream or force resync, never silently drop hints while continuing to certify delivery. A
  separate heartbeat cannot establish delivery health.
- Establish the stream before the initial authoritative snapshot and reconcile hints received
  during and after the read. Show “Live” only when an unexpired checkpoint is reconciled with the
  snapshot and all earlier hints have been handled. Coalesce refreshes safely; if a hint arrives
  during a read, refresh again as needed. Define how stale snapshot responses are discarded.
- Set and verify an end-to-end freshness bound, accounting for commit-to-dispatch lag, buffering,
  checkpoint age, browser delivery and snapshot completion. An old buffered checkpoint must not
  renew confidence. The approved initial test targets are a two-second checkpoint interval and
  eight-second expiry; end-to-end bound selection and measurement remain open. “Live” means caught up through a
  recent checkpoint within the agreed bound.
- On expired evidence, detected gaps, failed refresh or unhealthy delivery, show potentially stale
  information, offer retry and disable bidding until freshness is restored. Reconnect, tab resume
  and delivery restarts require a fresh snapshot and renewed evidence. Alert operators when
  delivery is unhealthy. Server-side bid and deadline validation remains authoritative.

Review and test the complete protocol before implementation, including a maximum time to detect
failure and a safe response if any bound cannot be maintained.

- Add authorized SSE streams to the local Node API for the actual bidder and staff journeys. Use
  one multiplexed stream per view where practical. Validate the trusted host and resolve the audience on the server without selecting a tenant; public
  hints contain no private bidder, proof or payment information. Review session expiration,
  revocation, origin, credentials and connection limits. Native EventSource cannot send arbitrary
  authorization headers; select a reviewed credential mechanism or fetch streaming.
  Define and test when an established stream loses access after account disablement, staff
  revocation, registration changes or credential expiry, including reconnection and any private
  queued messages. A connection established earlier is not continuing proof of authorization.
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
  limits, slow clients, reconnect storms, installation separation and private-data authorization, committed bid and
  close delivery, rollback, snapshot races, dispatcher and API restart, and stale-state behavior.
  Verify actual authenticated browser wiring, not only helper tests. Load-test representative traffic.
- Remove legacy polling and WebSocket paths only as the corresponding working SSE paths are verified;
  account for all remaining consumers, tests, configuration, dependencies and outbox retention.
  Record migration and rollback behavior. Do not silently disable event production or leave an
  unbounded queue.

Review is required before changing API route exposure, authentication/authorization, worker grants,
outbox behavior, database functions or infrastructure under the hard stops in `AGENTS.md`. This
proposal requires that review, implementation and release verification.


