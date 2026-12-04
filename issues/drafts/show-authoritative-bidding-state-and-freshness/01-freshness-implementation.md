# Draft: authoritative bidding view and SSE freshness

**Status:** Unpublished local follow-up. This is not authorization to implement. The
[review](../../../docs/evidence/012-freshness-review/freshness-review.md) describes a proposed
PostgreSQL notification approach; its safety and operating assumptions remain unverified.

## Outcome

An authorized bidder sees a current bidding snapshot when recent delivery evidence establishes
freshness. When the application cannot establish freshness, it marks the view stale and disables
new bids until recovery. An already-submitted bid's authorized result remains recoverable.

## Prerequisites and boundaries

- Separately authorize backend implementation. Complete review of the chosen notification,
  marker, timing, permissions and recovery design; verify the actual timing and load bounds.
- An authorized bidding snapshot, bid decision and idempotent replay path, reviewed database
  roles and RLS, and the relevant writer and lock inventory must be available or explicitly scoped
  as dependencies. No approval to invent them follows from this draft.
- Resolve the notification queue's effect on bid availability, marker authenticity, clock and
  failover assumptions, stream revocation and expected load. If the chosen mechanism cannot
  preserve the accepted safeguards, stop and bring an alternative for review.
- Use synthetic data. SSE carries hints; HTTP snapshots and PostgreSQL remain authoritative. No
  periodic client polling, WebSockets, private notification payloads, or email in bid transactions.

## Proposed acceptance criteria and test seams

- A stream is authenticated and authorized using the reviewed identity and database boundaries;
  private snapshots enforce current permissions and ownership. Expired or revoked access ends
  private delivery within the reviewed and tested bound. Test wrong audiences, suspension, role
  revocation, token expiry, queued messages and reconnect through the real access path.
- Every participating change records required refresh intent atomically and reaches the selected
  ordered delivery path. A rollback yields no accepted change or hint. Test real PostgreSQL
  transactions, global account changes and the reviewed bid/close lock interactions. An outbox ID
  alone does not prove commit order.
- Initial load, hints during reads, duplicate messages and overlapping responses cannot cause an
  older snapshot to be treated as current. Show live and enable bidding only after an authorized
  snapshot and recent delivery evidence are reconciled. Test controlled event/read schedules in
  the actual browser-to-API path.
- Listener, API or stream failure, overflow, expired evidence, failed refresh and tab resume cause
  stale status and disable new bids until recovery. Test buffered markers, sleeping tabs, slow
  clients and restart, including an open connection with stalled delivery.
- Measure evidence age conservatively across the full path; a delayed marker must not extend
  freshness. Test time sampling, clock drift and discontinuity, failover and browser scheduling.
  A suspended browser cannot be assumed to run timers; check freshness on resume and immediately
  before accepting a bid action, and keep bidding disabled if time cannot be established.
  The initial targets are a two-second marker interval, two-second commit-to-display under a
  defined load, and eight-second evidence expiry; none is yet a verified guarantee.
- Keep an already-submitted bid's result separately retrievable with current authorization and
  the original idempotency key. A stale view cannot start another bid. Test uncertain response,
  replay, loss of access and recovery.
- Monitor listener failures, queue pressure, delivery lag and stale views. Exercise a notification
  transaction failure and verify bid, audit and intent rollback together; separately verify the
  database's queue-failure behavior in a disposable environment. Test representative peak load,
  reconnect surges and slow clients against agreed limits.
- Record commands, results and limits. Local verification is distinct from deployed verification
  and release acceptance.
