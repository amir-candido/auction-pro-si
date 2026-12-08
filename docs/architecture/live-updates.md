# Live Updates

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

### Live updates

#### SSE live-update design

**Status:** The live-update protocol needs design review, implementation and verification for the
new system.

The user selected SSE and removed periodic polling as a fallback. The former polling and WebSocket implementation was removed in the restart. Use synthetic data and obtain the required authorization
before deployment or real client data use.

##### Accepted product direction — 2026-11-25

The product owner approved authenticated live connections using the staff or bidder session,
server-side audience checks and ending access on credential expiry or revocation. Show “Live” only
when recent ordered delivery evidence has been reconciled with the authoritative snapshot. Start
testing with a two-second checkpoint interval and eight-second evidence expiry; these are initial
test targets, not measured guarantees. The owner also accepted an initial two-second test target
from commit to display under the tested capacity envelope. Technical review must define and measure
the complete commit-to-display and failure-detection bounds.

If freshness cannot be established, prominently mark the last displayed information potentially
stale and disable bidding. Reconnect automatically with backoff, offer manual retry and restore
bidding only after a fresh snapshot and renewed evidence. Apply the same recovery after a tab
resumes; do not add periodic polling. The server remains authoritative for bid validity and
deadlines even while the display is live. Test delivery failures, missed or delayed updates,
sleeping tabs, slow devices, authorization expiry and revocation, restarts, reconnects and
representative load; alert operators to unhealthy delivery. The detailed proof protocol, its
implementation and release acceptance remain open.

The owner accepted the practical timing direction on 2026-12-04: retain the initial targets
above, and check freshness on browser resume and immediately before submitting a new bid. A browser
that is suspended may not visibly mark the view stale within eight seconds. If the check cannot
establish freshness, disable new bidding and recover with a fresh snapshot and renewed delivery
evidence. Actual end-to-end timing, supported browser behavior and load remain to be measured; the
design review can conclude with those implementation and release blockers recorded.

##### Reviewable implementation proposal

##### Agreed checkpoint direction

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
  eight-second expiry; the two-second commit-to-display test target requires detailed design and measurement. “Live” means caught up through a
  recent checkpoint within the agreed bound.
- On expired evidence, detected gaps, failed refresh or unhealthy delivery, show potentially stale
  information, offer retry and disable bidding until freshness is restored. Reconnect, tab resume
  and delivery restarts require a fresh snapshot and renewed evidence. Alert operators when
  delivery is unhealthy. Server-side bid and deadline validation remains authoritative.

Review and test the complete protocol before implementation, including a maximum time to detect
failure and a safe response if any bound cannot be maintained.

- Add authorized SSE streams to the Node API for the actual bidder and staff journeys. Use
  one multiplexed stream per view where practical. Validate the trusted host and resolve the audience on the server using current resource permissions; public
  hints contain no private bidder, proof or payment information. Review session expiration,
  revocation, origin, credentials and connection limits. Native EventSource cannot send arbitrary
  authorization headers; select a reviewed credential mechanism or fetch streaming.
  Define and test when an established stream loses access after account disablement, staff
  revocation, registration changes or credential expiry, including reconnection and any private
  queued messages. A connection established earlier is not continuing proof of authorization.
- Design bid and close transactions to record required notifications atomically. Review
  a narrow dispatcher that consumes committed notification records, fans hints out to authorized
  streams and handles retries, shutdown, worker failures, bounded queues and outbox cleanup. Do not
  assume a worker delivery status provides browser replay or end-to-end proof.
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


Review is required before changing API route exposure, authentication/authorization, worker grants,
outbox behavior, database functions or infrastructure under the hard stops in `AGENTS.md`. This
proposal requires that review, implementation and release verification.

#### Bidding freshness

SSE provides refresh hints and authorized HTTP snapshots provide authoritative state. Establish
the stream before the initial snapshot. When freshness cannot be established, mark the affected
view stale and disable new bids; if the affected scope is uncertain, disable the whole bidding
view. An already-submitted bid decision remains recoverable through its separately authorized,
idempotent replay. Reconnect and browser resume require recovery. An open socket or heartbeat
alone is insufficient; periodic client polling and WebSockets are outside the approved direction.

The owner accepted initial test targets of two-second checkpoints, two seconds from commit to
display under a tested load envelope, and eight-second freshness-evidence expiry. Check freshness
on browser resume and immediately before submission. Browser suspension prevents an unconditional
on-time UI guarantee; the server independently checks eligibility and deadlines. These are targets,
not measured results. Issue #12 is a completed design review with implementation and release
blockers, not an approved protocol or verified behavior.

A protocol must cover every relevant committed change, including global account and permission
changes, registration, terms, cross-lot limits, bids, schedules and outcomes. Required refresh
intent commits with the business change. A generated outbox ID does not establish commit order.
Delivery evidence must follow covered hints through the same ordered path, include idle periods,
and be related to a snapshot known to include the covered commits. Preserve hints during reads,
coalesce safely and prevent late responses from replacing newer state. No snapshot that started
before a checkpoint can be assumed to include that checkpoint's commits.

Account for upstream lag, buffering, clock uncertainty and browser suspension when measuring
evidence age; receipt time alone is insufficient. A gap, lost listener or stream, restart,
overflow, failed snapshot or expired evidence must invalidate the affected view and trigger
recovery. Bound slow clients and handle authorization and revocation on private streams, including
idle streams. Close streams on token expiry and reauthorize snapshots; never put tokens in URLs or
logs or private data in refresh hints. Specify and verify stream-revocation timing separately from
the five-minute target for new requests.

The review considered PostgreSQL `LISTEN`/`NOTIFY`, logical decoding and a shared ordering lock;
none is approved. Its first candidate uses broad generic invalidations, transactional durable
intent and notifications, a listener per process or proven fan-out, ordered hints and single-use
markers, followed by a fresh authorized primary-database snapshot. Hints received during the read
keep the view dirty; a later marker renews evidence only after preceding hints are reconciled. On
listener loss, discard prior evidence and recover rather than assuming missed notifications replay.
Broad invalidation may create excessive snapshot load. Marker origin and resistance to forgery,
copying and delayed delivery, all-writer coverage, ordering, clock bounds and recovery remain
unproven. A notification queue failure can abort a transaction using `NOTIFY`; test atomic rollback
and operational response before relying on the candidate.

The timing candidate combines a database marker timestamp and an authorized snapshot's database
time sample with browser elapsed time and a tested uncertainty allowance. Clock changes, failover,
sleep and elapsed-clock behavior can invalidate its assumptions; detecting those conditions and
proving a conservative bound remain open. Sustained changes must not falsely restore freshness,
and capacity tests must establish whether recovery can complete within the intended workload.

Use synthetic end-to-end tests across browser, proxy, service and database for commits before and
during stream establishment and reads; delayed or reordered responses and markers; duplicated or
lost hints; queue pressure, rollback, restart and reconnection; sleep and resume; clock changes;
private-access revocation; and cross-lot changes. Measure actual commit-to-display, failure
detection and load. No database, browser-path, security or capacity checks ran in the review.


