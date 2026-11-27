[Architecture overview](../Architecture.md) | [Active feature](../../specs/001-tenant-free-transition/spec.md)

# AuctionPro Lot Closing Transaction Specification

**Transition:** Tenant identifiers, context and policies in this specification and its examples
describe the legacy implementation, not the tenant-free target. Review replacement authorization,
worker access and transaction boundaries before changing implementation; preserve close correctness
and audit. See the [architecture overview](../Architecture.md#proposed-application-boundaries).

**Status:** Proposed detailed transaction design; reconciliation and review remain open.  
**Original document:** AuctionPro Lot Closing Transaction Specification  
**Rewritten date:** July 1, 2026  
**Primary audience:** Backend engineering, database engineering, QA, security, SRE, and implementation partners  
**Related documents:** Single-instance client deployment decision; AuctionPro Database Schema and RLS Design; AuctionPro `place_bid(...)` Transaction Specification

**Navigate:** [state and finalizing](#4-lot-state-model) · [worker](#6-worker-architecture) ·
[function boundaries](#8-database-function-boundaries) · [locking](#12-locking-strategy) ·
[outcomes](#14-sold-outcome) · [failure handling](#21-failure-handling) · [tests](#24-required-tests)

---

### 1. Executive Decision

Lot closing is the second major correctness boundary in AuctionPro, after bid placement.

For the product, AuctionPro closes lots through a scheduled server-side worker backed by PostgreSQL transactions. The worker runs frequently, finds due open lots, finalizes each due lot as `sold` or `passed`, updates auction status, recalculates bidder readiness where needed, writes audit events, and creates durable notification outbox rows.

The close worker does **not** decide whether a late bid should be accepted. That decision belongs to `place_bid(...)`. If the bid decision time is at or after the applicable deadline, `place_bid(...)` must reject it as `LOT_CLOSED`, regardless of whether the close worker has persisted the final outcome. See the [bid decision-time contract](bid-transaction.md#10-canonical-transaction-flow).

This design intentionally separates two concerns:

```text
place_bid(...): bid correctness and close-time enforcement
reviewed close-worker interfaces: eventual persistence of final lot outcomes
```

The database remains the durable source of truth for accepted bids, current lot state, final winners, final sale amounts, winning-lot counts, audit events, and email outbox rows.

---

### 2. Canonical product Decisions Resolved by This Rewrite

This rewrite resolves ambiguity from the broader spec set.

```text
The close worker runs once per minute for the product.
The close worker uses database server time, not browser time or worker host time.
The stored lots.status column does not contain finalizing.
FINALIZING is a derived read/display state.
A lot with at least one accepted bid closes as sold.
A lot with no accepted bids closes as passed.
Advanced reserve-price behavior is not part of product lot closing.
Withdrawn is a staff action, not an automatic close-worker outcome.
Winning-lot counts live on auction_registrations.
Sold lots remain counted toward winning-lot limits.
Passed and withdrawn lots do not count toward winning-lot limits.
Close-worker mutations must be RLS-safe and auditable.
The worker role must not receive broad direct access to application tables.
Notification failure must not change lot outcome.
```

---

### 3. Non-Negotiable Engineering Principles

#### 3.1 Server time is authoritative

AuctionPro must use server-side time for bid close-time enforcement and lot finalization.

The frontend countdown is only a display aid. Browser time, network latency, and client-side timers must not determine whether a bid is accepted or whether a lot is closed.

#### 3.2 PostgreSQL is the durable source of truth

PostgreSQL owns:

```text
accepted bid history
current lot state
final lot outcome
final winner
final sale amount
auction status
winning-lot counts
audit events
email_outbox rows
```

logs, worker process state, HTTP responses, browser state, SSE refresh hints, and future
read models are not the source of truth.

#### 3.3 Closing must be idempotent

The close process must be safe if:

```text
the scheduled worker retries
two worker invocations overlap
a worker times out and retries
support manually retries a close
the same lot is selected more than once
```

Calling the close function twice for the same already-final lot must not double-increment sold counts, double-create winner notifications, or rewrite final outcomes.

#### 3.4 Closing must be visible

If a lot cannot be finalized promptly, staff must be able to see the issue. AuctionPro must not silently leave lots in an ambiguous state.

#### 3.5 Notification failure must not affect auction outcome

Email and notification work is represented by durable `email_outbox` rows. If the email worker fails, the lot remains sold, passed, or withdrawn according to the finalized database state.

---

### 4. Lot State Model

#### 4.1 Stored lot statuses

AuctionPro stored `lots.status` values are:

```text
draft
published
open
sold
passed
withdrawn
archived
```

#### 4.2 Derived display statuses

The read API may return derived display statuses such as:

```text
upcoming
open
closing
finalizing
sold
passed
withdrawn
archived
```

`finalizing` must never be stored in `lots.status`.

#### 4.3 Effective close time

Each lot has:

```text
scheduled_close_at
effective_close_at
soft_close_extension_count
```

For the product:

```text
effective_close_at = the current deadline, initially scheduled_close_at and updated by qualifying accepted bids
```

Only accepted bids may extend `effective_close_at`. Rejected bids, duplicate requests, invalid requests, and system-error attempts must not extend the close time.

---

### 5. Derived `FINALIZING` Behavior

#### 5.1 Definition

The read API must derive `finalizing` when:

```sql
lots.status = 'open'
and database_server_now >= lots.effective_close_at
```

The response should communicate:

```json
{
  "storedStatus": "open",
  "displayStatus": "finalizing",
  "canAcceptBids": false,
  "message": "This lot is closing. Final result is being confirmed."
}
```

#### 5.2 User-facing behavior

During `finalizing`:

```text
bid button is disabled
countdown shows closed/finalizing
SSE updates and snapshot recovery continue; stale state is visible if recovery fails
bid API rejects new bids as LOT_CLOSED
staff dashboard shows finalizing/closing
lot eventually changes to sold, passed, or withdrawn
```

#### 5.3 Why this matters

The worker runs on a one-minute schedule. Therefore, a lot may briefly be stored as:

```text
status = open
now >= effective_close_at
```

The UI must not show that lot as truly open. `FINALIZING` closes this user-experience gap while keeping the stored state simple and durable.

---

### 6. Worker Architecture

**Agreed operating model:** Process one lot per database transaction, with a bounded run able to
process multiple lots. This decision is agreed; implementation, detailed review and release
acceptance remain open. The former batch function and selection recipes did not implement this
contract: exception handling inside one transaction does not independently commit each lot.

- Discover apparently due lots in deterministic, oldest-deadline-first order. Discovery identifies
  candidates, not final decisions or reservations; deadlines and eligibility can change. Use a
  narrow, reviewed database interface and permissions.
- Attempt each candidate at most once per run, including skipped and failed candidates. Continue
  to other candidates and ensure selection makes progress under sustained backlog and overlapping
  workers. Retry unresolved lots in later runs; record safe structured reasons and alert on repeated
  failures and overdue backlog.
- For each lot, acquire the locks required by the reviewed protocol and recheck current auction and
  lot state and applicable deadlines. Persist a sold or passed outcome as appropriate, with the
  associated count and readiness changes. Commit the final outcome, audit events and notification
  outbox entries together; roll them all back on failure. A retry after another worker has finalized
  the lot must be harmless and must not duplicate outcomes, audit events or notifications.
- Bound each run by its configured work limit and shutdown deadline. Stop taking new work in time
  to finish or roll back the current transaction safely; a later run resumes remaining work.
- Coordinate bidding, closing and relevant staff and auction status changes using one reviewed
  end-to-end locking protocol. Apply the agreed bid decision-time rule: a decision before the
  applicable deadline may commit afterward; a bid decided at or after it is rejected. Closing must
  observe accepted bids and qualifying deadline extensions. The exact lock order and applicable
  deadlines remain subject to review across all affected operations.
- Show due, unfinalized lots as finalizing, a derived display state rather than a stored lot status,
  and reject late bids independently of worker completion.
  Monitor backlog count, oldest age and repeated failures. Notification delivery is separate from
  the closing transaction and cannot undo an outcome.
- Apply the agreed [auction lifecycle](auction-rules.md#7-auction-open-rules): after the first lot closes, move an
  open auction to `closing` if other active lots remain unfinished; once all active lots have final
  outcomes or are withdrawn, move it to `closed`. If the first lot is also the last, transition
  directly to `closed`. Eligible open lots continue accepting bids during `closing` before their
  applicable deadlines. Coordinate these transitions using the reviewed shared protocol.

Before implementation, review the selection interface, worker permissions, lock order, deadlines,
timeouts and shutdown behavior. Verify independent commits, safe retries, skipped and repeatedly
failing lots, progress under backlog, overlapping workers, bid contention across the deadline,
extensions, staff mutations, shutdown, audit and outbox consistency, and backlog visibility.

#### 6.1 Schedule

Use:

```text
scheduled close worker
rate: once per minute
PostgreSQL function-backed close process
```

The worker must be safe to run concurrently. Correctness must not depend on there being only one worker invocation. This scheduled server-side work is distinct from prohibited periodic client polling. The scheduling adapter and operational behavior require review against the agreed deployment direction.

#### 6.2 product batch size

Recommended starting batch size:

```text
50 due lots per invocation
```

This sizing example requires review before use as a pilot limit or acceptance target. Assess the work bound against backlog, fairness and shutdown behavior.

#### 6.3 Responsibilities

Each worker run should:

```text
find due open lots
discover candidates through a narrow reviewed interface
attempt each candidate at most once per run in a separate transaction
finalize due lots as sold or passed
update winning-lot count components where required
recalculate bidder readiness where required
update auction status where required
write audit events
insert email_outbox rows with dedupe keys
return structured summary metrics
log structured results
```

#### 6.4 Non-responsibilities

The close worker must not:

```text
accept or reject bids
send email directly
call SES directly
call payment processors
call external integrations
perform reserve-price logic in product
change bidder deposit decisions
silently override staff actions
```

---

### 7. RLS-Safe Worker Pattern

Tenant context in this section is a legacy implementation requirement. In the target, assess each
worker interface, grant and applicable resource policy individually; keep narrow discovery and
mutation, audit, safe ownership and search paths. Whether any transaction context remains is open.

#### 7.1 Problem

AuctionPro enforces tenant isolation with PostgreSQL Row-Level Security. Normal request handlers always operate inside one tenant context using `SET LOCAL app.current_tenant_id`.

The existing close worker discovers due lots without a preselected tenant context. Each client
installation is intended to contain one tenant, but this discovery path must not become a
general-purpose bypass path.

#### 7.2 Required pattern

Use restricted, reviewed discovery and per-lot mutation interfaces. Their signatures and transaction
boundaries remain open; review the former `close_due_lots(...)` batch entry point against them.

Rules:

```text
auctionpro_worker must not receive broad direct table DML grants.
auctionpro_worker receives EXECUTE only on approved worker functions.
The due-lot discovery path must return narrow summaries, not arbitrary tenant data.
Tenant-owned mutations must set tenant context before changing rows.
Every final outcome must write audit_events.
Request API roles must not be able to call worker-only functions.
```

#### 7.3 Function ownership

For tenant-unscoped discovery, a narrow `SECURITY DEFINER` function is a candidate subject to review; do not assume the former batch function is the approved interface. Any such function must use a no-login owner with only the privileges needed for its specific operation and a safe fixed search path.

This is an exception path, not a general RLS bypass model.

Requirements:

```text
function owner is no-login
function has only the privileges needed for its reviewed discovery or mutation purpose
function uses a safe fixed search path
function does not expose arbitrary table rows
function logs request_id and invocation identity
function sets tenant context before tenant-owned mutations
function returns only counts and compact result summaries
application runtime roles cannot execute it
```

Do not implement a broad policy such as:

```text
if app.current_actor_type = 'system' then allow all rows
```

That pattern is too easy to misuse from request handlers.

---

### 8. Database Function Boundaries

#### 8.1 Worker entry point

The former single `close_due_lots(...)` entry point assumed a batch within one transaction and
cannot independently commit each lot. Discovery and per-lot interfaces, their ownership and grants
must be reviewed together with the [operating model](#6-worker-architecture); no replacement
signature is approved here.

#### 8.2 Tenant-scoped close helper (legacy)

This helper and its tenant context describe the existing model. The target interface must preserve
narrow worker access, authorization, close correctness and audit without tenant selection.

Illustrative tenant-scoped helper; its signature and grants require review:

```sql
create function close_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_request_id text default null
)
returns jsonb
language plpgsql;
```

`close_lot(...)` assumes tenant context has already been set:

```sql
set local app.current_tenant_id = '<tenant-id>';
set local app.current_actor_type = 'system_worker';
set local app.current_request_id = '<worker-request-id>';
```

It must not accept `tenant_id` as a normal argument for tenant-scoped mutation.

#### 8.3 Manual staff functions

Manual staff actions use separate functions:

```sql
withdraw_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_staff_user_id uuid,
  p_reason text
)
```

Optional later:

```sql
manual_pass_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_staff_user_id uuid,
  p_reason text
)
```

Manual staff actions require authenticated staff authorization and must not be callable by the system worker as a substitute for automatic close behavior.

---

### 9. Due Lot Selection

#### 9.1 Due lot definition

A lot is due for automatic closing when:

```text
lots.status = 'open'
lots.effective_close_at <= database_server_now
```

#### 9.2 Selection interface under review

The former `FOR UPDATE SKIP LOCKED` batch query only avoided selecting the same locked row at the
same moment. It did not establish per-run exclusion, independent commits, or progress past
repeatedly skipped or failed lots. Discovery must support the [agreed operating model](#6-worker-architecture);
review its interface, permissions and fairness together with shared locking. No replacement query
is approved here.

#### 9.3 Deterministic ordering

Always use deterministic ordering:

The tenant sort key below is legacy. The replacement must retain deterministic ordering and be
reviewed for fairness and lock behavior without relying on a tenant identifier.

```text
effective_close_at
then tenant_id
then auction_id
then lot_id
```

This improves repeatability and reduces unexpected lock behavior.

---

### 10. `close_due_lots(...)` Behavior

The former batch loop was removed because exception handling inside one transaction does not
independently commit each lot. A bounded run discovers candidates and attempts each at most once,
using a separate transaction per lot; failures must not prevent progress to other candidates. The
interface and failure-reporting mechanism remain subject to review.

Review discovery ordering and fairness under backlog, per-run exclusion of skipped and failed
candidates, work bounds, transaction ownership, retries and safe shutdown. Security and database
review must decide whether any resource context is needed for each mutation, function ownership and
safe search paths, and the minimum grants for worker and request roles. Record the approved
interfaces and permissions here before implementation; no broad tenant-table access is authorized.

#### 10.2 Example result

```json
{
  "status": "completed",
  "requestId": "worker-request-id",
  "processed": 42,
  "sold": 31,
  "passed": 11,
  "skipped": 0,
  "failed": 0
}
```

#### 10.3 Failure isolation

A single problematic lot must not prevent progress on other candidates. Each lot transaction commits or rolls back independently; review how failures are reported after rollback.

For each failed lot, record:

```text
tenant_id
auction_id
lot_id
failure reason
request_id
```

Where possible, insert an `audit_events` row such as `lot.close_failed` or a system operational event. If the transaction context cannot safely write audit history, the worker must at minimum emit structured logs and operational metrics through the reviewed monitoring design.

---

### 11. `close_lot(...)` Behavior

#### 11.1 High-level flow

The following illustrates responsibilities. Approve the lock order and implementation through review;
read current state and applicable deadlines under the [shared reviewed protocol](#close-timing-and-shared-lock-review).

```text
1. Resolve tenant context from current_setting('app.current_tenant_id').
2. Lock the lot row.
3. Confirm the lot exists.
4. Confirm the lot is still open.
5. Confirm the effective close time has passed.
6. Load and lock the auction row.
7. Determine whether an accepted bid/current leader exists.
8. If a current leader exists, mark the lot sold.
9. If no current leader exists, mark the lot passed.
10. Recalculate affected winning-lot counts and readiness.
11. Insert audit events.
12. Insert email_outbox rows.
13. Update auction status if applicable.
14. Return deterministic JSON.
```

#### 11.2 Tenant context

The function must fail as a programming/configuration error if tenant context is missing.

```sql
v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;
```

If missing, raise an exception. Do not silently close a lot without tenant context.

---

### 12. Locking Strategy

The individual examples below require a shared order across bids, close workers and staff actions. The [shared review](#close-timing-and-shared-lock-review) must resolve
the protocol before implementation.

#### 12.1 Lot lock

```sql
select *
into v_lot
from lots
where tenant_id = current_setting('app.current_tenant_id')::uuid
  and auction_id = p_auction_id
  and id = p_lot_id
for update;
```

This prevents simultaneous finalization or conflicting staff actions from mutating the same lot at the same time.

#### 12.2 Auction lock

Lock the auction row before updating auction status:

```sql
select *
into v_auction
from auctions
where tenant_id = v_tenant_id
  and id = p_auction_id
for update;
```

#### 12.3 Registration lock and advisory lock

If the lot has a current leading auction registration, acquire a transaction-scoped advisory lock before changing that registration's counts.

```sql
perform pg_advisory_xact_lock(
  hashtextextended(v_lot.current_leading_auction_registration_id::text, 0)
);
```

Then lock the registration row:

```sql
select *
into v_winner_registration
from auction_registrations
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = v_lot.current_leading_auction_registration_id
for update;
```

This illustrates a possible protection for count changes; consistency with bidding and staff operations depends on the reviewed end-to-end protocol.

#### 12.4 Lock order

**Illustrative, pending end-to-end review:** Do not assume this order is safe across bids, closing
and staff mutations until the shared locking protocol has been reviewed.

The shared order for lot, auction, advisory and registration locks remains open for review.
Do not update counts without the protections determined by the shared review.

> **Review update:** The effective bid, close and batch paths have conflicting lock orders that must
> be replaced before the target protocol is implemented. The [external feedback assessment](database-and-rls.md#assessment-of-external-postgresql-feedback)
> records the proposed isolation and retry baseline, limits of the advisory-root and claim suggestions,
> and remaining review and concurrency tests. The auction-wide direction is agreed; no complete replacement protocol is approved or verified.

#### Close timing and shared lock review

**Updated owner decision, 2026-11-27:** Bid and close transactions will serialize on the existing
auction row, superseding the advisory-lock direction described in the historical review below.
Discover candidates without retaining lot locks and finalize each in its own transaction. The
complete lock order and implementation remain open for verification.

The agreed [auction lock direction](bid-transaction.md#agreed-auction-lock-direction) uses the same
exclusive transaction-scoped advisory lock for bids, closing and other participating auction changes
in both soft-close modes. Discover candidates without retaining a conflicting lot lock; for each
candidate, start a separate transaction, acquire the auction lock first, then acquire the reviewed
lot and registration locks and re-read state and the applicable deadline. Finalize the outcome,
counts, lifecycle, audit and outbox atomically only if still due; otherwise safely skip. Concurrent
workers may discover the same candidate and must recheck. Review progress, fairness, all implicit
locks, access boundaries and retries; this direction is not a complete approved implementation.

After acquiring all locks required by the reviewed protocol, close must re-read current lot and
auction state and the applicable deadline and evaluate due status using appropriate database time.
A candidate found earlier may no longer be due. Closing must wait for an accepted pre-deadline bid
to commit or roll back, then observe its committed bid and any extension; a bid whose decision waits
until the deadline or later is rejected. Coordinate concurrent workers, withdrawals, configuration
changes and first/last lot status transitions under the same protocol.

Backend/database and auction-domain review must decide lock acquisition order, fresh reads,
lot and auction trailing deadlines, database clock semantics, timeouts and retries across bid,
close and staff paths. Record the resulting protocol here and in the [bid contract](bid-transaction.md#bid-timing-and-lifecycle-questions-for-review).
PostgreSQL `now()` is transaction-start time: it cannot be assumed to represent time after a lock
wait. Timestamp assignments in outcome examples have a different purpose and require contextual
review; they are not automatically deadline decisions.

**Synthetic bid/close timing evidence, 2026-11-26 (agent).** With migrations 001–074 and soft
close disabled, a bid decided before the lot deadline was held uncommitted while a direct close
started and blocked. After the deadline, the bid committed; the waiting close returned
`LOT_NOT_DUE`, leaving finalization for a later attempt. The source close checks the deadline with
transaction-start `now()`. The barrier case in `place-bid-function.test.js` expects the close to
observe the committed winner and finalize using post-lock time and remains TODO on the source
implementation. This is evidence for that timing requirement, not verification of either
soft-close mode, batch selection, or the proposed shared lock graph.

The [bid protocol review increment](bid-transaction.md#agreed-auction-lock-direction) proposes a
shared installation-wide revocation gate followed by the exclusive auction lock for each close
transaction. Candidate discovery must not retain a lot lock while waiting for the auction lock;
after acquisition, re-read current due status and outcome, and finalize once or skip. This candidate
does not yet verify the complete lock graph, worker interface, timing, retries or either closing mode.

**Worker interface review, 2026-11-27 (agent).** The current worker calls
`close_due_lots(limit, request_id)` once, and its returned summary drives metrics and broadcast
wakeups. The function selects up to 50 due lots `FOR UPDATE SKIP LOCKED` and invokes `close_lot`
inside the same transaction. Its per-lot exception blocks do not commit successful lots separately:
an outer rollback undoes the whole batch. A replacement that only changes the worker's loop to
call this function with a limit of one would still take a lot lock before the auction lock, and
could repeatedly choose a failing candidate. It would not establish the reviewed lock order or
fair progress.

The replacement interface must instead discover bounded candidate identifiers without retaining
lot locks, attempt each candidate in a separate transaction, and recheck due state after the
shared gate and auction lock. A candidate that fails or is skipped must not be selected repeatedly
within the same invocation; bound attempts and retain a visible failure for later retry. Preserve
the summary's counts, per-lot results, overdue signal and request attribution. Publish wakeups
only for results whose transaction committed; a lost response requires durable state-based recovery
and idempotent outbox delivery. Preserve worker-only execution and audit the change to discovery
privileges. Tests must cover one failed candidate followed by another, rollback after an earlier
commit, overlapping workers, extension between discovery and close, bounded repeated failure and
wakeup behavior. This is an interface proposal, not an implemented or verified replacement.

---

### 13. Skip Conditions

`close_lot(...)` must be idempotent and return structured skip reasons.

#### 13.1 Lot not found

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_FOUND"
}
```

#### 13.2 Lot already final

If `lots.status` is one of:

```text
sold
passed
withdrawn
archived
```

Return:

```json
{
  "status": "skipped",
  "reason": "LOT_ALREADY_FINAL",
  "lotStatus": "sold"
}
```

#### 13.3 Lot not open

If the lot is `draft` or `published`, return:

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_OPEN",
  "lotStatus": "published"
}
```

#### 13.4 Lot not due

If the effective close time has not passed:

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_DUE",
  "effectiveCloseAt": "2026-07-01T21:01:00Z"
}
```

---

### 14. Sold Outcome

The following outcome mutations illustrate fields; the executable transaction and lock protocol
require review. Sold and passed outcomes use the [close contract](#6-worker-architecture);
withdrawal is an authorized staff action coordinated through the same shared review.

#### 14.1 Sold condition

For the product, a lot closes as sold when:

```text
lot.status = 'open'
lot.effective_close_at <= database_server_now
lot.current_bid_amount is not null
lot.current_leading_bidder_profile_id is not null
lot.current_leading_auction_registration_id is not null
```

AuctionPro does not enforce hidden reserve-price rules. If future reserve behavior is added, it must be specified as a separate engine enhancement with bidder-facing behavior, audit rules, and tests.

#### 14.2 Sold mutation

```sql
update lots
set
  status = 'sold',
  final_winner_bidder_profile_id = current_leading_bidder_profile_id,
  final_winner_auction_registration_id = current_leading_auction_registration_id,
  final_sale_amount = current_bid_amount,
  finalized_at = now(),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = p_lot_id;
```

#### 14.3 Count behavior for sold lots

Before close:

```text
current_leading_lot_count includes this lot
sold_lot_count does not include this lot
total_winning_lot_count includes this lot
```

After close:

```text
current_leading_lot_count decreases by 1
sold_lot_count increases by 1
total_winning_lot_count remains unchanged
```

Apply these changes using current locked state under the [shared protocol](#close-timing-and-shared-lock-review).
Do not silently clamp an inconsistent count; treat an impossible prior state as an integrity error
for investigation and reviewed recovery.

A sold lot remains counted toward the winning bidder's limit.

#### 14.4 Readiness after sold

After a lot is sold, recalculate readiness for the winning registration.

The winner may:

```text
remain ready if under limit
remain limit_reached if already at limit
become limit_reached if this sold lot keeps them at limit
remain blocked if manually blocked
remain rejected/account_issue if another blocker exists
```

Manual blocks and account issues must not be cleared automatically by lot closing.

#### 14.5 Sold audit events

Insert audit events such as:

```text
lot.sold
winning_lot_count.changed, if count components changed
bidder.limit_reached, if readiness changes to limit_reached
auction.closing, if auction status changes to closing
auction.closed, if auction status changes to closed
```

Example `lot.sold` event payload:

```json
{
  "action": "lot.sold",
  "actorType": "system_worker",
  "auctionId": "uuid",
  "lotId": "uuid",
  "bidderProfileId": "uuid",
  "auctionRegistrationId": "uuid",
  "beforeState": {
    "status": "open",
    "currentBidAmount": "250.00",
    "currentLeadingAuctionRegistrationId": "uuid"
  },
  "afterState": {
    "status": "sold",
    "finalWinnerAuctionRegistrationId": "uuid",
    "finalSaleAmount": "250.00"
  }
}
```

#### 14.6 Sold email outbox rows

Insert durable outbox rows for:

```text
winning bidder notification
optional staff activity notification
auction closed summary, if this lot closes the auction
```

Use deterministic dedupe keys:

```text
lot_sold_winner:{tenant_id}:{auction_id}:{lot_id}:{auction_registration_id}
auction_closed_summary:{tenant_id}:{auction_id}
```

---

### 15. Passed Outcome

#### 15.1 Passed condition

For automatic product closing, a lot closes as passed when:

```text
lot.status = 'open'
lot.effective_close_at <= database_server_now
lot.current_bid_amount is null
lot.current_leading_bidder_profile_id is null
lot.current_leading_auction_registration_id is null
```

#### 15.2 Passed mutation

```sql
update lots
set
  status = 'passed',
  final_winner_bidder_profile_id = null,
  final_winner_auction_registration_id = null,
  final_sale_amount = null,
  passed_reason = 'no_accepted_bids',
  finalized_at = now(),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = p_lot_id;
```

#### 15.3 Count behavior for automatic passed lots

For automatic close with no accepted bids:

```text
there should be no current leading registration
there should be no winning-lot count update
```

If the system finds a current leading registration but no current bid amount, treat that as an integrity error rather than guessing.

#### 15.4 Passed audit events

Insert:

```text
lot.passed
auction.closing, if auction status changes to closing
auction.closed, if auction status changes to closed
```

#### 15.5 Passed notifications

For the product, do not notify all bidders when a lot passes with no bids by default.

Recommended product outbox behavior:

```text
optional staff activity notification for watched/important lots
auction closed summary, if this lot closes the auction
```

---

### 16. Withdrawn Outcome

#### 16.1 Definition

`withdrawn` is a staff-controlled final outcome. It is not produced by the scheduled close worker.

A withdrawn lot:

```text
stops accepting bids immediately
does not count toward any bidder's winning-lot limit
requires a staff reason
is visible to bidders as withdrawn
preserves bid history for audit/reporting
must be audited
```

#### 16.2 Function signature

```sql
create function withdraw_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_staff_user_id uuid,
  p_reason text
)
returns jsonb
language plpgsql;
```

#### 16.3 Authorization

Allowed product roles:

```text
account_owner
auction_manager
```

Optional later:

```text
support_operator with explicit audited support access
```

The function must verify staff authorization inside the tenant context. Do not rely on the frontend to enforce this.

#### 16.4 Validation

Reject if:

```text
staff user is not authorized
reason is missing or blank
lot is already sold, passed, withdrawn, or archived
auction is archived
```

#### 16.5 Locking

`withdraw_lot(...)` must lock:

```text
lot row
affected auction row
current leading auction registration, if any
```

Coordinate changes to a current leader's counts with bidding and closing under the
[reviewed shared protocol](#close-timing-and-shared-lock-review); the advisory lock and acquisition
order require that review.

#### 16.6 Mutation

```sql
update lots
set
  status = 'withdrawn',
  withdrawn_reason = p_reason,
  finalized_at = now(),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = p_lot_id;
```

product reporting policy:

```text
retain current_bid_amount for audit/reporting
retain accepted bid history
set status = withdrawn
do not count withdrawn lot toward bidder limits
```

#### 16.7 Count behavior

If a withdrawn lot had a current leader, remove that lot from the current-leading and total
counts and recalculate readiness in the same transaction. Use current state under the reviewed
shared locks; treat inconsistent counts as an integrity error rather than silently clamping them.

A bidder may become eligible again if the withdrawn lot caused them to fall below their limit and no other blocker exists. Manual blocks must not be automatically reversed.

#### 16.8 Audit events

Insert:

```text
lot.withdrawn
winning_lot_count.changed, if a current leader existed
bidder.fell_below_limit, if readiness changes accordingly
auction.closed, if this withdrawal closes the auction
```

#### 16.9 Outbox rows

Optional product notifications:

```text
notify current leading bidder that the lot was withdrawn
notify staff activity feed
auction closed summary, if this withdrawal closes the auction
```

Use deterministic dedupe keys:

```text
lot_withdrawn:{tenant_id}:{auction_id}:{lot_id}
```

---

### 17. Manual Pass Outcome

#### 17.1 product recommendation

Do not implement manual pass unless a pilot auctioneer requires it.

Automatic pass with no accepted bids is part of product. Manual pass after bidding has occurred is a staff correction workflow and needs extra policy clarity.

#### 17.2 If implemented

Manual pass must:

```text
require account_owner or auction_manager authorization
require a reason
lock the lot
lock and advisory-lock affected registration if a current leader exists
set status = passed
set passed_reason
remove the lot from current-leading count if needed
not increase sold_lot_count
recalculate readiness
write audit_events
write optional outbox rows
```

A manual pass after accepted bids is an operational override and must be highly visible in staff audit history.

---

### 18. Auction Status Updates

#### 18.1 Auction closing state

Set auction status to `closing` when:

```text
auction.status = 'open'
and at least one lot is final
and at least one lot remains open/finalizing
```

The planned close time passing alone does not trigger `closing`. If the first lot is also the last, transition directly to `closed` once all required outcomes are final. A lot past its deadline awaiting finalization cannot accept bids, even before the status transition is persisted.

#### 18.2 Auction closed condition

Set auction status to `closed` when all active lots have final outcomes or are withdrawn, under the
reviewed lifecycle protocol. Historical final states include:

```text
sold
passed
withdrawn
archived
```

Recommended query shape:

```sql
select not exists (
  select 1
  from lots
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and status in ('published', 'open')
)
into v_all_lots_final;
```

Then:

```sql
update auctions
set
  status = 'closed',
  closed_at = coalesce(closed_at, now()),
  updated_at = now()
where tenant_id = v_tenant_id
  and id = p_auction_id
  and status <> 'closed';
```

#### 18.3 Auction audit and outbox

When auction status changes, insert:

```text
auction.closing
auction.closed
```

When auction closes, insert an outbox row for:

```text
staff auction closed summary
optional bidder won-lots summary
```

Use dedupe key:

```text
auction_closed_summary:{tenant_id}:{auction_id}
```

---

### 19. Data Integrity Rules

Finalization must be idempotent: a retry or competing worker that finds a final outcome must not
repeat count changes, audit events or notifications. For sold, passed and authorized withdrawal,
commit the applicable outcome, counts, readiness, auction status, audit and required deterministic
outbox entries atomically. Roll them back together on failure. An outbox insertion failure prevents
commit; later email delivery failure cannot alter the committed outcome. Never send email inside
the transaction. Exact mutation and lock interfaces remain subject to review.

#### 19.1 Sold lot integrity

For `lots.status = 'sold'`:

```text
final_winner_bidder_profile_id must not be null
final_winner_auction_registration_id must not be null
final_sale_amount must not be null
final_sale_amount must equal current_bid_amount at finalization
finalized_at must not be null
```

#### 19.2 Passed lot integrity

For `lots.status = 'passed'`:

```text
final_winner_bidder_profile_id must be null
final_winner_auction_registration_id must be null
final_sale_amount must be null
passed_reason should not be null
finalized_at must not be null
```

#### 19.3 Withdrawn lot integrity

For `lots.status = 'withdrawn'`:

```text
withdrawn_reason must not be null
withdrawn lots must not count toward bidder limits
finalized_at must not be null
```

#### 19.4 Count integrity

For every auction registration:

```text
current_leading_lot_count >= 0
sold_lot_count >= 0
total_winning_lot_count = current_leading_lot_count + sold_lot_count
```

For the product, enforce these in transaction functions and automated tests. Add database constraints where practical.

---

### 20. Email Outbox Rules

#### 20.1 No direct email inside close transaction

`close_lot(...)`, `withdraw_lot(...)`, and `manual_pass_lot(...)` must not call SES or any external email service.

They insert durable `email_outbox` rows only.

#### 20.2 Dedupe keys are required

Every close-generated notification must have a deterministic dedupe key so retries do not create duplicates.

Examples:

```text
lot_sold_winner:{tenant_id}:{auction_id}:{lot_id}:{auction_registration_id}
lot_withdrawn:{tenant_id}:{auction_id}:{lot_id}
auction_closed_summary:{tenant_id}:{auction_id}
```

#### 20.3 Notification failure behavior

If an email fails:

```text
lot outcome remains unchanged
winner remains recorded
email_outbox row moves to retrying or failed
staff dashboard may show failed notification state
worker retries according to email_outbox policy
```

---

### 21. Failure Handling

#### 21.1 Worker failure

The failed lot's transaction cannot persist its own failure audit after rollback. Review any
separate durable failure record and operator recovery path; use safe structured reporting and
metrics without granting broad worker access or exposing sensitive evidence.

If the close worker fails:

```text
do not corrupt auction state
log structured error
retry safely on next scheduled run
surface stuck finalizing lots to staff
write audit event where possible
emit operational metrics through the reviewed monitoring design
```

#### 21.2 Stuck finalizing detection

Monitor due, unfinalized backlog count, oldest age and repeated failures through a reviewed,
narrow interface. Alert thresholds and dashboard query permissions remain unapproved; the former
2-minute query was a sizing example; the target remains open.

Staff-facing warning:

```text
This lot is awaiting finalization. Staff are checking the close process.
```

#### 21.3 Alarms

Candidate alarms (thresholds require operational review):

```text
close worker invocation failure
lots stuck finalizing beyond reviewed warning threshold
lots stuck finalizing beyond reviewed critical threshold
close worker database lock timeout/deadlock
email outbox backlog for winner notifications
auction status stuck closing too long
```

#### 21.4 Manual support recovery

Platform support may need an audited recovery function:

```sql
admin_retry_close_lot(
  p_tenant_id uuid,
  p_auction_id uuid,
  p_lot_id uuid,
  p_support_user_id uuid,
  p_reason text
)
```

Requirements:

```text
explicit platform support authorization
explicit tenant selection
mandatory reason
support.accessed audit event
close retry audit event
same close_lot correctness path
```

Do not create an unaudited admin bypass.

---

### 22. Close transaction outline

This contract-level outline requires an approved lock sequence and implementation. Under the
[reviewed shared protocol](#close-timing-and-shared-lock-review), establish tenant context, acquire
required locks, re-read current state and deadline, and determine whether the lot is still due.
Skip safely if it is already final or no longer due. Otherwise persist the appropriate outcome,
count and readiness changes, auction transition, audit and outbox together. A failure rolls back
that lot's transaction; a retry must not duplicate effects.

### 23. Implementation skeleton

The former SQL skeleton was removed because it used transaction-start `now()` for due-time
validation and implied a lock order that has not been reviewed across bids, closing and staff
changes. A safe executable replacement depends on the shared timing, locking and interface review.

---

### 24. Required Tests

These are future review and verification requirements. Before implementation, review the close contract, narrow selection and per-lot interfaces,
ownership and grants, tenant context, shared bid/close/staff locks and deadlines, lifecycle changes,
audit, outbox and recovery. Cover backend/database, auction-domain, security and operations perspectives as applicable; the agent may review under the constitution. Record decisions, authorship and evidence in the corresponding
contract sections and reconcile the bid contract where shared.

After review, verify the cases below and record environment, version, results, failures and skipped
checks in the active feature or linked evidence. In particular, require evidence for:

- Independent per-lot commits with multiple due lots and one failure, progress past skipped and
  repeatedly failing candidates, fairness under backlog, bounded work and safe shutdown.
- Retries, overlapping workers and duplicate invocations without duplicate outcome, count, audit
  or outbox effects; integrity errors, rollback, visible finalizing and operator recovery.
- Bid/close and staff/close races, a decision at the deadline, lock waits crossing it, a
  pre-deadline bid committing later, extensions and first/last lot status transitions.
- Sold, passed and withdrawal integrity, count and readiness changes, authorization, tenant
  isolation and RLS, narrow worker grants and safe function ownership and search paths.
- Required audit and outbox atomicity, insertion and delivery failures, backlog age and repeated
  failure alerts under reviewed thresholds, and recovery without broad worker access.

#### 24.1 Automatic close tests

```text
lot with no bids closes as passed
lot with accepted bid closes as sold
sold lot records final winner bidder profile
sold lot records final winner auction registration
sold lot records final sale amount
sold lot remains counted for winner
passed lot does not count for any bidder
close_lot is idempotent if called twice
not-yet-due lot is skipped
already withdrawn lot is skipped
bid after effective close time is rejected by place_bid
```

#### 24.2 Count tests

```text
open leading lot count moves to sold count
total winning-lot count remains stable when sold
total winning-lot count decreases when withdrawn
current-leading count decreases when withdrawn
readiness recalculates after sold
readiness recalculates after withdrawn
manual block remains respected after readiness recalculation
```

#### 24.3 Finalizing tests

```text
open lot before effective close displays open
open lot after effective close displays finalizing
finalizing lot cannot accept bids
finalizing lot becomes sold after worker finalizes
finalizing lot becomes passed after worker finalizes
staff dashboard warns if finalizing too long
```

#### 24.4 Soft-close interaction tests

```text
accepted bid inside soft-close window extends effective close
close worker does not close before extended effective close
close worker closes after extended effective close
rejected bid does not extend close
duplicate bid request does not extend close again
max extension cap is respected
```

#### 24.5 RLS and worker tests

```text
request API role cannot execute worker-only functions
worker role can execute only the reviewed worker functions
worker role cannot perform arbitrary tenant table reads
discovery exposes only reviewed narrow results
per-lot mutation fails without required tenant context
per-lot mutation cannot cross the authorized tenant boundary
```

#### 24.6 Withdrawal tests

```text
authorized account owner can withdraw open lot
authorized auction manager can withdraw open lot
unauthorized staff cannot withdraw lot
withdrawal requires reason
withdrawn lot cannot accept bids
withdrawn lot does not count toward limit
current leader count recalculates after withdrawal
withdrawal audit event is written
optional notification outbox row is written
```

#### 24.7 Auction status tests

```text
auction moves from open to closing when some lots final and some remain open
auction remains closing while extended lots remain open
auction moves to closed when all lots are final
auction.closed audit event is written
auction closed summary outbox row is written once
```

#### 24.8 Failure tests

```text
worker crash before commit leaves lot unchanged
worker retry closes lot safely
duplicate worker invocation does not double-close
database lock contention does not corrupt state
email failure does not change sold/passed/withdrawn outcome
stuck finalizing warning appears
```

---

### 25. Observability

#### 25.1 Structured logs

The close worker should log:

```text
request_id
worker invocation id
tenant_id
auction_id
lot_id
effective_close_at
result: sold/passed/skipped/failed
winner_bidder_profile_id if sold
winner_auction_registration_id if sold
final_sale_amount if sold
duration_ms
error reason if failed
```

#### 25.2 Metrics

Recommended metrics:

```text
lots.close.processed.count
lots.closed.sold.count
lots.closed.passed.count
lots.close.skipped.count
lots.close.failed.count
lots.finalizing.stuck.count
auctions.closed.count
lots.withdrawn.count
close_worker.duration_ms
```

#### 25.3 Staff dashboard indicators

Staff should be able to see:

```text
lots currently finalizing
lots stuck finalizing
close worker health
email outbox failures for winner notifications
auction status: open, closing, closed
recent close failures
```

---

### 26. product Definition of Done

Lot closing is product-ready only when:

```text
place_bid rejects bids after effective close time
read API derives finalizing correctly
automatic close worker runs every minute
worker-only close functions have reviewed, narrow grants and are inaccessible to request roles
close_lot is idempotent
sold outcome is correct and audited
passed outcome is correct and audited
withdraw_lot is authorized and audited
winning-lot counts remain consistent
readiness recalculates correctly
auction status updates correctly
email_outbox rows use deterministic dedupe keys
notification failure does not affect outcomes
stuck finalizing alerts exist
RLS tests prove cross-tenant closing cannot occur from request roles
concurrency tests prove duplicate workers cannot corrupt state
```
