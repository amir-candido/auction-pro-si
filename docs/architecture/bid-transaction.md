[Architecture overview](../Architecture.md) | [Active feature](../../specs/001-tenant-free-transition/spec.md)

# AuctionPro `place_bid(...)` Transaction Specification

**Transition:** Tenant identifiers and context in this specification and its examples describe the
legacy implementation, including its existing idempotency boundary. They are not requirements of
the tenant-free target. Review the replacement boundary and transaction design before changing
implementation; retain bid correctness, authorization, audit and concurrency guarantees. See the
[architecture overview](../Architecture.md#proposed-application-boundaries).

**Status:** Proposed detailed transaction design; reconciliation and review remain open.  
**Original document:** AuctionPro `place_bid(...)` Transaction Specification  
**Rewritten date:** July 1, 2026  
**Primary audience:** Backend engineering, database engineering, QA, security, and implementation partners  
**Related documents:** Single-instance client deployment decision; AuctionPro Database Schema and RLS Design

**Navigate:** [request and response](#5-request-contract) · [locking](#9-required-locking-strategy) ·
[transaction flow](#10-canonical-transaction-flow) · [step-by-step rules](#11-step-by-step-rules) ·
[failure handling](#17-system-error-handling) · [tests](#23-required-test-scenarios)

---

### 1. Executive Decision

`place_bid(...)` is the most important correctness boundary in AuctionPro.

Each client has a separate installation and database. Tenant context and RLS in the legacy
implementation remain required until reviewed replacements are implemented and verified.

For the product, bid placement must be implemented as a single PostgreSQL transaction called by the API layer. The API handler authenticates the caller, validates the request shape, opens a transaction, establishes any required transaction-local authorization context, calls `place_bid(...)`, commits or rolls back, and returns the resulting JSON response. The existing implementation also resolves and sets tenant context; retain it until its replacement is reviewed and verified.

The database function owns the auction-engine work:

```text
lock the lot's current bidding state
resolve the bidder's auction registration
serialize the bidder registration across lots
validate auction, lot, bidder, registration, deposit, limit, amount, and close-time rules
insert accepted bid history when accepted
insert retained bid-attempt history when rejected where useful
update current lot state
update winning-lot counts on auction_registrations
recalculate readiness for affected registrations
apply soft-close extension where required
write audit events
write email_outbox rows where required
store idempotency result
return a deterministic response
```

The API layer must not reimplement the bid engine through multiple ad hoc SQL calls. AuctionPro's bidding correctness depends on one durable source of truth and one transactional decision point.

---

### 2. Canonical product Decisions Resolved by This Rewrite

This rewrite intentionally resolves ambiguity from the broader spec set.

```text
The bids table stores accepted bids only.
Retained business rejections, duplicates and invalid attempts live in `bid_attempts`. A separate
durable path for unexpected errors after rollback remains under review.
The target bid idempotency boundary is auction + lot + auction_registration + idempotency key.
The existing boundary also includes tenant until the reviewed transition.
The API supplies bidder_user_id, but the function resolves auction_registration_id.
Winning-lot counts live on auction_registrations, not in a separate winning_lot_counts table.
Same-bidder self-raise is allowed when the registration remains otherwise eligible.
Self-raise does not increase winning-lot count.
Soft close is triggered only by accepted bids.
Server time is authoritative for close-time validation.
Advanced reserve behavior is not part of product place_bid.
No external system is called inside the transaction.
```

---

### 3. Non-Negotiable Engineering Principles

#### 3.1 Correctness before convenience

When AuctionPro cannot safely accept a bid, it must reject the bid with a clear reason rather than guess.

The system must not knowingly show or persist:

```text
wrong current bid
wrong current leading bidder
wrong bidder eligibility state
wrong winning-lot count
wrong final winner
partial accepted bid state
```

#### 3.2 PostgreSQL is the durable source of truth

Accepted bids, current lot state, current leading registration, winning-lot counts, soft-close extensions, audit events, and outbox rows must be recoverable from PostgreSQL.

Do not rely on API or worker process memory, browser state, CloudWatch logs, HTTP responses, Redis, SSE events, WebSockets, or future read models as the source of truth.

#### 3.3 One transaction owns the bid decision

A bid is accepted or rejected inside one database transaction.

A successful accepted bid transaction must leave the database internally consistent. A failed transaction must not leave a partial accepted bid.

#### 3.4 Legacy transaction context and RLS

The following context is required by the existing implementation. The target removes tenant
context; its replacement must preserve bidder authorization and database protections and be
tested before the existing controls are removed.

`place_bid(...)` runs under PostgreSQL Row-Level Security.

Every transaction must set tenant context using `SET LOCAL`:

```sql
begin;
set local app.current_tenant_id = $tenant_id;
set local app.current_actor_user_id = $bidder_user_id;
set local app.current_actor_type = 'bidder';
set local app.current_request_id = $request_id;

select place_bid(...);

commit;
```

Runtime application roles must not bypass RLS and must not own tenant tables.

#### 3.5 Idempotency is mandatory

Every bid request must include an idempotency key.

The same logical bid request must not create multiple accepted bids, even if the bidder double-clicks, the network times out, a server retries, or the frontend retries after an ambiguous response.

---

### 4. API Command Boundary

Bid placement is exposed as:

```http
POST /auctions/{auctionId}/lots/{lotId}/bids
```

#### 4.1 API handler responsibilities

The API handler is responsible for outer application concerns only:

```text
authenticate Cognito JWT
resolve tenant from request host or staff-selected tenant context
authorize bidder access to tenant context
validate request body shape
assign request_id
capture request metadata
open database transaction
set RLS context with SET LOCAL
call place_bid(...)
commit or rollback
return response JSON
```

#### 4.2 API handler must not do

The API handler must not:

```text
manually validate all bid rules through many separate SQL calls
update lot current bid directly
update current leading bidder directly
update winning-lot counts directly
apply soft-close directly
send email directly
call SES directly
publish real-time events directly as the source of truth
```

Notification and integration work must be represented by durable outbox rows written inside the transaction and processed later by workers.

---

### 5. Request Contract

#### 5.1 Request body

```json
{
  "amount": "250.00",
  "idempotencyKey": "3f9abdd5-2c1b-4d56-bd53-e85fd06f4d73"
}
```

#### 5.2 Required request fields

| Field | Required | Notes |
|---|---:|---|
| `amount` | Yes | Decimal amount as a string. Do not use floating point values for money. |
| `idempotencyKey` | Yes | Client-generated UUID or server-issued bid attempt token. |

#### 5.3 Server-supplied context

The API supplies the function with:

```text
tenant_id, resolved outside the request body
auction_id from route
lot_id from route
bidder_user_id from authenticated JWT mapped to users.id
request_id
ip_address
user_agent
request_received_at
```

`tenant_id` must never come from a bidder-supplied field.

---

### 6. Response Contract

**Product direction accepted 2026-11-25:** A matching authorized retry reports the original
accepted or rejected decision without repeating the bid, extension or notification. Present that
decision separately from the latest authoritative price, leading status, next required amount and
deadline; do not label decision-time values as current. For example, an accepted $100 bid may be
followed by a current $120 bid and an outbid status. Reauthorize before disclosing a stored result.

If the outcome is uncertain, say it is being checked, not that it failed, and check or retry the
same request identity and amount without automatically creating a new bid. Distinguish actionable
business rejections from system failures; claim definite failure only when established, and offer a
safe next step and a support reference where available. If a current snapshot cannot be verified,
mark information potentially stale and disable bidding until freshness is restored. Retain committed request identities, request comparison data and original results permanently
without expiry, alongside bidding history. An old request whose prior outcome cannot be established
must not silently become a new bid. This decision is not implementation
or verification evidence.

A replay confirms the original decision. Stored amounts, leadership and close information describe
that decision and may no longer represent the lot. The planned bidder journey requires a separate
authoritative snapshot for current bid, leadership and next required amount; if freshness cannot be
established, show the position may be out of date, offer retry and disable bidding until restored.
Response field names and the implementation require review. The examples below are
historical response shapes: fields named `current` and close/count values describe the original
decision, not a promise of current state. Do not copy those names as an approved response design.

The function returns JSONB. The API handler should pass the response through with minimal transformation.

#### 6.1 Accepted response

```json
{
  "status": "accepted",
  "bidId": "uuid",
  "lotId": "uuid",
  "auctionId": "uuid",
  "acceptedAmount": "250.00",
  "currency": "CAD",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "isCurrentLeader": true,
  "previousLeadingRegistrationChanged": true,
  "winningLotCount": {
    "currentLeadingLotCount": 2,
    "soldLotCount": 0,
    "totalWinningLotCount": 2,
    "maxWinningLotLimit": 3,
    "isLimitReached": false,
    "isLimitUnlimited": false
  },
  "softClose": {
    "extended": true,
    "previousEffectiveCloseAt": "2026-07-01T20:59:00Z",
    "effectiveCloseAt": "2026-07-01T21:01:00Z",
    "extensionCount": 1
  },
  "message": "Your bid was accepted."
}
```

#### 6.2 Rejected response

```json
{
  "status": "rejected",
  "reason": "LIMIT_REACHED",
  "message": "You have reached your approved winning-lot limit for this auction.",
  "lotId": "uuid",
  "auctionId": "uuid",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "effectiveCloseAt": "2026-07-01T21:01:00Z"
}
```

#### 6.3 Duplicate response

If the same idempotency key is submitted again for the same auction, lot, and auction registration, return the stored result. The existing implementation also includes tenant in this boundary until the reviewed transition.

```json
{
  "status": "duplicate",
  "originalStatus": "accepted",
  "bidId": "uuid",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "message": "This bid request was already processed."
}
```

The duplicate response must not mutate lot state, create another accepted bid, increment bid count, change winning-lot counts, trigger soft close, or queue duplicate notifications.

---

### 7. Database Function Signature

Canonical product function:

```sql
create function place_bid(
  p_auction_id uuid,
  p_lot_id uuid,
  p_bidder_user_id uuid,
  p_amount numeric,
  p_idempotency_key text,
  p_request_id text,
  p_request_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql;
```

The API passes `p_bidder_user_id`. The function resolves:

```text
bidder_profiles.id
auction_registrations.id
auction_registrations.current_leading_lot_count
auction_registrations.sold_lot_count
auction_registrations.total_winning_lot_count
auction_registrations.max_winning_lot_limit
```

The function must not accept `tenant_id` as an argument. Tenant context comes from `current_setting('app.current_tenant_id')` so RLS and application context remain aligned.

---

### 8. Tables Touched

The transaction may read from:

```text
users
auth_identities, indirectly before the function if needed
bidder_profiles
auctions
lots
auction_registrations
```

The transaction may write to:

```text
bids
bid_attempts
bid_idempotency_keys
lots
auction_registrations
audit_events
email_outbox
```

The transaction must not write directly to:

```text
SES
SQS
EventBridge
WebSockets
external payment systems
external analytics systems
third-party notification APIs
```

---

### 9. Required Locking Strategy

The examples in this section illustrate individual protections. A complete lock order requires review. The [registration locking review](#registration-state-and-locking-review) must resolve
their coordination with closing and staff changes before implementation.

#### Agreed auction lock direction

**Updated owner decision, 2026-11-27:** Use the existing auction row as the shared serialization
point for auction changes, superseding the advisory-lock direction described in the historical
review below. Acquire it before conflicting lot, registration and request locks. The complete
ordering, authorization coordination, effective privileges and competing paths still require
review and verification before this is a working safeguard.

The following advisory-lock direction and candidate were reviewed before the 2026-11-27 decision;
they are historical evidence, not the selected auction-lock protocol. In particular, references below
to auction advisory keys and their ordering must be replaced by a reviewed auction-row protocol.
The separate installation-wide revocation gate remains a candidate, not an approved implementation.

The product owner previously agreed to a correctness-first direction for both shared and individual soft close:
serialize auction-changing transactions with an exclusive transaction-scoped advisory lock keyed to
the auction. Bids, close, withdrawal, auction lifecycle and configuration changes, and relevant
auction-specific staff and registration decisions must participate before taking conflicting auction
business locks. Advisory locks are cooperative: every competing path, including workers and nested
functions, must be inventoried and follow the protocol. Key namespace, collision handling, complete
lock modes and order, implicit trigger and foreign-key locks, and permitted interfaces require review.
This direction is agreed; the detailed protocol is not approved, implemented or verified.

The proposed bid sequence is: establish trusted transaction-local context; acquire the auction lock;
lock and freshly recheck the actor's authorization against revocation; check permanent idempotency;
then acquire the reviewed lot, registration advisory and affected-registration row locks, using a
deterministic order where multiple rows are needed. Re-read eligibility, counts, current leader and
applicable deadline after waits. Capture one wall-clock decision time, apply the existing bid and
soft-close rules, and commit state, audit, outbox and retained request result atomically. An authorized
replay returns its retained result without a new decision or side effects; a changed request conflicts.
The exact placement and order of all locks and idempotency claims require the complete review; this
sequence is a design direction, not executable pseudocode.

Global user revocation cannot be protected by one auction lock. Its authorization boundary must
serialize against mutations without taking a user lock and then waiting for an auction lock while a
bid holds those locks in the reverse order. Review multi-auction operations, stable auction ordering,
implicit locks and authorization locking before selecting the complete graph. Transaction
retries must be bounded and restart after rollback with fresh authorization and decision time; an
unknown commit is resolved with the original idempotency key. Use `READ COMMITTED` as the review
baseline. Measure lock waits, throughput and near-deadline outcomes under representative load; finer
granularity is a future reviewed optimization, not an assumed safe replacement.

**Protocol review increment, 2026-11-26 (agent).** For implementation review, use one
installation-wide transaction advisory lock as a revocation gate: ordinary participating mutations
and close workers take it in shared mode, while user, staff-access or bidder-profile revocations and
other installation-wide changes that invalidate authorization take it exclusively. Acquire it before
any auction, identity or business row lock. A transaction requiring exclusive mode takes it at the
start; never upgrade shared to exclusive. This avoids acquiring an unknown, changing set of auction
locks for a cross-auction suspension, while allowing ordinary operations in different auctions to
proceed concurrently. Every revocation path and relevant mutation must participate, including indirect
and administrative entry points; a writer that bypasses the gate invalidates the guarantee.

After the shared gate, take the auction's exclusive transaction advisory lock before any auction,
lot, registration or idempotency row lock. For multiple auctions, derive the actual advisory keys,
deduplicate them and acquire them in a single stable numeric key order. Ordering UUIDs before hashing
is insufficient: a collision can make two transactions acquire the same physical keys in opposite
orders. Then acquire and recheck the actor and access records and the auction, lot and
affected registration records in one documented order; order multiple registrations by UUID. A
revocation holding the exclusive gate updates the relevant access records and commits without waiting
for an auction lock. No external network operation belongs inside either locked transaction. Reserve
distinct two-integer advisory-lock namespaces for the gate and auction keys; a stable hash collision
between auction IDs may serialize unrelated auctions but must never let the same auction use different
keys. Validate key derivation and every effective caller, trigger, foreign-key wait and privilege
before adopting this as the implementation graph. Existing code does not implement this protocol.

Under those locks, a new bid re-reads current identity, eligibility, state and applicable deadline,
then captures one database wall-clock decision time after all decision locks; use that same value for
the deadline and soft-close calculation. A replay first reauthorizes and returns its retained result,
without a new decision or side effects. An aborted transaction retries only after rollback, with a
fresh authorization and decision time; an unknown commit is resolved using the original request key.
Bound lock and statement waits and surface exhaustion rather than silently converting it to a bid
decision. Close discovers candidates without holding lot locks, then takes the same gate and auction
lock for one short transaction, rereads the deadline and outcome, and finalizes or skips atomically.

This is a concrete candidate, not a verified complete graph. The order within an auction, eligibility
and role writers, trigger/foreign-key locks, revocation coverage, both soft-close configurations,
extension caps, interventions, staggered scheduling and operational limits remain to be resolved and
tested before implementing it. In particular, the gate does not protect a legacy writer merely because
the bid and close paths use it. A local advisory-lock microbenchmark and its limitations are recorded
in [database review evidence](database-and-rls.md#protocol-contention-probe-2026-11-26).

**Candidate participation and row order.** Discover identifiers without retaining business locks,
then acquire the global gate and sorted, deduplicated physical auction advisory keys. Resolve and lock/recheck the
authenticated user and applicable access/profile rows in stable identity order, claim or lock the
request identity, then lock auction rows, lot rows in UUID order, registration advisory keys and
registration rows in UUID order, and finally affected proxy and other dependent rows. Collect the
whole affected set before locking a class; if it changes after a fresh read, abort and restart rather
than acquiring an earlier class out of order. Audit, outbox and retained result are committed in the
same transaction. This is an order to validate against actual foreign-key and trigger waits, not a
claim that the existing functions follow it.

**Foreign-key lock review increment, 2026-11-26 (agent).** On a disposable PostgreSQL 16 build
with migrations 001–074, the catalog shows non-deferrable foreign keys from
`bid_idempotency_keys` to lots and registrations, and from its completed result to bids or bid
attempts. Bids and attempts in turn reference lots, registrations, auctions, profiles and users;
lots reference current and final registrations and profiles. Audit and outbox records also
reference auction and lot rows, and email outbox records can reference registrations, profiles and
invoices. Inserting or changing references may therefore take implicit parent key-share locks before
the next explicit `FOR UPDATE`. In particular, claiming a new request before locking the lot and
registration is not a lock-free step. The candidate ordering above must account for those checks,
referenced-key changes, trigger and uniqueness waits, and every writer before it can be accepted.
The shared auction lock may serialize participating transactions, but it does not establish safety
against a writer outside that protocol. The catalog inspection does not prove a deadlock or settle
the final ordering. A synthetic barrier test held a lot `FOR UPDATE`, observed a request-identity
insert waiting, then released the lock and observed the insert complete; both transactions rolled
back. This confirms one source-schema wait edge, not an end-to-end deadlock or replacement proof.
Exercise the actual replacement with barrier tests and effective privilege checks.

The source paths must be transitioned together with the bid path: staff registration decisions
and winning-limit changes lock the registration row directly and call readiness recalculation;
staff proof review uses a joined `FOR UPDATE OF` proof and registration; bidder proof completion
also locks its upload intent and updates registration state. These source statements do not acquire
the proposed auction advisory lock. A joined locking statement does not by itself demonstrate the
candidate's required ordering across row classes. Before enabling a shared protocol, review each
transaction's full call chain and implicit locks, ensure the gate and auction lock precede its
business locks, and test competing review, upload and limit changes against bids and closing. This
source inspection identifies coordination work, not a reproduced deadlock.

The staff lifecycle paths also need explicit transition. In migrations 068, 071, 072 and 074,
lot publication and draft editing lock the auction before the lot; auction publication locks the
auction and then its settlement configuration; lot creation locks the draft auction before the
caller inserts a lot. Opening an auction locks the auction and then updates its published lots as
a set. These paths check staff access before taking those business locks and do not acquire the
candidate gate or auction advisory key. The opening and lot-publication deadline checks use
transaction-start `now()`, so a wait for the auction row can make that timestamp stale. The
replacement must recheck authorization and deadline after coordination, define a stable order for
all affected lot rows and configuration, and exercise publication, opening and draft creation or
editing against concurrent operations and revocation. This source review does not establish a
reproduced failure or prove the complete order, including triggers and foreign keys.

| Participating path | Required gate / auction coordination | Particular checks |
| --- | --- | --- |
| New bid and replay | Shared gate, target auction key; identity and current registration rechecked. | Permanent request identity, cross-lot limits, all affected registrations and proxies, post-lock decision time; replay must not rerun a bid. |
| Close, batch selection and withdrawal | Shared gate and one target auction key per finalization transaction. | Discover without a retained lot lock; recheck due status, winner, counts, first/last lifecycle and transactional effects. A single transaction must not acquire a second auction out of order. |
| Draft edits, lot creation, publish/open and configuration | Shared gate and target auction key before parent/child locks. | Verify actor and role again, state and version, and concurrent publication or deadline change. No live change may move an effective deadline earlier. |
| Registration, terms, proof, review, decisions and limits | Shared gate and target auction key before proof/registration business locks. | Recheck ownership or staff permission, immutable relationships, readiness, winning limits and audit; inspect direct SQL and helper paths as well as route checks. |
| Installation-wide user, access or profile suspension and role removal | Exclusive gate before identity/access row locks; no upgrade from shared mode. | All mutation transactions participating before it finish first; subsequent operations see revocation. Cover cross-auction and direct administrative or external writers, not only an API endpoint. |
| Workers and nested triggers/functions | Inherit the enclosing transaction's gate and auction order; independently invoked worker entries acquire their own. | Check effective owner, implicit foreign-key and trigger locks, queue uniqueness, rollback, and no alternate direct path that bypasses the order. |

The implementation must make bypass of these boundaries fail closed: identify and restrict direct
writers, and switch their replacement interfaces together. A trigger that first obtains the gate
after its statement has already locked a row cannot establish this order. Read-only requests do not
need the auction lock but must reauthorize per request; an already-running read and an issued signed
link retain the specified revocation limitations. Compare this candidate to every current writer and
the effective catalog before concluding that the graph is complete.

Outbox work needs explicit treatment in that comparison. The current email and broadcast status
triggers insert audit rows that reference auctions and lots, so a worker transition can acquire
implicit foreign-key locks after it has locked an outbox row. Bid and close transactions can lock
auction/lot rows and enqueue outbox records. This is a possible reverse-order interaction, not a
reproduced deadlock. For a worker operation that can interact with an auction transaction, discover
the candidate and its auction without retaining an outbox row lock, acquire the gate and auction key,
then recheck and claim or transition the row in a short transaction; do not send a message while
holding these locks. Review claim/recovery batches, global operations, null-auction records,
deduplication conflicts and trigger/FK waits individually, and use barriers to establish whether
this ordering or another bounded interface is safe before changing worker grants.

**Worker source review increment (agent).** The effective email claim in migration 065 locks up to
100 eligible outbox rows with `FOR UPDATE SKIP LOCKED` before changing them to `processing`;
the broadcast claim in migration 054 does the same for one row. The audit triggers in migrations
035 and 054 do not insert an audit record for the transition to `processing`: they audit enqueue
and the respective sent/delivered and failed transitions. Therefore the audit foreign-key wait
identified above must not be attributed to claim itself on that evidence. The sent/delivered and
failed transitions still need analysis with their actual callers, row locks and parent references.
Email batch claim and both recovery paths also need review for multi-auction ordering, fairness and
bounded progress under the selected auction-row direction. This source inspection does not establish
a deadlock, rule out other triggers or wait edges, or verify the replacement.

**Terminal worker transitions, source review (agent).** The email worker calls the migration 029
sent, failed and retry functions after its send attempt; the retry function can itself transition to
failed. The broadcast worker similarly calls the migration 054 delivered, failed or retry function
after fan-out, and retry can transition to failed. These functions update a single processing outbox
row; the corresponding `AFTER UPDATE` trigger inserts an audit row for sent/delivered or failed,
including failure reached by retry exhaustion. That insert references the auction and lot when present
(migration 005), so parent foreign-key checks can follow the outbox row update. The application
worker source issues the delivery and database calls separately and contains no explicit transaction
around them; this observation does not cover other callers or connection wrappers.

Email bounce and complaint functions (migration 034) also update individual outbox rows, but the
migration 035 audit trigger does not insert an event for those statuses. Email recovery changes
processing rows to retrying and broadcast recovery changes them to pending in batches of up to 100;
those transitions likewise do not match the respective terminal audit branches. This identifies
specific source paths and potential wait edges, not a demonstrated deadlock: whether a foreign-key
check waits depends on the actual parent row lock mode and whether referenced values are null.
Before choosing worker coordination, test terminal transitions against the selected auction and lot
lock modes, including retry exhaustion and null references; inspect other triggers and callers, and
test batch claim and recovery fairness and multi-auction ordering. The global graph and replacement
remain open.

**Synthetic lock-mode probe (agent).** On a fresh PostgreSQL 16 installation with migrations
001–074, `email terminal audit foreign key responds to auction row lock mode` in
`packages/db/tests/place-bid-function.test.js` passed. With an email referencing an auction and lot,
the worker's sent transition waited while another transaction held that auction `FOR UPDATE`, then
completed when the lock was released. The same transition completed while the auction was held
`FOR NO KEY UPDATE`; the worker transaction was rolled back in each case. This supports the
expected foreign-key lock interaction for this path and fixture, but does not prove the complete
wait graph, safety of the weaker lock for auction changes, behavior for lots, failure/retry,
null references or either replacement protocol.

The probe was extended and renamed to `email terminal audit foreign keys respond to auction and lot
row lock modes`. On another fresh synthetic PostgreSQL 16 build with migrations 001–074, it passed
for both parent types: the sent transition waited for the specific transaction holding `FOR UPDATE`
and completed under `FOR NO KEY UPDATE`. The worker transaction was rolled back each time. This
does not establish a deadlock or determine which lock mode is safe for auction transactions; other
terminal paths, null references and the complete graph remain open.

For an eligible new bid, extension uses the same post-lock decision time and cannot shorten the
current deadline. The implementation review must settle a no-increase outcome and its counter/audit
behavior, validate trigger-window and extension values and the configured cap, and specify which
shared deadline governs each open lot. Treat live configuration changes and manual intervention as
unavailable until their authorization, audit and locking contracts are defined. The first-release
staggered schedule and its interaction with shared closing still need a separately specified mapping;
do not silently infer that all staggered lots share one deadline or mark either mode accepted.

#### 9.1 Lock the lot row

The lot row is the serialization point for bids on the same lot.

```sql
select *
into v_lot
from lots
where tenant_id = current_setting('app.current_tenant_id')::uuid
  and auction_id = p_auction_id
  and id = p_lot_id
for update;
```

This prevents two transactions from simultaneously deciding that two different bidders are the current leader of the same lot.

#### 9.2 Serialize the bidder registration across lots

The lot lock protects one lot. It does not protect the bidder from bidding on multiple lots at the same time and exceeding their winning-lot limit.

After resolving the bidder's auction registration, acquire a transaction-scoped advisory lock:

```sql
perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));
```

This serializes bid attempts by the same auction registration across different lots; it does not replace the agreed auction-wide lock direction.

Project rules require a transaction-scoped advisory lock for same-registration bidding across
lots. Its placement and coordination with other operations remain subject to the shared review.

#### 9.3 Lock affected registration rows in deterministic order

Affected registrations are:

```text
the new bidder's auction registration
the old leading bidder's auction registration, if different and not null
```

Lock them in deterministic UUID order:

```sql
select *
from auction_registrations
where tenant_id = v_tenant_id
  and id = any(v_affected_registration_ids)
order by id
for update;
```

This protects count updates and reduces deadlock risk.

#### 9.4 Recommended transaction isolation level

Proposed starting point, subject to the shared locking and concurrency review:

```text
READ COMMITTED + explicit row locks + bidder-registration advisory locks
```

Review isolation, retry behavior and contention together as part of the locking protocol.

> **Review update:** The effective bid, close and batch paths have conflicting lock orders that must
> be replaced before the target protocol is implemented. The [external feedback assessment](database-and-rls.md#assessment-of-external-postgresql-feedback)
> records the proposed isolation and retry baseline, limits of the advisory-root and claim suggestions,
> and remaining review and concurrency tests. The auction-wide direction is agreed; no complete replacement protocol is approved or verified.

#### Registration state and locking review

Resolving a registration's identity before locking does not make its count, limit or eligibility
state current. Before deciding a limit, read the relevant current registration and lot state under
the reviewed locks. A self-raise does not add a counted lot; a new leader can add one and may
remove one from the previous leader. These decisions and their updates must remain consistent with
concurrent bids on the same and different lots, close outcomes, withdrawals and staff limit or
eligibility changes.

Backend/database and auction-domain review must establish the complete acquisition order,
advisory-lock scope, deterministic locking of all affected registrations, fresh reads, timeout and
retry behavior, and coordination with staff and close paths. The examples above do not resolve those
choices. Record the reviewed protocol here and in the [close contract](lot-closing.md#6-worker-architecture), and
test concurrent cross-lot bids near the limit, self-raises, outbids and staff/close races.

---

### 10. Canonical Transaction Flow

**Agreed product decision — bid decision time (2026-11-17):** For a new bid, capture one
actual database wall-clock time (`clock_timestamp()`) after acquiring all locks required for the
bid decision and reading the applicable current deadline under the reviewed locking protocol. This
is the bid's decision time. Reject it as `LOT_CLOSED` when that time is at or after the deadline;
a bid waiting for a lock past the deadline is late even if it was submitted earlier. Use the same
decision time to determine soft-close eligibility. A decision made before the deadline may commit
afterward; closing must wait for the transaction and then evaluate its committed state, including
any extension. An idempotent replay returns the original decision and makes no new timing decision
or extension. Record the decision time distinctly from transaction-start timestamps.

The product owner reaffirmed this rule on 2026-11-27, including rejection exactly at the deadline,
bidder-facing guidance to bid early, and safe recovery of an uncertain response with the original
request identity. This acceptance does not establish that the current code follows the rule or that
the remaining auction-wide lock graph has been reviewed.

**Agreed product outcomes (2026-11-25):** Decide a bid atomically against current eligibility,
lot state, applicable deadline, amount and winning limit; commit its accepted effects together or
none. Resolve competing bids, closing and relevant staff changes in a consistent order, with each
later decision observing the earlier committed result. If revocation takes effect first, reject the
subsequent bid; revocation after an eligible accepted bid does not erase it. The reviewed protocol
must enforce these outcomes in both shared and individual closing modes.

If a bidder's result cannot be established after a communication or system failure, present it as
unknown, not failed, and offer refresh or a safe retry with the same request identity. A replay must
not create another bid or extension; replay access remains subject to the separate authorization
review. Explain the decision-time rule to bidders and test peak-load delays near closing.

The agreed [auction lifecycle](auction-rules.md#7-auction-open-rules) permits an eligible open lot to accept bids
while its auction is `open` or `closing`, before the lot's own effective deadline. `closing` begins
after the first lot closes if other lots remain unfinished; the auction becomes `closed` after all
active lots have final outcomes or are withdrawn. Other eligibility and applicable deadline checks
still apply. For an accepted bid that qualifies for [soft close](auction-rules.md#17-soft-close-rules), calculate the
extension from this same decision time; the effective deadline must not move earlier. Rejected bids
and idempotent replays do not extend it.

This rule is agreed; implementation and verification remain open. PostgreSQL `now()` uses
transaction-start time, so the implementation requires a fresh wall-clock value. Update the transaction
specification and implementation together after review; test contention across the deadline, the
exact boundary, delayed commit, soft-close windows, replays, failure and concurrent closing.

#### Bid timing and lifecycle questions for review

The decision-time rule does not settle the following. Backend/database and auction-domain review is required for the protocol; security and operations review applies to permissions and
clock/failure handling. The agent may perform these reviews under the constitution. Record resulting decisions
in this contract and, where shared, the [close-worker contract](lot-closing.md#6-worker-architecture).

- **Shared locks and fresh state:** Determine the complete lock order across bids, closing and
  staff changes, including which auction, lot and registration state must be freshly read under
  those locks. Approve the end-to-end protocol through this review.
- **Applicable deadlines:** Determine how lot-level and auction-level trailing deadlines interact,
  which current values govern each decision and how close observes a committed extension.
- **Deadline changes and configuration:** Review who may change deadlines and soft-close settings,
  when changes take effect and how concurrent decisions preserve the rule that a deadline never
  moves earlier. Decide configuration constraints and behavior when decision time plus the
  extension would not increase the current deadline, including the maximum-extension case.
- **Lifecycle concurrency:** Determine how bid and close transactions coordinate the first and
  last lot transitions with staff changes, without rejecting an otherwise eligible lot merely
  because the auction is `closing`.
- **Clock and recovery:** Review database clock monitoring and response to clock anomalies, as
  well as lock and transaction timeouts, retry behavior and their effect on bid decisions.

The following logical illustration requires revision and an approved lock order after the [shared review](#registration-state-and-locking-review):

```text
1. Resolve tenant context from current_setting.
2. Validate raw input amount and idempotency key shape.
3. Resolve active user, bidder profile, and auction registration.
4. Claim or read idempotency record for tenant + auction + lot + registration + key.
5. Lock lot row.
6. Load auction row.
7. Acquire bidder-registration advisory lock.
8. Identify old leading registration.
9. Lock affected registration rows in deterministic order.
   Re-read relevant registration count, limit and eligibility state under the reviewed locks.
10. Validate auction state.
11. Validate lot status.
12. Capture the agreed decision time after all required locks; compare it with the applicable locked deadline.
13. Validate account, registration, terms, deposit, proof, and manual block state.
14. Compute whether the bid would add a counted lot.
15. Validate resulting winning-lot count against the approved limit.
16. Compute next required bid.
17. Validate amount.
18. Insert accepted bid.
19. Update lot current bid/current leader.
20. Update winning-lot counts.
21. Recalculate readiness for affected registrations.
22. Apply soft close if required.
23. Write audit events.
24. Insert email_outbox rows where configured.
25. Store final idempotency response.
26. Return response JSON.
```

Current lot and registration decisions must use fresh state under the reviewed locks. In particular,
deadline, next-required-bid and winning-limit validation must not use stale pre-lock values.

---

### 11. Step-by-Step Rules

#### Step 1: Resolve tenant context (legacy)

This step describes the current tenant-dependent transaction, not the target contract.

Inside the function:

```sql
v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;
```

If tenant context is missing, invalid, or null:

```text
raise exception
rollback transaction
return system error from API layer
```

This is a programming/configuration failure, not a normal bidder rejection.

#### Step 2: Validate raw input

Reject before deeper processing if:

```text
amount is null
amount <= 0
amount has invalid currency precision
idempotency key is missing
idempotency key is too long
idempotency key has invalid format
```

Recommended rejection codes:

```text
INVALID_AMOUNT
INVALID_CURRENCY_PRECISION
MISSING_IDEMPOTENCY_KEY
INVALID_IDEMPOTENCY_KEY
```

Money must be handled with PostgreSQL `numeric`, not floating point.

#### Step 3: Resolve user, bidder profile, and registration

The bidder must have:

```text
an active users row
a tenant-specific bidder_profiles row
an auction_registrations row for this auction
accepted terms where required
approved or otherwise bid-eligible registration state
```

Reject if:

| Condition | Code |
|---|---|
| User missing or not authenticated | `BIDDER_NOT_LOGGED_IN` |
| User suspended or closed | `BIDDER_ACCOUNT_NOT_ACTIVE` |
| Bidder profile missing | `BIDDER_NOT_REGISTERED` |
| Auction registration missing | `BIDDER_NOT_REGISTERED` |

A bidder account alone never grants permission to bid in every auction.

#### Step 4: Claim or read idempotency record

After resolving `auction_registration_id`, the tenant-free target scopes the stable bid request
identifier (the idempotency key) to:

```text
auction_id + lot_id + auction_registration_id + idempotency_key
```

The existing implementation still includes `tenant_id` until its reviewed replacement is in place.
Enforce uniqueness on the four target fields. The separately assigned `request_id` is for tracing a
network attempt; a retry must reuse the original bid's idempotency key.

Proposed claim pattern, subject to review of concurrent requests, rollback and the schema (the
illustrative table above does not yet represent a processing state):

```text
attempt to insert a processing idempotency record
if insert succeeds, continue processing
if a matching committed request exists, compare the request before replaying its original result
if the request differs, reject key reuse without mutating bid state
coordinate concurrent claims and failed or rolled-back claims under the reviewed protocol
```

The target idempotency record should store:

```text
auction_id
lot_id
auction_registration_id
idempotency_key
request_hash or request metadata hash
result_status
bid_id if accepted
bid_attempt_id if rejected and retained
response_payload
created_at
completed_at
```

If the same idempotency key is reused with a materially different request body, return:

```text
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

This prevents accidental reuse of a key for a different amount.

#### Idempotency retention and late retries

The four-part tenant-free boundary applies to concurrent duplicate requests and retries. On
2026-11-26 the product owner decided to retain committed request identifiers, the information needed
to compare requests, and original accepted or rejected results permanently, without expiration or
routine cleanup, just like bidding history. A matching authorized replay returns the original
decision without repeating effects; materially different reuse is rejected. Keep access protected
and minimize stored personal or sensitive information while retaining the data needed for replay.
Any exceptional deletion or retention obligation must be resolved explicitly; it is not a routine
expiry mechanism. The existing schema's required `expires_at` is legacy; remove the column and its constraint in the
reviewed tenant-free implementation, together with the bid function's explicit expiry write. The
target schema requires no expiry date.

The concurrent claim, rollback and unknown-outcome protocol remains subject to database and
security review, including unfinished claims. Verify concurrent duplicates, changed requests,
replay of accepted and rejected outcomes after long intervals and restarts, and denial after
revocation. Never treat an unresolvable old request as a new bid silently.

For current bid, leading status and next required amount, obtain a separate authoritative lot
snapshot. If freshness cannot be established, show that the position may be out of date, offer a
retry and disable bidding until freshness is restored. Review response field names and verify a
replay after another bidder changes the lot, including snapshot failure and recovery.

#### Step 5: Lock lot row

Lock by tenant, auction, and lot.

If the lot is not found, return:

```text
LOT_NOT_FOUND
```

For bidder-facing UX, this may be translated to:

```text
This lot is not available.
```

#### Step 6: Load auction row

Load the auction by `tenant_id` and `auction_id`.

Allowed bidding statuses:

```text
open
closing, only if the specific lot is still open and before effective_close_at
```

Reject if:

```text
auction missing
auction is draft
auction is published but not open
auction is closed
auction is archived
the applicable reviewed time check is before bidding_opens_at
```

Rejection code:

```text
AUCTION_NOT_OPEN
```

#### Step 7: Acquire bidder-registration advisory lock

After resolving the registration and before validating limit state:

```sql
perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));
```

This protects the bidder's limit across simultaneous bids on different lots.

#### Step 8: Lock affected registrations

Determine:

```text
v_new_registration_id = bidder's auction registration
v_old_registration_id = lot.current_leading_registration_id, if any
```

Lock both if they are different. Lock only once for same-bidder self-raise.

#### Step 9: Validate lot status

Reject if:

| Stored lot status | Code |
|---|---|
| `draft` | `LOT_NOT_OPEN` |
| `published` | `LOT_NOT_OPEN` |
| `sold` | `LOT_CLOSED` |
| `passed` | `LOT_CLOSED` |
| `withdrawn` | `LOT_WITHDRAWN` |
| `archived` | `LOT_CLOSED` |

Only `lot.status = 'open'` can accept bids.

#### Step 10: Validate effective close time

Use the [agreed decision time](#10-canonical-transaction-flow), captured after all required locks
and the current applicable deadline have been read under the reviewed protocol. Reject as
`LOT_CLOSED` at or after that deadline, even if the close worker has not finalized the lot. The
shared lock order and applicable deadlines remain [open for review](#bid-timing-and-lifecycle-questions-for-review).

#### Step 11: Validate registration eligibility

The registration must be bid-eligible based on current relevant state read under the
[reviewed locks](#registration-state-and-locking-review).

Reject if:

| Condition | Code |
|---|---|
| Terms not accepted | `TERMS_NOT_ACCEPTED` |
| Registration pending | `REGISTRATION_PENDING` |
| Registration awaiting review | `REGISTRATION_PENDING` |
| Registration rejected | `REGISTRATION_REJECTED` |
| Registration blocked | `BIDDER_BLOCKED` |
| Manual block active | `BIDDER_BLOCKED` |
| Deposit required but missing | `DEPOSIT_REQUIRED` |
| Proof pending review | `PROOF_PENDING_REVIEW` |
| Proof rejected | `PROOF_REJECTED` |
| Deposit required but not verified | `DEPOSIT_NOT_VERIFIED` |

Manual blocks must never be automatically reversed by bid placement or count recalculation.

#### Step 12: Compute whether the bid adds a counted lot

A counted winning lot is:

```text
an open lot the bidder is currently leading
or a closed sold lot won by the bidder
```

A bid adds a counted lot when:

```text
the lot has no current leading registration
or the current leading registration is different from the bidder's registration
```

A same-bidder self-raise does not add a counted lot.

```sql
v_would_add_count := (
  v_lot.current_leading_registration_id is null
  or v_lot.current_leading_registration_id <> v_new_registration_id
);
```

#### Step 13: Validate winning-lot limit

Use the current count and limit read under the reviewed locks, including changes by concurrent
bids, closing and authorized staff actions. The example calculations below do not define that
locking protocol.

Canonical fields on `auction_registrations`:

```text
current_leading_lot_count
sold_lot_count
total_winning_lot_count
max_winning_lot_limit
is_limit_unlimited
```

Rules:

```text
unlimited registration:
  track counts but do not block on count

max_winning_lot_limit = 0:
  bidder cannot acquire a counted lot

positive limit:
  bidder may acquire a counted lot only if resulting total count <= limit

same-bidder self-raise:
  allowed while current total count <= positive limit
  rejected if current total count is already above the approved limit
```

Compute:

```sql
v_resulting_total_count :=
  v_registration.total_winning_lot_count
  + case when v_would_add_count then 1 else 0 end;
```

Reject if:

```text
not unlimited
and max_winning_lot_limit = 0
and v_would_add_count = true
→ LIMIT_ZERO

not unlimited
and v_resulting_total_count > max_winning_lot_limit
→ LIMIT_REACHED
```

Important distinction:

```text
Bid validation uses resulting_count > limit to reject.
Readiness display uses current_count >= limit to show limit_reached after acceptance.
```

Example:

```text
Limit = 2
Current count = 1
Bid would add one counted lot
Resulting count = 2
Bid is allowed
After acceptance, readiness may show limit_reached for additional lots
```

#### Step 14: Compute next required bid

product uses fixed minimum increment per lot.

```text
If no current accepted bid:
  next_required_bid = opening_bid_amount

If current accepted bid exists:
  next_required_bid = current_bid_amount + minimum_bid_increment
```

Reject if:

```sql
p_amount < v_next_required_bid
```

Rejection code:

```text
BID_TOO_LOW
```

#### Step 15: Insert accepted bid

Insert only after all validation passes.

The `bids` table stores accepted bids only.

Required accepted bid fields include:

```text
tenant_id
auction_id
lot_id
bidder_profile_id
auction_registration_id
amount
currency
previous_bid_amount
resulting_bid_amount
previous_leading_registration_id
resulting_leading_registration_id
idempotency_key
request_id
submitted_at
accepted_at
```

Accepted bid history must be immutable. Later staff corrections, if ever added, must be separate audited actions, not silent rewrites of accepted bid history.

#### Step 16: Update lot current state

Update:

```text
current_bid_amount
current_leading_bidder_id, if retained for fast reads
current_leading_registration_id
bid_count
updated_at
```

The current leader becomes the bidder's auction registration.

Same-bidder self-raise updates the current amount and bid count but does not change the current leading registration.

#### Step 17: Update winning-lot counts

##### 17.1 Same-bidder self-raise

If `v_old_registration_id = v_new_registration_id`:

```text
do not change current_leading_lot_count
do not change sold_lot_count
do not change total_winning_lot_count
```

##### 17.2 First accepted bid on lot

New bidder gains one current-leading counted lot:

```text
current_leading_lot_count += 1
total_winning_lot_count += 1
```

##### 17.3 New bidder outbids previous bidder

Old bidder loses one current-leading counted lot:

```text
current_leading_lot_count -= 1
total_winning_lot_count -= 1
```

New bidder gains one current-leading counted lot:

```text
current_leading_lot_count += 1
total_winning_lot_count += 1
```

Counts must never go below zero. Use constraints and defensive updates.

#### Step 18: Recalculate readiness for affected registrations

Recalculate readiness for:

```text
new bidder registration
old leading bidder registration, if different
```

Readiness considers:

```text
user status
bidder profile status
auction status
registration status
accepted terms
proof status
deposit status
manual block
max winning-lot limit
is_limit_unlimited
total_winning_lot_count
```

After acceptance:

```text
new bidder may become limit_reached
old bidder may fall below limit and become ready again
manual block must not be automatically reversed
rejected registration must not become ready because of count changes
```

Recommended helper:

```sql
select recalculate_registration_readiness(v_registration_id);
```

#### Step 19: Apply soft close

Only an accepted new bid can qualify. Evaluate the trigger window and extension limit using the
same [decision time](#10-canonical-transaction-flow) and current deadline used for the bid decision.
Calculate the extension from that decision time and never move the deadline earlier. The exact
locking, configuration, maximum and no-increase behavior remain [open for review](#bid-timing-and-lifecycle-questions-for-review).

Example:

```text
current effective close: 2:00:00
bid accepted: 1:59:30
extension: 120 seconds
new effective close: 2:01:30
```

Rejected bids must not extend close time.

#### Step 20: Write audit events

At minimum, accepted bid flow should write audit events for:

```text
bid.accepted
bidder.became_leading_bidder
bidder.outbid, if previous leader changed
winning_lot_count.changed for affected registrations
bidder.limit_reached, if new bidder reaches limit
bidder.fell_below_limit, if old bidder falls below limit
lot.close_extended, if soft close applies
```

Rejected bid flow should write audit events for retained high-value rejections such as:

```text
LIMIT_REACHED
LOT_CLOSED
BIDDER_BLOCKED
DEPOSIT_NOT_VERIFIED
PROOF_PENDING_REVIEW
BID_TOO_LOW during active auction
```

Unexpected `SYSTEM_ERROR` reporting is subject to the separate [rollback review](#12-rejection-handling).

Audit events should include:

```text
tenant_id
auction_id
lot_id
actor_type
actor_user_id
affected_bidder_profile_id
affected_registration_id
action
before_state
after_state
reason
request_id
metadata
created_at
```

#### Step 21: Insert email outbox rows

The bid transaction may insert email outbox rows for:

```text
outbid notification to previous leader
bid accepted confirmation, if product enables it
soft-close extension notification, if product enables it
staff warning, if product enables it
```

product recommendation:

```text
Do not email bidders for every accepted bid by default.
Do queue outbid notification if bidder email alerts are enabled.
Do not let email delivery affect bid acceptance.
```

Required outbox rows are inserted inside the transaction; failure to insert them prevents that
transaction from committing. Email is sent asynchronously after commit, never inside the bid
transaction. A later delivery failure cannot undo an accepted bid.

#### Step 22: Store final idempotency response

After the final accepted or rejected response is built, update the idempotency row:

```text
result_status
bid_id
bid_attempt_id
response_payload
completed_at
```

If the transaction commits but the API response fails to reach the client, the client can retry with the same idempotency key and receive the original result.

---

### 12. Rejection Handling

An accepted bid and its required lot, count, readiness, audit, outbox and idempotency effects commit
atomically; an error before commit rolls them all back. A retained business rejection and its
required attempt, audit and idempotency effects also commit together without accepted-bid effects.
The precise rejection retention and audit requirements need review. A rolled-back transaction
cannot retain its own `SYSTEM_ERROR` attempt or audit row. Operational reporting and any separate
durable error-recording path are proposed until reviewed; do not classify an unexpected failure as
a committed business rejection by assumption.

#### 12.1 Rejection principles

A rejected bid must not:

```text
insert an accepted bid
update lot current bid
update current leading registration
update winning-lot counts
trigger soft close
queue outbid notification
create a final winning state
```

A rejected bid may:

```text
insert bid_attempt
write audit_event
store idempotency response
return decision-time bid and next-required amounts where safe
```

#### 12.2 `bid_attempts` retention policy

Record at least these rejected attempts:

```text
BID_TOO_LOW
LIMIT_ZERO
LIMIT_REACHED
LOT_CLOSED
LOT_WITHDRAWN
BIDDER_BLOCKED
DEPOSIT_NOT_VERIFIED
PROOF_PENDING_REVIEW
PROOF_REJECTED
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

Optionally skip noisy unauthenticated or malformed attempts that are already handled at the API/WAF layer.

#### 12.3 Standard rejection response shape

Historical response shape: the amounts and deadline reflect the original decision, not a current
snapshot. Field names require review under the [response contract](#6-response-contract).

```json
{
  "status": "rejected",
  "reason": "BID_TOO_LOW",
  "message": "Your bid must be at least the next required bid.",
  "auctionId": "uuid",
  "lotId": "uuid",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "effectiveCloseAt": "2026-07-01T21:01:00Z"
}
```

---

### 13. Rejection Reason Matrix

| Condition | Rejection Code | Bidder Message |
|---|---|---|
| User not authenticated | `BIDDER_NOT_LOGGED_IN` | Please log in before bidding. |
| Account suspended/closed | `BIDDER_ACCOUNT_NOT_ACTIVE` | Your account is not currently eligible to bid. |
| No auction registration | `BIDDER_NOT_REGISTERED` | You must register for this auction before bidding. |
| Terms not accepted | `TERMS_NOT_ACCEPTED` | Please accept the auction terms before bidding. |
| Registration pending/review | `REGISTRATION_PENDING` | Your registration is still awaiting approval. |
| Registration rejected | `REGISTRATION_REJECTED` | Your registration was not approved for this auction. |
| Manual block | `BIDDER_BLOCKED` | Your bidding access is currently blocked. Please contact the auction team. |
| Deposit required | `DEPOSIT_REQUIRED` | A deposit is required before you can bid. |
| Deposit not verified | `DEPOSIT_NOT_VERIFIED` | Your deposit has not been verified yet. |
| Proof pending review | `PROOF_PENDING_REVIEW` | Your proof of payment is still under review. |
| Proof rejected | `PROOF_REJECTED` | Your proof of payment was not approved. |
| Limit is zero | `LIMIT_ZERO` | Your bidding limit has not been approved yet. |
| Resulting count exceeds limit | `LIMIT_REACHED` | You have reached your approved winning-lot limit for this auction. |
| Auction not open | `AUCTION_NOT_OPEN` | This auction is not open for bidding. |
| Lot not open | `LOT_NOT_OPEN` | This lot is not open for bidding. |
| Lot already closed | `LOT_CLOSED` | This lot has closed. |
| Lot withdrawn | `LOT_WITHDRAWN` | This lot has been withdrawn. |
| Amount too low | `BID_TOO_LOW` | Your bid must be at least the next required bid. |
| Duplicate request | `DUPLICATE_BID_REQUEST` | This bid request was already processed. |
| Idempotency key reused differently | `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` | This bid request key was already used for a different bid. Please refresh and try again. |
| Unexpected failure | `SYSTEM_ERROR` | We could not safely place your bid. Please refresh and try again. |

The UI may translate these messages, but it must preserve the engine reason code for staff/support visibility.

---

### 14. Same-Bidder Self-Raise

Scenario:

```text
Bidder A currently leads Lot 4 at $100.
Bidder A submits $120.
```

Expected behavior:

```text
accept if amount >= next required bid
accept only if lot is open and before effective_close_at
accept only if registration is still otherwise eligible
do not increase current_leading_lot_count
do not increase total_winning_lot_count
insert accepted bid
update current bid amount
keep same current leading registration
write bid.accepted audit event
do not send outbid notification
apply soft close if inside trigger window
```

A same-bidder self-raise is not a new counted lot.

---

### 15. Concurrent Bid Scenarios

#### 15.1 Two bidders bid the same amount at nearly the same time

Initial state:

```text
current bid = $100
minimum increment = $10
next required = $110
Bidder A submits $110
Bidder B submits $110
```

Expected:

```text
One transaction locks the lot first and accepts $110.
Second transaction waits.
Second transaction resumes.
Next required is now $120.
Second transaction rejects BID_TOO_LOW.
Only one current leader exists.
```

#### 15.2 Second bid is still high enough

Initial state:

```text
current bid = $100
minimum increment = $10
Bidder A submits $110
Bidder B submits $130
```

Expected:

```text
Bidder A accepted first at $110.
Bidder B transaction resumes after the lot lock.
Next required is now $120.
Bidder B's $130 bid is valid.
Bidder B becomes current leader.
Bidder A loses one current-leading counted lot.
Bidder B gains one current-leading counted lot.
```

#### 15.3 Same bidder bids on two lots simultaneously near limit

Initial state:

```text
limit = 2
bidder currently leads 1 lot
bidder submits valid bids on two new lots at the same time
```

Expected with bidder-registration advisory lock:

```text
First transaction accepts, resulting count = 2.
Second transaction waits on the bidder registration advisory lock.
Second transaction resumes.
Resulting count would be 3.
Second transaction rejects LIMIT_REACHED.
```

Without the advisory lock, the bidder can exceed the winning-lot limit under concurrency. The advisory lock is therefore required.

#### 15.4 Duplicate idempotency key under concurrency

Expected:

```text
only one transaction processes the request
subsequent duplicate returns the stored response
no duplicate accepted bid is inserted
no duplicate outbid notification is queued
```

---

### 16. Soft-Close Edge Cases

#### 16.1 Accepted bid inside trigger window

```text
effective close = 2:00:00
trigger window = 120 seconds
extension = 120 seconds
bid accepted at 1:59:00
```

Expected:

```text
bid accepted
effective close becomes 2:01:00
soft_close_extension_count += 1
lot.close_extended audit event written
response softClose.extended = true
```

#### 16.2 Rejected bid inside trigger window

Expected:

```text
bid rejected
effective close unchanged
soft_close_extension_count unchanged
no lot.close_extended audit event
```

#### 16.3 Bid decision at or after effective close time

Expected:

```text
reject LOT_CLOSED
do not soft-close
do not update current bid
```

#### 16.4 Max extensions reached

Expected:

```text
bid may still be accepted if before effective close
no additional extension applied
response softClose.extended = false
```

---

### 17. System Error Handling

Unexpected failures must:

```text
roll back the transaction
not insert accepted bid
not update lot state
not update counts
not queue notifications
log structured error
return SYSTEM_ERROR from the API layer when safe
```

Structured operational reporting must not include proof contents, payment evidence, private URLs,
credentials or other sensitive data. A separate durable error record, if needed, requires review;
the rolled-back transaction cannot create it. Do not represent an unexpected failure as a committed
business rejection or report a definite failed bid when the commit outcome is unknown. Provide a
safe next step and a support reference where available; investigate and report operational failures
separately without changing the auction decision.

If an error occurs after the transaction commits but before the API response reaches the client:

```text
client retries with same idempotency key
server returns the original stored response
no duplicate accepted bid is created
```

This is one of the main reasons idempotency is mandatory.

---

### 18. Pseudocode

**Incomplete illustration:** The shared lock order and fresh reads require review. Apply the [decision-time contract](#10-canonical-transaction-flow) after all required locks;
review the [open questions](#bid-timing-and-lifecycle-questions-for-review) before implementation.

```text
function place_bid(...) returns jsonb:

  tenant_id = current_setting('app.current_tenant_id')

  validate amount and idempotency key shape

  resolve active user
  resolve bidder profile
  resolve auction registration

  claim or read idempotency row by:
    tenant + auction + lot + registration + key

  if duplicate found:
    return stored response

  lock lot for update
  load auction

  acquire advisory lock for bidder registration

  identify old leading registration
  lock affected registrations in UUID order
  re-read relevant registration state under the reviewed locks

  validate auction status and open time
  validate lot status
  read applicable current deadline under reviewed locks
  capture one database wall-clock decision time
  reject at or after the applicable deadline
  validate account, registration, terms, proof, deposit, and block state

  compute would_add_count
  compute resulting_total_count
  validate winning-lot limit

  compute next_required_bid
  validate amount

  insert accepted bid
  update lot current state
  update winning-lot counts
  recalculate readiness for affected registrations

  if accepted bid decision time is inside the soft-close trigger window:
    extend effective_close_at where allowed
    audit lot.close_extended

  audit bid.accepted and related state changes
  insert email_outbox rows where configured
  store accepted idempotency response

  return accepted response
```

---

### 19. Implementation skeleton

The former PL/pgSQL illustration was removed because it used transaction-start `now()` for the
bid deadline and used registration state read before locking for the winning-lot limit. A safe
executable skeleton depends on the [shared lock and fresh-state review](#bid-timing-and-lifecycle-questions-for-review).
Until then, use the [bid contract](#10-canonical-transaction-flow) as the incomplete specification,
not as migration SQL.

---

### 20. Helper Functions

Recommended helper functions:

```text
reject_bid(...)
claim_bid_idempotency(...)
complete_bid_idempotency(...)
compute_next_required_bid(...)
recalculate_registration_readiness(...)
insert_audit_event(...)
queue_email_outbox(...)
build_bid_response(...)
```

#### 20.1 `reject_bid(...)`

Should:

```text
build standard rejection JSON
insert bid_attempt when useful
insert audit_event when useful
store idempotency result when registration and valid key are available
return the rejection JSON
```

#### 20.2 `recalculate_registration_readiness(...)`

Should:

```text
evaluate all blockers
set readiness_status
set readiness_blockers
write audit event if readiness materially changed
never clear manual block automatically
```

#### 20.3 `queue_email_outbox(...)`

Should:

```text
insert email_outbox row
use dedupe_key where possible
never send email directly
```

---

### 21. Database Constraints and Indexes Supporting `place_bid(...)`

Recommended constraints and indexes:

```sql
-- Idempotency boundary.
create unique index bid_idempotency_keys_unique_idx
on bid_idempotency_keys (
  tenant_id,
  auction_id,
  lot_id,
  auction_registration_id,
  idempotency_key
);

-- Defensive duplicate accepted bid protection.
create unique index bids_idempotency_idx
on bids (
  tenant_id,
  auction_id,
  lot_id,
  auction_registration_id,
  idempotency_key
);

-- Fast bid history lookup.
create index bids_lot_time_idx
on bids (tenant_id, auction_id, lot_id, accepted_at desc);

-- Fast registration lookup.
create unique index auction_registrations_unique_bidder_idx
on auction_registrations (tenant_id, auction_id, bidder_profile_id);

-- Fast current lot lookup.
create index lots_bidding_lookup_idx
on lots (tenant_id, auction_id, id, status);
```

Required defensive checks:

```text
bid amount > 0
opening_bid_amount > 0
minimum_bid_increment > 0
current_bid_amount is null or current_bid_amount > 0
effective_close_at >= scheduled_close_at
current_leading_lot_count >= 0
sold_lot_count >= 0
total_winning_lot_count >= 0
max_winning_lot_limit >= 0 when not null
```

---

### 22. Observability

Every bid attempt should produce structured logs with:

```text
request_id
tenant_id
auction_id
lot_id
bidder_user_id
bidder_profile_id if resolved
auction_registration_id if resolved
idempotency_key hash, not raw key if preferred
attempted_amount
result status
rejection reason
latency_ms
lock_wait_ms if measurable
soft_close_extended
old_leader_changed
```

Do not log proof-of-payment documents, full sensitive metadata, or raw private document paths.

#### 22.1 Metrics

Recommended metrics:

```text
bid.accepted.count
bid.rejected.count by reason
bid.duplicate.count
bid.system_error.count
bid.latency.p50/p95/p99
bid.lock_wait_time
soft_close.extended.count
limit_reached.rejection.count
lot_closed.rejection.count
bid_too_low.rejection.count
```

#### 22.2 Alarms

Recommended alarms:

```text
Bid API p95 latency above pilot threshold
Bid API system errors above threshold
Database deadlock detected
Database lock timeout detected
Unexpected idempotency conflict spike
Unexpected SYSTEM_ERROR spike
```

`LOT_CLOSED`, `LIMIT_REACHED`, and `BID_TOO_LOW` spikes may be informational during auction close windows unless paired with system errors.

---

### 23. Required Test Scenarios

The lists below are future verification requirements. Before implementation, review the reconciled bid contract from backend/database and
auction-domain perspectives, with security review for authorization and RLS and operational review
for clock monitoring, errors and recovery. Review the shared bid/close/staff lock order, fresh reads,
applicable deadlines and lifecycle transitions; extension configuration; idempotency storage,
permanent retention and late-retry enforcement; response semantics; and atomic audit/outbox and error handling. Record
decisions, authorship and evidence in the relevant contract sections; agent review is permitted subject to the constitution’s stop conditions.

After those decisions, implementation verification must cover the scenarios below and the following
boundary cases. Record environment, version, results and failures in the active feature or linked evidence;
do not mark a case passed from its presence in this list.

- Decision exactly at the deadline rejects; a lock wait crossing it rejects; a pre-deadline
  decision may commit afterward. Exercise concurrent closing and the applicable trailing deadlines.
- Accepted and rejected bids inside and outside the soft-close window; decision-time extension
  base, maximum extensions, deadline-preserving configuration and the reviewed no-increase case.
- Eligible bids during `closing`, first/last lot status transitions, and concurrent staff deadline,
  limit or eligibility changes; fresh registration state after locks, including same-lot and
  cross-lot bids, self-raises and winning-limit races.
- Concurrent identical requests, changed-amount reuse and late replays under the reviewed retention
  policy; replay after another bid changes the lot, plus current-snapshot failure and recovery.
- Accepted and retained-rejection audit and idempotency effects, outbox insertion failure and
  rollback, post-commit delivery failure, and safe reporting of unexpected failures. Verify no
  duplicate side effects and no sensitive evidence in operational output.

#### 23.1 Basic bid tests

```text
first valid bid accepted
first bid below opening rejected
second bidder outbids first
bid below next required rejected
same bidder self-raises
same-bidder self-raise does not change count
duplicate request returns original result
idempotency key reused with different amount is rejected
stale bid amount rejected after newer bid accepted
```

#### 23.2 Eligibility tests

```text
unregistered bidder cannot bid
terms-not-accepted bidder cannot bid
pending registration cannot bid
proof pending review cannot bid
proof rejected cannot bid
deposit verified + approved bidder can bid
manually blocked bidder cannot bid
suspended user cannot bid
```

#### 23.3 Limit tests

```text
zero limit cannot acquire a counted lot
bidder below positive limit can bid
bidder reaches limit after accepted bid
bidder at limit cannot bid on another lot
bidder can self-raise while exactly at positive limit on the same lot
bidder over lowered limit cannot self-raise until resolved
bidder falls below limit after being outbid
manual block prevents automatic re-eligibility
staff-raised limit restores eligibility after readiness recalculation
staff-lowered limit restricts new counted lots
```

#### 23.4 Race and consistency tests

```text
two bidders bid same amount at same time
only one current leader exists
second bid validates against updated current bid
same bidder bids on two lots simultaneously near limit
duplicate idempotency key under concurrency creates only one accepted bid
partial transaction failure leaves no accepted bid
old and new registration counts remain correct after outbid race
```

#### 23.5 Soft-close tests

```text
accepted bid inside trigger window extends close
rejected bid inside trigger window does not extend close
accepted bid outside trigger window does not extend close
max extension cap is respected
new effective close time returned in response
lot.close_extended audit event written
```

#### 23.6 Audit and outbox tests

```text
bid.accepted audit written
retained bid.rejected audit written
bidder.outbid audit written
winning_lot_count.changed audit written
bidder.limit_reached audit written when applicable
lot.close_extended audit written when applicable
email_outbox row inserted for outbid notification if enabled
email_outbox failure does not affect accepted bid transaction after commit
```

#### 23.7 RLS tests

```text
bidder cannot bid against another tenant's auction
bidder cannot resolve another tenant's lot through guessed UUIDs
bidder cannot use valid auction_id with wrong tenant context
application role cannot bypass RLS
SET LOCAL tenant context clears after transaction
```

---

### 24. Performance Targets for Pilot

Initial non-contractual engineering targets:

```text
p95 place_bid latency under normal pilot load: < 300ms
p99 place_bid latency under pilot stress test: < 750ms
no correctness failures under concurrent bid tests
no duplicate accepted bids under retry tests
no winning-lot limit violations under concurrent multi-lot bid tests
```

Correctness is more important than hitting latency targets during the first pilot. If latency and correctness conflict, preserve correctness and then optimize.

---

### 25. Non-Goals for the product `place_bid(...)`

Proxy/automatic bidding is supported by `place_bid(...)` through the `bidMode: 'proxy'` request
mode and is specified in the implemented Slice 19 bid-engine behavior.

Do not include in product:

```text
sealed bids
buy-now
make-offer
floor bids
live webcast bids
bid cancellation by ordinary staff
reopening closed lots
advanced reserve-price behavior
multi-currency bidding inside one auction
complex bid increment tables
payment capture
automatic deposit verification
```

AuctionPro bid engine is for native timed online auctions with deposit-backed winning-lot limits and staff oversight.

---

### 26. Definition of Done

Production readiness for `place_bid(...)` requires all of the following:

```text
RLS enabled and tested on all tenant-owned tables touched by place_bid
API transaction wrapper uses SET LOCAL correctly
function does not accept tenant_id as a direct argument
lot row lock implemented
bidder-registration advisory lock implemented
affected registration rows locked in deterministic order
idempotency implemented with canonical boundary
accepted bid insert implemented into bids only
rejected attempt handling implemented through bid_attempts
current lot state update implemented
winning-lot count update implemented
readiness recalculation implemented
soft-close extension implemented
audit events implemented
email_outbox insert implemented where enabled
clear accepted/rejected/duplicate responses implemented
concurrent bid tests pass
limit tests pass
RLS tenant-isolation tests pass
soft-close tests pass
audit tests pass
latency benchmark completed
structured logging and metrics implemented
```

---

### 27. Final Recommendation

Build `place_bid(...)` as the first serious backend milestone after the core schema, RLS policies, and authentication/tenant-resolution foundation are in place.

Do not defer this complexity to the application layer.

The safest product implementation is:

```text
API receives bid request
API authenticates bidder
API resolves tenant context
API authorizes tenant/account relationship
API opens PostgreSQL transaction
API sets RLS context with SET LOCAL
API calls place_bid(...)
PostgreSQL locks lot and registration state
PostgreSQL validates eligibility, amount, limit, and close time
PostgreSQL inserts accepted bid or retained rejected attempt
PostgreSQL updates lot/count/readiness state
PostgreSQL writes audit/outbox/idempotency records
API commits
API returns exact result
```

This design gives AuctionPro the best chance of surviving real auction-day pressure without corrupting bid state, exceeding bidder limits, losing auditability, or confusing staff and bidders.


