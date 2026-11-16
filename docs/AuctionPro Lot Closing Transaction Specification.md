# AuctionPro Lot Closing Transaction Specification

**Status:** Proposed - rewritten canonical product transaction design  
**Original document:** AuctionPro Lot Closing Transaction Specification  
**Rewritten date:** July 1, 2026  
**Primary audience:** Backend engineering, database engineering, QA, security, SRE, and implementation partners  
**Related documents:** Single-instance client deployment decision; AuctionPro Database Schema and RLS Design; AuctionPro `place_bid(...)` Transaction Specification

---

## 1. Executive Decision

Lot closing is the second major correctness boundary in AuctionPro, after bid placement.

For the product, AuctionPro closes lots through a scheduled server-side worker backed by PostgreSQL transactions. The worker runs frequently, finds due open lots, finalizes each due lot as `sold` or `passed`, updates auction status, recalculates bidder readiness where needed, writes audit events, and creates durable notification outbox rows.

The close worker does **not** decide whether a late bid should be accepted. That decision belongs to `place_bid(...)`. If a bid transaction starts after a lot's effective close time, the bid must be rejected by `place_bid(...)` as `LOT_CLOSED`, regardless of whether the close worker has already persisted the final lot outcome.

This design intentionally separates two concerns:

```text
place_bid(...): real-time bid correctness and close-time enforcement
close_due_lots(...): eventual persistence of final lot outcomes
```

The database remains the durable source of truth for accepted bids, current lot state, final winners, final sale amounts, winning-lot counts, audit events, and email outbox rows.

---

## 2. Canonical product Decisions Resolved by This Rewrite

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
The worker role must not receive casual cross-tenant table access.
Notification failure must not change lot outcome.
```

---

## 3. Non-Negotiable Engineering Principles

### 3.1 Server time is authoritative

AuctionPro must use server-side time for bid close-time enforcement and lot finalization.

The frontend countdown is only a display aid. Browser time, network latency, and client-side timers must not determine whether a bid is accepted or whether a lot is closed.

### 3.2 PostgreSQL is the durable source of truth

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

### 3.3 Closing must be idempotent

The close process must be safe if:

```text
the scheduled worker retries
two worker invocations overlap
a worker times out and retries
support manually retries a close
the same lot is selected more than once
```

Calling the close function twice for the same already-final lot must not double-increment sold counts, double-create winner notifications, or rewrite final outcomes.

### 3.4 Closing must be visible

If a lot cannot be finalized promptly, staff must be able to see the issue. AuctionPro must not silently leave lots in an ambiguous state.

### 3.5 Notification failure must not affect auction outcome

Email and notification work is represented by durable `email_outbox` rows. If the email worker fails, the lot remains sold, passed, or withdrawn according to the finalized database state.

---

## 4. Lot State Model

### 4.1 Stored lot statuses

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

### 4.2 Derived display statuses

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

### 4.3 Effective close time

Each lot has:

```text
scheduled_close_at
effective_close_at
soft_close_extension_count
```

For the product:

```text
effective_close_at = scheduled_close_at + accepted soft-close extensions
```

Only accepted bids may extend `effective_close_at`. Rejected bids, duplicate requests, invalid requests, and system-error attempts must not extend the close time.

---

## 5. Derived `FINALIZING` Behavior

### 5.1 Definition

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

### 5.2 User-facing behavior

During `finalizing`:

```text
bid button is disabled
countdown shows closed/finalizing
SSE updates and snapshot recovery continue; stale state is visible if recovery fails
bid API rejects new bids as LOT_CLOSED
staff dashboard shows finalizing/closing
lot eventually changes to sold, passed, or withdrawn
```

### 5.3 Why this matters

The worker runs on a one-minute schedule. Therefore, a lot may briefly be stored as:

```text
status = open
now >= effective_close_at
```

The UI must not show that lot as truly open. `FINALIZING` closes this user-experience gap while keeping the stored state simple and durable.

---

## 6. Worker Architecture

### 6.1 Schedule

Use:

```text
containerized scheduled close worker
rate: once per minute
PostgreSQL function-backed close process
```

The worker must be safe to run concurrently. Correctness must not depend on there being only one worker invocation. This scheduled server-side work is distinct from prohibited periodic client polling. The container scheduler and operational behavior require review.

### 6.2 product batch size

Recommended starting batch size:

```text
50 due lots per invocation
```

This is acceptable for pilot usage. Increase only after observing real auction-day traffic and close-worker duration.

### 6.3 Responsibilities

Each worker run should:

```text
find due open lots
lock a small batch safely
finalize due lots as sold or passed
update winning-lot count components where required
recalculate bidder readiness where required
update auction status where required
write audit events
insert email_outbox rows with dedupe keys
return structured summary metrics
log structured results
```

### 6.4 Non-responsibilities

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

## 7. RLS-Safe Worker Pattern

### 7.1 Problem

AuctionPro enforces tenant isolation with PostgreSQL Row-Level Security. Normal request handlers always operate inside one tenant context using `SET LOCAL app.current_tenant_id`.

The existing close worker discovers due lots without a preselected tenant context. Each client
installation is intended to contain one tenant, but this discovery path must not become a
general-purpose bypass path.

### 7.2 Required pattern

Use a restricted worker entry point.

```text
close worker -> auctionpro_worker DB role -> EXECUTE close_due_lots(...)
```

Rules:

```text
auctionpro_worker must not receive broad direct table DML grants.
auctionpro_worker receives EXECUTE only on approved worker functions.
The due-lot discovery path must return narrow summaries, not arbitrary tenant data.
Tenant-owned mutations must set tenant context before changing rows.
Every final outcome must write audit_events.
Request API roles must not be able to call worker-only functions.
```

### 7.3 Function ownership

For the existing tenant-unscoped discovery path, `close_due_lots(...)` may be implemented as a carefully reviewed `SECURITY DEFINER` function owned by a no-login database role created specifically for approved system functions.

This is an exception path, not a general RLS bypass model.

Requirements:

```text
function owner is no-login
function has minimal privileges required for due-lot discovery and close mutations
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

## 8. Database Function Boundaries

### 8.1 Worker entry point

Recommended worker entry point:

```sql
create function close_due_lots(
  p_limit integer default 50,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer;
```

`close_due_lots(...)` is the only function the scheduled worker should call for automatic lot closing.

### 8.2 Tenant-scoped close helper

Recommended tenant-scoped helper:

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

### 8.3 Manual staff functions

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

## 9. Due Lot Selection

### 9.1 Due lot definition

A lot is due for automatic closing when:

```text
lots.status = 'open'
lots.effective_close_at <= database_server_now
```

### 9.2 Recommended selection query

Inside the approved worker function:

```sql
select tenant_id, auction_id, id as lot_id
from lots
where status = 'open'
  and effective_close_at <= now()
order by effective_close_at asc, tenant_id asc, auction_id asc, id asc
limit p_limit
for update skip locked;
```

`FOR UPDATE SKIP LOCKED` allows overlapping worker invocations without selecting the same locked lot in the same moment.

### 9.3 Deterministic ordering

Always use deterministic ordering:

```text
effective_close_at
then tenant_id
then auction_id
then lot_id
```

This improves repeatability and reduces unexpected lock behavior.

---

## 10. `close_due_lots(...)` Behavior

### 10.1 High-level flow

`close_due_lots(...)` should:

```text
1. Validate p_limit.
2. Assign or accept p_request_id.
3. Select due open lots with row locks.
4. For each selected lot:
   a. set tenant context with SET LOCAL
   b. set actor type to system_worker
   c. call close_lot(...)
   d. collect result
   e. catch and record per-lot failure where possible
5. Return a summary JSON result.
```

### 10.2 Example result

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

### 10.3 Failure isolation

A single problematic lot should not prevent all other due lots from closing, where PostgreSQL exception handling can safely isolate that failure.

For each failed lot, record:

```text
tenant_id
auction_id
lot_id
failure reason
request_id
```

Where possible, insert an `audit_events` row such as `lot.close_failed` or a system operational event. If the transaction context cannot safely write audit history, the worker must at minimum emit structured logs and CloudWatch metrics.

---

## 11. `close_lot(...)` Behavior

### 11.1 High-level flow

`close_lot(...)` should:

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

### 11.2 Tenant context

The function must fail as a programming/configuration error if tenant context is missing.

```sql
v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;
```

If missing, raise an exception. Do not silently close a lot without tenant context.

---

## 12. Locking Strategy

### 12.1 Lot lock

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

### 12.2 Auction lock

Lock the auction row before updating auction status:

```sql
select *
into v_auction
from auctions
where tenant_id = v_tenant_id
  and id = p_auction_id
for update;
```

### 12.3 Registration lock and advisory lock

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

This keeps lot closing consistent with `place_bid(...)`, which also serializes bidder-registration count changes across lots.

### 12.4 Lock order

Use this order:

```text
1. lot row
2. auction row
3. affected registration advisory lock, if any
4. affected registration row, if any
```

Do not update counts without locking the affected registration.

---

## 13. Skip Conditions

`close_lot(...)` must be idempotent and return structured skip reasons.

### 13.1 Lot not found

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_FOUND"
}
```

### 13.2 Lot already final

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

### 13.3 Lot not open

If the lot is `draft` or `published`, return:

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_OPEN",
  "lotStatus": "published"
}
```

### 13.4 Lot not due

If the effective close time has not passed:

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_DUE",
  "effectiveCloseAt": "2026-07-01T21:01:00Z"
}
```

---

## 14. Sold Outcome

### 14.1 Sold condition

For the product, a lot closes as sold when:

```text
lot.status = 'open'
lot.effective_close_at <= database_server_now
lot.current_bid_amount is not null
lot.current_leading_bidder_profile_id is not null
lot.current_leading_auction_registration_id is not null
```

AuctionPro does not enforce hidden reserve-price rules. If future reserve behavior is added, it must be specified as a separate engine enhancement with bidder-facing behavior, audit rules, and tests.

### 14.2 Sold mutation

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

### 14.3 Count behavior for sold lots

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

Recommended update pattern:

```sql
update auction_registrations
set
  current_leading_lot_count = greatest(current_leading_lot_count - 1, 0),
  sold_lot_count = sold_lot_count + 1,
  total_winning_lot_count = greatest(current_leading_lot_count - 1, 0) + sold_lot_count + 1,
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = v_lot.current_leading_auction_registration_id;
```

A sold lot remains counted toward the winning bidder's limit.

### 14.4 Readiness after sold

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

### 14.5 Sold audit events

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

### 14.6 Sold email outbox rows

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

## 15. Passed Outcome

### 15.1 Passed condition

For automatic product closing, a lot closes as passed when:

```text
lot.status = 'open'
lot.effective_close_at <= database_server_now
lot.current_bid_amount is null
lot.current_leading_bidder_profile_id is null
lot.current_leading_auction_registration_id is null
```

### 15.2 Passed mutation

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

### 15.3 Count behavior for automatic passed lots

For automatic close with no accepted bids:

```text
there should be no current leading registration
there should be no winning-lot count update
```

If the system finds a current leading registration but no current bid amount, treat that as an integrity error rather than guessing.

### 15.4 Passed audit events

Insert:

```text
lot.passed
auction.closing, if auction status changes to closing
auction.closed, if auction status changes to closed
```

### 15.5 Passed notifications

For the product, do not notify all bidders when a lot passes with no bids by default.

Recommended product outbox behavior:

```text
optional staff activity notification for watched/important lots
auction closed summary, if this lot closes the auction
```

---

## 16. Withdrawn Outcome

### 16.1 Definition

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

### 16.2 Function signature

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

### 16.3 Authorization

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

### 16.4 Validation

Reject if:

```text
staff user is not authorized
reason is missing or blank
lot is already sold, passed, withdrawn, or archived
auction is archived
```

### 16.5 Locking

`withdraw_lot(...)` must lock:

```text
lot row
affected auction row
current leading auction registration, if any
```

If a current leading registration exists, acquire the same transaction-scoped advisory lock used by `place_bid(...)` and `close_lot(...)` before changing counts.

### 16.6 Mutation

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

### 16.7 Count behavior

If the withdrawn lot had a current leading auction registration:

```sql
update auction_registrations
set
  current_leading_lot_count = greatest(current_leading_lot_count - 1, 0),
  total_winning_lot_count = greatest(total_winning_lot_count - 1, 0),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = v_lot.current_leading_auction_registration_id;
```

Then recalculate readiness.

A bidder may become eligible again if the withdrawn lot caused them to fall below their limit and no other blocker exists. Manual blocks must not be automatically reversed.

### 16.8 Audit events

Insert:

```text
lot.withdrawn
winning_lot_count.changed, if a current leader existed
bidder.fell_below_limit, if readiness changes accordingly
auction.closed, if this withdrawal closes the auction
```

### 16.9 Outbox rows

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

## 17. Manual Pass Outcome

### 17.1 product recommendation

Do not implement manual pass unless a pilot auctioneer requires it.

Automatic pass with no accepted bids is part of product. Manual pass after bidding has occurred is a staff correction workflow and needs extra policy clarity.

### 17.2 If implemented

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

## 18. Auction Status Updates

### 18.1 Auction closing state

Set auction status to `closing` when:

```text
auction.status = 'open'
and at least one lot is final
and at least one lot remains open/finalizing
```

Also use `closing` when the auction's planned close time has passed but soft-close extensions keep one or more lots open.

### 18.2 Auction closed condition

Set auction status to `closed` when all published/open lots are final:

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

### 18.3 Auction audit and outbox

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

## 19. Data Integrity Rules

### 19.1 Sold lot integrity

For `lots.status = 'sold'`:

```text
final_winner_bidder_profile_id must not be null
final_winner_auction_registration_id must not be null
final_sale_amount must not be null
final_sale_amount must equal current_bid_amount at finalization
finalized_at must not be null
```

### 19.2 Passed lot integrity

For `lots.status = 'passed'`:

```text
final_winner_bidder_profile_id must be null
final_winner_auction_registration_id must be null
final_sale_amount must be null
passed_reason should not be null
finalized_at must not be null
```

### 19.3 Withdrawn lot integrity

For `lots.status = 'withdrawn'`:

```text
withdrawn_reason must not be null
withdrawn lots must not count toward bidder limits
finalized_at must not be null
```

### 19.4 Count integrity

For every auction registration:

```text
current_leading_lot_count >= 0
sold_lot_count >= 0
total_winning_lot_count = current_leading_lot_count + sold_lot_count
```

For the product, enforce these in transaction functions and automated tests. Add database constraints where practical.

---

## 20. Email Outbox Rules

### 20.1 No direct email inside close transaction

`close_lot(...)`, `withdraw_lot(...)`, and `manual_pass_lot(...)` must not call SES or any external email service.

They insert durable `email_outbox` rows only.

### 20.2 Dedupe keys are required

Every close-generated notification must have a deterministic dedupe key so retries do not create duplicates.

Examples:

```text
lot_sold_winner:{tenant_id}:{auction_id}:{lot_id}:{auction_registration_id}
lot_withdrawn:{tenant_id}:{auction_id}:{lot_id}
auction_closed_summary:{tenant_id}:{auction_id}
```

### 20.3 Notification failure behavior

If an email fails:

```text
lot outcome remains unchanged
winner remains recorded
email_outbox row moves to retrying or failed
staff dashboard may show failed notification state
worker retries according to email_outbox policy
```

---

## 21. Failure Handling

### 21.1 Worker failure

If the close worker fails:

```text
do not corrupt auction state
log structured error
retry safely on next scheduled run
surface stuck finalizing lots to staff
write audit event where possible
emit CloudWatch metrics
```

### 21.2 Stuck finalizing detection

Create a dashboard query/metric for:

```sql
select tenant_id, auction_id, id as lot_id, effective_close_at
from lots
where status = 'open'
  and effective_close_at < now() - interval '2 minutes';
```

Staff-facing warning:

```text
This lot appears to be stuck finalizing. AuctionPro is retrying the close process.
```

### 21.3 Alarms

Recommended alarms:

```text
close worker invocation failure
lots stuck finalizing > 2 minutes
lots stuck finalizing > 5 minutes critical
close worker database lock timeout/deadlock
email outbox backlog for winner notifications
auction status stuck closing too long
```

### 21.4 Manual support recovery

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

## 22. Pseudocode: `close_lot(...)`

```text
function close_lot(auction_id, lot_id, request_id):

  tenant_id = current_setting('app.current_tenant_id')

  if tenant_id missing:
    raise configuration error

  lock lot for update

  if lot not found:
    return skipped LOT_NOT_FOUND

  if lot.status in sold/passed/withdrawn/archived:
    return skipped LOT_ALREADY_FINAL

  if lot.status != open:
    return skipped LOT_NOT_OPEN

  if database_now < lot.effective_close_at:
    return skipped LOT_NOT_DUE

  lock auction

  if lot has current_bid_amount
     and current_leading_bidder_profile_id
     and current_leading_auction_registration_id:

       advisory-lock winner auction registration
       lock winner auction registration

       mark lot sold
       set final winner fields
       set final sale amount
       move count from current_leading to sold
       recalculate winner readiness
       audit lot.sold
       audit count/readiness changes as needed
       queue winning bidder notification

       result = sold

  else if lot has no current bid and no current leader:

       mark lot passed
       set passed_reason = no_accepted_bids
       audit lot.passed

       result = passed

  else:

       raise integrity error

  update auction status:
       if all lots final -> closed
       else if auction is open and closing has begun -> closing

  insert auction status audit/outbox rows if status changed

  return result
```

---

## 23. Illustrative SQL Skeleton

This skeleton is illustrative. It is not final migration SQL.

```sql
create or replace function close_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_request_id text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_tenant_id uuid;
  v_lot lots%rowtype;
  v_auction auctions%rowtype;
  v_winner_registration auction_registrations%rowtype;
  v_all_lots_final boolean;
  v_result jsonb;
begin
  v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;

  if v_tenant_id is null then
    raise exception 'missing app.current_tenant_id';
  end if;

  select *
  into v_lot
  from lots
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and id = p_lot_id
  for update;

  if not found then
    return jsonb_build_object('status', 'skipped', 'reason', 'LOT_NOT_FOUND');
  end if;

  if v_lot.status in ('sold', 'passed', 'withdrawn', 'archived') then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_ALREADY_FINAL',
      'lotStatus', v_lot.status
    );
  end if;

  if v_lot.status <> 'open' then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_NOT_OPEN',
      'lotStatus', v_lot.status
    );
  end if;

  if now() < v_lot.effective_close_at then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_NOT_DUE',
      'effectiveCloseAt', v_lot.effective_close_at
    );
  end if;

  select *
  into v_auction
  from auctions
  where tenant_id = v_tenant_id
    and id = p_auction_id
  for update;

  if v_lot.current_bid_amount is not null
     and v_lot.current_leading_bidder_profile_id is not null
     and v_lot.current_leading_auction_registration_id is not null then

    perform pg_advisory_xact_lock(
      hashtextextended(v_lot.current_leading_auction_registration_id::text, 0)
    );

    select *
    into v_winner_registration
    from auction_registrations
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = v_lot.current_leading_auction_registration_id
    for update;

    if not found then
      raise exception 'current leading auction registration not found for lot %', p_lot_id;
    end if;

    update lots
    set
      status = 'sold',
      final_winner_bidder_profile_id = v_lot.current_leading_bidder_profile_id,
      final_winner_auction_registration_id = v_lot.current_leading_auction_registration_id,
      final_sale_amount = v_lot.current_bid_amount,
      finalized_at = now(),
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id;

    update auction_registrations
    set
      current_leading_lot_count = greatest(current_leading_lot_count - 1, 0),
      sold_lot_count = sold_lot_count + 1,
      total_winning_lot_count = greatest(current_leading_lot_count - 1, 0) + sold_lot_count + 1,
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = v_lot.current_leading_auction_registration_id;

    perform recalculate_registration_readiness(
      p_auction_id := p_auction_id,
      p_auction_registration_id := v_lot.current_leading_auction_registration_id
    );

    perform insert_audit_event(
      p_action := 'lot.sold',
      p_auction_id := p_auction_id,
      p_lot_id := p_lot_id,
      p_bidder_profile_id := v_lot.current_leading_bidder_profile_id,
      p_auction_registration_id := v_lot.current_leading_auction_registration_id,
      p_before_state := to_jsonb(v_lot),
      p_after_state := jsonb_build_object(
        'status', 'sold',
        'finalWinnerAuctionRegistrationId', v_lot.current_leading_auction_registration_id,
        'finalSaleAmount', v_lot.current_bid_amount
      )
    );

    perform queue_email_outbox(
      p_template_key := 'winning_bidder_notification',
      p_auction_id := p_auction_id,
      p_lot_id := p_lot_id,
      p_auction_registration_id := v_lot.current_leading_auction_registration_id,
      p_dedupe_key :=
        'lot_sold_winner:' || v_tenant_id::text || ':' ||
        p_auction_id::text || ':' || p_lot_id::text || ':' ||
        v_lot.current_leading_auction_registration_id::text
    );

    v_result := jsonb_build_object(
      'status', 'sold',
      'lotId', p_lot_id,
      'winnerBidderProfileId', v_lot.current_leading_bidder_profile_id,
      'winnerAuctionRegistrationId', v_lot.current_leading_auction_registration_id,
      'finalSaleAmount', v_lot.current_bid_amount
    );

  elsif v_lot.current_bid_amount is null
     and v_lot.current_leading_bidder_profile_id is null
     and v_lot.current_leading_auction_registration_id is null then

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

    perform insert_audit_event(
      p_action := 'lot.passed',
      p_auction_id := p_auction_id,
      p_lot_id := p_lot_id,
      p_before_state := to_jsonb(v_lot),
      p_after_state := jsonb_build_object(
        'status', 'passed',
        'reason', 'no_accepted_bids'
      )
    );

    v_result := jsonb_build_object(
      'status', 'passed',
      'lotId', p_lot_id,
      'reason', 'no_accepted_bids'
    );

  else
    raise exception 'inconsistent lot current leader state for lot %', p_lot_id;
  end if;

  select not exists (
    select 1
    from lots
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and status in ('published', 'open')
  )
  into v_all_lots_final;

  if v_all_lots_final then
    update auctions
    set
      status = 'closed',
      closed_at = coalesce(closed_at, now()),
      updated_at = now()
    where tenant_id = v_tenant_id
      and id = p_auction_id
      and status <> 'closed';

    perform insert_audit_event(
      p_action := 'auction.closed',
      p_auction_id := p_auction_id,
      p_before_state := jsonb_build_object('status', v_auction.status),
      p_after_state := jsonb_build_object('status', 'closed')
    );

    perform queue_email_outbox(
      p_template_key := 'auction_closed_staff_summary',
      p_auction_id := p_auction_id,
      p_dedupe_key := 'auction_closed_summary:' || v_tenant_id::text || ':' || p_auction_id::text
    );

  elsif v_auction.status = 'open' then
    update auctions
    set status = 'closing', updated_at = now()
    where tenant_id = v_tenant_id
      and id = p_auction_id
      and status = 'open';

    perform insert_audit_event(
      p_action := 'auction.closing',
      p_auction_id := p_auction_id,
      p_before_state := jsonb_build_object('status', 'open'),
      p_after_state := jsonb_build_object('status', 'closing')
    );
  end if;

  return v_result;
end;
$$;
```

---

## 24. Required Tests

### 24.1 Automatic close tests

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

### 24.2 Count tests

```text
open leading lot count moves to sold count
total winning-lot count remains stable when sold
total winning-lot count decreases when withdrawn
current-leading count decreases when withdrawn
readiness recalculates after sold
readiness recalculates after withdrawn
manual block remains respected after readiness recalculation
```

### 24.3 Finalizing tests

```text
open lot before effective close displays open
open lot after effective close displays finalizing
finalizing lot cannot accept bids
finalizing lot becomes sold after worker finalizes
finalizing lot becomes passed after worker finalizes
staff dashboard warns if finalizing too long
```

### 24.4 Soft-close interaction tests

```text
accepted bid inside soft-close window extends effective close
close worker does not close before extended effective close
close worker closes after extended effective close
rejected bid does not extend close
duplicate bid request does not extend close again
max extension cap is respected
```

### 24.5 RLS and worker tests

```text
request API role cannot execute close_due_lots
worker role can execute close_due_lots
worker role cannot perform arbitrary tenant table reads
close_due_lots returns narrow summaries only
close_lot fails without tenant context
close_lot cannot close a lot from a different tenant context
```

### 24.6 Withdrawal tests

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

### 24.7 Auction status tests

```text
auction moves from open to closing when some lots final and some remain open
auction remains closing while extended lots remain open
auction moves to closed when all lots are final
auction.closed audit event is written
auction closed summary outbox row is written once
```

### 24.8 Failure tests

```text
worker crash before commit leaves lot unchanged
worker retry closes lot safely
duplicate worker invocation does not double-close
database lock contention does not corrupt state
email failure does not change sold/passed/withdrawn outcome
stuck finalizing warning appears
```

---

## 25. Observability

### 25.1 Structured logs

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

### 25.2 Metrics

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

### 25.3 Staff dashboard indicators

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

## 26. product Definition of Done

Lot closing is product-ready only when:

```text
place_bid rejects bids after effective close time
read API derives finalizing correctly
automatic close worker runs every minute
close_due_lots is callable only by the worker role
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
