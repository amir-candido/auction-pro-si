# AuctionPro `place_bid(...)` Transaction Specification

**Status:** Proposed - rewritten canonical product transaction design  
**Original document:** AuctionPro `place_bid(...)` Transaction Specification  
**Rewritten date:** July 1, 2026  
**Primary audience:** Backend engineering, database engineering, QA, security, and implementation partners  
**Related documents:** Single-instance client deployment decision; AuctionPro Database Schema and RLS Design

---

## 1. Executive Decision

`place_bid(...)` is the most important correctness boundary in AuctionPro.

Each client installation is single-tenant. Tenant context and RLS in this specification describe
the existing data and authorization boundaries, which remain required.

For the product, bid placement must be implemented as a single PostgreSQL transaction called by the API layer. The API handler authenticates the caller, resolves tenant context, validates the request shape, opens a transaction, sets RLS context with `SET LOCAL`, calls `place_bid(...)`, commits or rolls back, and returns the resulting JSON response.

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

## 2. Canonical product Decisions Resolved by This Rewrite

This rewrite intentionally resolves ambiguity from the broader spec set.

```text
The bids table stores accepted bids only.
Rejected, duplicate, invalid, and system-error attempts live in bid_attempts when retained.
Bid idempotency is scoped to tenant + auction + lot + auction_registration + idempotency key.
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

## 3. Non-Negotiable Engineering Principles

### 3.1 Correctness before convenience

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

### 3.2 PostgreSQL is the durable source of truth

Accepted bids, current lot state, current leading registration, winning-lot counts, soft-close extensions, audit events, and outbox rows must be recoverable from PostgreSQL.

Do not rely on API or worker process memory, browser state, CloudWatch logs, HTTP responses, Redis, SSE events, WebSockets, or future read models as the source of truth.

### 3.3 One transaction owns the bid decision

A bid is accepted or rejected inside one database transaction.

A successful accepted bid transaction must leave the database internally consistent. A failed transaction must not leave a partial accepted bid.

### 3.4 Tenant isolation is mandatory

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

### 3.5 Idempotency is mandatory

Every bid request must include an idempotency key.

The same logical bid request must not create multiple accepted bids, even if the bidder double-clicks, the network times out, a server retries, or the frontend retries after an ambiguous response.

---

## 4. API Command Boundary

Bid placement is exposed as:

```http
POST /auctions/{auctionId}/lots/{lotId}/bids
```

### 4.1 API handler responsibilities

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

### 4.2 API handler must not do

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

## 5. Request Contract

### 5.1 Request body

```json
{
  "amount": "250.00",
  "idempotencyKey": "3f9abdd5-2c1b-4d56-bd53-e85fd06f4d73"
}
```

### 5.2 Required request fields

| Field | Required | Notes |
|---|---:|---|
| `amount` | Yes | Decimal amount as a string. Do not use floating point values for money. |
| `idempotencyKey` | Yes | Client-generated UUID or server-issued bid attempt token. |

### 5.3 Server-supplied context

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

## 6. Response Contract

The function returns JSONB. The API handler should pass the response through with minimal transformation.

### 6.1 Accepted response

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

### 6.2 Rejected response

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

### 6.3 Duplicate response

If the same idempotency key is submitted again for the same tenant, auction, lot, and auction registration, return the stored result.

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

## 7. Database Function Signature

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

## 8. Tables Touched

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

## 9. Required Locking Strategy

### 9.1 Lock the lot row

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

### 9.2 Serialize the bidder registration across lots

The lot lock protects one lot. It does not protect the bidder from bidding on multiple lots at the same time and exceeding their winning-lot limit.

After resolving the bidder's auction registration, acquire a transaction-scoped advisory lock:

```sql
perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));
```

This serializes bid attempts by the same auction registration across different lots without locking the entire auction.

This lock is mandatory for the product correctness.

### 9.3 Lock affected registration rows in deterministic order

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

### 9.4 Recommended transaction isolation level

Start with:

```text
READ COMMITTED + explicit row locks + bidder-registration advisory locks
```

Do not start with `SERIALIZABLE` unless concurrent stress tests demonstrate anomalies that explicit locks cannot address. `SERIALIZABLE` can create avoidable retry pressure during auction-day traffic.

---

## 10. Canonical Transaction Flow

The function should follow this logical sequence:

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
10. Validate auction state.
11. Validate lot status.
12. Validate effective close time using server time after the lot lock.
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

Validation that depends on current lot state must happen after the lot lock. In particular, close-time and next-required-bid validation must not be based on stale pre-lock state.

---

## 11. Step-by-Step Rules

### Step 1: Resolve tenant context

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

### Step 2: Validate raw input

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

### Step 3: Resolve user, bidder profile, and registration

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

### Step 4: Claim or read idempotency record

After resolving `auction_registration_id`, idempotency is scoped as:

```text
tenant_id + auction_id + lot_id + auction_registration_id + idempotency_key
```

Canonical unique constraint:

```sql
create unique index bid_idempotency_keys_unique_idx
on bid_idempotency_keys (
  tenant_id,
  auction_id,
  lot_id,
  auction_registration_id,
  idempotency_key
);
```

Recommended implementation pattern:

```text
attempt to insert a processing idempotency record
if insert succeeds, continue processing
if unique conflict occurs, read the existing committed response
return the existing response without mutating state
```

The idempotency record should store:

```text
tenant_id
auction_id
lot_id
auction_registration_id
idempotency_key
request_hash or request metadata hash
result_status
bid_id if accepted
bid_attempt_id if rejected and retained
response_payload
expires_at
created_at
completed_at
```

If the same idempotency key is reused with a materially different request body, return:

```text
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

This prevents accidental reuse of a key for a different amount.

### Step 5: Lock lot row

Lock by tenant, auction, and lot.

If the lot is not found, return:

```text
LOT_NOT_FOUND
```

For bidder-facing UX, this may be translated to:

```text
This lot is not available.
```

### Step 6: Load auction row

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
now() is before bidding_opens_at
```

Rejection code:

```text
AUCTION_NOT_OPEN
```

### Step 7: Acquire bidder-registration advisory lock

After resolving the registration and before validating limit state:

```sql
perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));
```

This protects the bidder's limit across simultaneous bids on different lots.

### Step 8: Lock affected registrations

Determine:

```text
v_new_registration_id = bidder's auction registration
v_old_registration_id = lot.current_leading_registration_id, if any
```

Lock both if they are different. Lock only once for same-bidder self-raise.

### Step 9: Validate lot status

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

### Step 10: Validate effective close time

Server time is authoritative.

Reject if:

```sql
now() >= v_lot.effective_close_at
```

Rejection code:

```text
LOT_CLOSED
```

This check must occur after the lot row lock. A bid that begins processing after the effective close time is rejected even if the close worker has not yet persisted `sold` or `passed`.

### Step 11: Validate registration eligibility

The registration must be bid-eligible.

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

### Step 12: Compute whether the bid adds a counted lot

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

### Step 13: Validate winning-lot limit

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

### Step 14: Compute next required bid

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

### Step 15: Insert accepted bid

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

### Step 16: Update lot current state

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

### Step 17: Update winning-lot counts

#### 17.1 Same-bidder self-raise

If `v_old_registration_id = v_new_registration_id`:

```text
do not change current_leading_lot_count
do not change sold_lot_count
do not change total_winning_lot_count
```

#### 17.2 First accepted bid on lot

New bidder gains one current-leading counted lot:

```text
current_leading_lot_count += 1
total_winning_lot_count += 1
```

#### 17.3 New bidder outbids previous bidder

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

### Step 18: Recalculate readiness for affected registrations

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

### Step 19: Apply soft close

Soft close applies only to accepted bids.

Apply soft close when all are true:

```text
auction.soft_close_enabled = true
lot.status = open
bid accepted
now() < lot.effective_close_at
now() >= lot.effective_close_at - soft_close_trigger_seconds
soft_close_max_extensions is null or not reached
```

Recommended behavior:

```text
Extend from current effective_close_at, not from now().
```

Example:

```text
current effective close: 2:00:00
bid accepted: 1:59:30
extension: 120 seconds
new effective close: 2:02:00
```

Rejected bids must not extend close time.

### Step 20: Write audit events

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
SYSTEM_ERROR
```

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

### Step 21: Insert email outbox rows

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

Email rows are inserted inside the transaction but sent asynchronously later.

### Step 22: Store final idempotency response

After the final accepted or rejected response is built, update the idempotency row:

```text
result_status
bid_id
bid_attempt_id
response_payload
completed_at
expires_at
```

If the transaction commits but the API response fails to reach the client, the client can retry with the same idempotency key and receive the original result.

---

## 12. Rejection Handling

### 12.1 Rejection principles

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
return current bid and next required bid where safe
```

### 12.2 `bid_attempts` retention policy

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
SYSTEM_ERROR
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

Optionally skip noisy unauthenticated or malformed attempts that are already handled at the API/WAF layer.

### 12.3 Standard rejection response shape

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

## 13. Rejection Reason Matrix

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

## 14. Same-Bidder Self-Raise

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

## 15. Concurrent Bid Scenarios

### 15.1 Two bidders bid the same amount at nearly the same time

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

### 15.2 Second bid is still high enough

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

### 15.3 Same bidder bids on two lots simultaneously near limit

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

### 15.4 Duplicate idempotency key under concurrency

Expected:

```text
only one transaction processes the request
subsequent duplicate returns the stored response
no duplicate accepted bid is inserted
no duplicate outbid notification is queued
```

---

## 16. Soft-Close Edge Cases

### 16.1 Accepted bid inside trigger window

```text
effective close = 2:00:00
trigger window = 120 seconds
extension = 120 seconds
bid accepted at 1:59:00
```

Expected:

```text
bid accepted
effective close becomes 2:02:00
soft_close_extension_count += 1
lot.close_extended audit event written
response softClose.extended = true
```

### 16.2 Rejected bid inside trigger window

Expected:

```text
bid rejected
effective close unchanged
soft_close_extension_count unchanged
no lot.close_extended audit event
```

### 16.3 Bid begins processing at or after effective close time

Expected:

```text
reject LOT_CLOSED
do not soft-close
do not update current bid
```

### 16.4 Max extensions reached

Expected:

```text
bid may still be accepted if before effective close
no additional extension applied
response softClose.extended = false
```

---

## 17. System Error Handling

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

If an error occurs after the transaction commits but before the API response reaches the client:

```text
client retries with same idempotency key
server returns the original stored response
no duplicate accepted bid is created
```

This is one of the main reasons idempotency is mandatory.

---

## 18. Pseudocode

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

  validate auction status and open time
  validate lot status
  validate effective close time after lot lock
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

  if accepted bid is inside soft-close trigger window:
    extend effective_close_at where allowed
    audit lot.close_extended

  audit bid.accepted and related state changes
  insert email_outbox rows where configured
  store accepted idempotency response

  return accepted response
```

---

## 19. Suggested PL/pgSQL Skeleton

This is not final migration SQL. It is a shape for implementation.

```sql
create or replace function place_bid(
  p_auction_id uuid,
  p_lot_id uuid,
  p_bidder_user_id uuid,
  p_amount numeric,
  p_idempotency_key text,
  p_request_id text,
  p_request_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
as $$
declare
  v_tenant_id uuid;
  v_user users%rowtype;
  v_auction auctions%rowtype;
  v_lot lots%rowtype;
  v_bidder bidder_profiles%rowtype;
  v_registration auction_registrations%rowtype;
  v_old_registration_id uuid;
  v_new_registration_id uuid;
  v_bid_id uuid;
  v_bid_attempt_id uuid;
  v_next_required numeric(12,2);
  v_would_add_count boolean;
  v_resulting_count integer;
  v_response jsonb;
  v_should_extend boolean := false;
  v_previous_effective_close_at timestamptz;
  v_new_effective_close_at timestamptz;
begin
  v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;

  if v_tenant_id is null then
    raise exception 'missing app.current_tenant_id';
  end if;

  if p_amount is null or p_amount <= 0 then
    return reject_bid('INVALID_AMOUNT', ...);
  end if;

  if p_idempotency_key is null or length(p_idempotency_key) > 128 then
    return reject_bid('INVALID_IDEMPOTENCY_KEY', ...);
  end if;

  select *
  into v_user
  from users
  where id = p_bidder_user_id;

  if not found or v_user.status <> 'active' then
    return reject_bid('BIDDER_ACCOUNT_NOT_ACTIVE', ...);
  end if;

  select *
  into v_bidder
  from bidder_profiles
  where tenant_id = v_tenant_id
    and user_id = p_bidder_user_id;

  if not found then
    return reject_bid('BIDDER_NOT_REGISTERED', ...);
  end if;

  select *
  into v_registration
  from auction_registrations
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and bidder_profile_id = v_bidder.id;

  if not found then
    return reject_bid('BIDDER_NOT_REGISTERED', ...);
  end if;

  v_new_registration_id := v_registration.id;

  -- Claim/read idempotency here using tenant + auction + lot + registration + key.
  -- If an existing completed response is found, return it without mutating state.

  select *
  into v_lot
  from lots
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and id = p_lot_id
  for update;

  if not found then
    return reject_bid('LOT_NOT_FOUND', ...);
  end if;

  select *
  into v_auction
  from auctions
  where tenant_id = v_tenant_id
    and id = p_auction_id;

  if not found or v_auction.status not in ('open', 'closing') then
    return reject_bid('AUCTION_NOT_OPEN', ...);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));

  v_old_registration_id := v_lot.current_leading_registration_id;

  -- Lock affected registration rows in deterministic order.

  if v_lot.status = 'withdrawn' then
    return reject_bid('LOT_WITHDRAWN', ...);
  end if;

  if v_lot.status <> 'open' then
    return reject_bid('LOT_NOT_OPEN', ...);
  end if;

  if now() >= v_lot.effective_close_at then
    return reject_bid('LOT_CLOSED', ...);
  end if;

  -- Validate registration, terms, proof, deposit, manual block.

  v_would_add_count := (
    v_lot.current_leading_registration_id is null
    or v_lot.current_leading_registration_id <> v_new_registration_id
  );

  v_resulting_count :=
    v_registration.total_winning_lot_count
    + case when v_would_add_count then 1 else 0 end;

  -- Validate winning-lot limit.

  if v_lot.current_bid_amount is null then
    v_next_required := v_lot.opening_bid_amount;
  else
    v_next_required := v_lot.current_bid_amount + v_lot.minimum_bid_increment;
  end if;

  if p_amount < v_next_required then
    return reject_bid('BID_TOO_LOW', ...);
  end if;

  -- Insert accepted bid, update lot, update counts, recalculate readiness,
  -- apply soft close, write audit/outbox, store idempotency response.

  return v_response;
end;
$$;
```

---

## 20. Helper Functions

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

### 20.1 `reject_bid(...)`

Should:

```text
build standard rejection JSON
insert bid_attempt when useful
insert audit_event when useful
store idempotency result when registration and valid key are available
return the rejection JSON
```

### 20.2 `recalculate_registration_readiness(...)`

Should:

```text
evaluate all blockers
set readiness_status
set readiness_blockers
write audit event if readiness materially changed
never clear manual block automatically
```

### 20.3 `queue_email_outbox(...)`

Should:

```text
insert email_outbox row
use dedupe_key where possible
never send email directly
```

---

## 21. Database Constraints and Indexes Supporting `place_bid(...)`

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

## 22. Observability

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

### 22.1 Metrics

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

### 22.2 Alarms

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

## 23. Required Test Scenarios

### 23.1 Basic bid tests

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

### 23.2 Eligibility tests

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

### 23.3 Limit tests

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

### 23.4 Race and consistency tests

```text
two bidders bid same amount at same time
only one current leader exists
second bid validates against updated current bid
same bidder bids on two lots simultaneously near limit
duplicate idempotency key under concurrency creates only one accepted bid
partial transaction failure leaves no accepted bid
old and new registration counts remain correct after outbid race
```

### 23.5 Soft-close tests

```text
accepted bid inside trigger window extends close
rejected bid inside trigger window does not extend close
accepted bid outside trigger window does not extend close
max extension cap is respected
new effective close time returned in response
lot.close_extended audit event written
```

### 23.6 Audit and outbox tests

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

### 23.7 RLS tests

```text
bidder cannot bid against another tenant's auction
bidder cannot resolve another tenant's lot through guessed UUIDs
bidder cannot use valid auction_id with wrong tenant context
application role cannot bypass RLS
SET LOCAL tenant context clears after transaction
```

---

## 24. Performance Targets for Pilot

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

## 25. Non-Goals for the product `place_bid(...)`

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

## 26. Definition of Done

`place_bid(...)` is not production-ready until all of the following are true:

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

## 27. Final Recommendation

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
