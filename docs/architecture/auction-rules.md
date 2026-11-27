[Architecture overview](../Architecture.md) | [Active feature](../../specs/001-tenant-free-transition/spec.md)

# AuctionPro Native Auction Engine Rules

**Transition:** References to tenant entities, identifiers, context, authorization and isolation in
this document describe the legacy model, not the approved tenant-free target. Auction rules remain
subject to review without those assumptions; preserve existing controls until verified replacements
are in place. See the [architecture overview](../Architecture.md#proposed-application-boundaries).

### Timed Online Auction Rules for the product

**Product Name:** AuctionPro  
**Document Type:** Product and domain rules  
**Status:** Intended product-rule authority; detailed review and reconciliation remain open.  
**Audience:** Product, engineering, QA, design, support, and operations  
**product Auction Type:** Timed online auctions
**Last Updated:** July 1, 2026

**Navigate:** [feature boundaries](#4-product-feature-boundaries) · [lifecycles](#6-status-lifecycles) ·
[eligibility](#9-bidder-eligibility-rules) · [bidding](#15-bid-placement-rules) ·
[closing](#18-lot-closing-rules) · [tests](#26-required-test-scenarios)

---

### 1. Purpose

This document defines the domain rules for AuctionPro's native timed-auction engine.

The auction engine is the most important correctness boundary in AuctionPro. It decides:

- when an auction can accept bids;
- when a lot can accept bids;
- whether a bidder is eligible to bid;
- whether a bid amount is valid;
- who is currently leading a lot;
- when a bidder is outbid;
- how winning-lot counts are calculated;
- how bidder-specific winning-lot limits are enforced;
- when soft-close extensions apply;
- when lots close;
- when lots are sold, passed, withdrawn, or archived;
- which actions must be audited;
- which failures must be visible to staff;
- and which test scenarios must pass before pilot use.

This section defines the product and domain behavior that the architecture, schema, APIs, database functions, staff dashboard, and bidder UI must support.

The applicable authority boundaries are:

1. The architecture overview for the current client deployment direction.
2. Database Schema and RLS Design for schema and data protection, subject to transition review.
3. `place_bid(...)` Transaction Specification for bid-placement implementation details.
4. Lot Closing Transaction Specification for close-worker and final-outcome details.
5. The native auction engine rules section for product/domain behavior.
6. `docs/AuctionPro_Product_Vision.md` for broader user-facing direction.

These sections should describe one coherent engine.

---

### 2. Canonical product Engine Position

AuctionPro supports native timed online auctions.

A timed online auction is an auction where:

- an auction has configured bidding open and close times;
- lots are published online;
- eligible bidders place bids through AuctionPro;
- each lot has a current bid and current leading bidder when accepted bids exist;
- each lot has a scheduled close time;
- soft-close rules may extend a lot's effective close time;
- the system determines final outcomes;
- staff monitor auction activity from a dashboard;
- and all important engine decisions are auditable.

AuctionPro is not a live webcast auction platform, a floor-bidding clerk system, a public marketplace, a payment processor, or a shipping system. It supports proxy/automatic bidding through bidder-set maximums and automatic counter-raises.

AuctionPro must prove one thing first:

> AuctionPro can safely run a real timed online auction with bidder registration, deposit review, winning-lot limits, clear bid decisions, reliable lot closing, and staff visibility.

---

### 3. Non-Negotiable Engine Principles

#### 3.1 Correctness before convenience

AuctionPro must not knowingly show or persist the wrong:

- current bid;
- current leading bidder;
- bidder eligibility state;
- winning-lot count;
- final winning bidder;
- final sale amount;
- lot outcome;
- or audit history.

When the system cannot safely accept a bid, it must reject the bid clearly rather than guess.

#### 3.2 Deterministic behavior

The same starting state and same attempted command must produce the same result.

Bid acceptance, bid rejection, bidder limit enforcement, lot closing, winner calculation, and final outcomes must be rule-based and testable.

#### 3.3 PostgreSQL is the durable source of truth

PostgreSQL owns durable auction-engine state, including:

- auctions;
- lots;
- accepted bids;
- retained bid attempts;
- current lot state;
- final lot outcomes;
- bidder registrations;
- deposit and proof-review state;
- winning-lot count fields;
- audit events;
- email outbox rows;
- exports and reporting records where applicable.

The target design uses SSE refresh hints and authoritative HTTP snapshots for live updates; this design remains subject to review and verification. Durable auction state must be recoverable from PostgreSQL.

#### 3.4 Client data protection and authorization

Each client has a separate installation and database. Validate trusted hosts without using them to
select a business. Authenticate users and authorize staff actions against active permissions and
bidder actions against ownership and auction-specific eligibility. Protect private documents and
keep installation resources and credentials separated.

The existing implementation also resolves tenant context and enforces tenant-scoped controls.
Keep those controls effective until replacement authorization and database protections have been
examined, implemented and tested.

#### 3.5 Clear rejection reasons

Every rejected bid must have a stable reason code.

The bidder UI may translate the code into friendly wording, but the code itself must be retained for staff visibility, support investigation, analytics, and tests.

#### 3.6 Staff visibility

Staff must be able to understand auction state without database access.

The staff dashboard should show:

- who is approved;
- who is awaiting review;
- who is blocked;
- who has reached their limit;
- who is leading each lot;
- which lots are open, finalizing, sold, passed, withdrawn, or archived;
- which bids were accepted;
- which rejected bid attempts are worth surfacing;
- which lots are stuck or require review;
- and which system jobs or notifications failed.

#### 3.7 Auditability

Important actions must be traceable.

AuctionPro must preserve a durable history of:

- accepted bids;
- retained rejected attempts;
- bidder approval decisions;
- proof/deposit review decisions;
- manual blocks and unblocks;
- limit changes;
- lot withdrawals;
- lot close outcomes;
- soft-close extensions;
- system-worker actions;
- support/operator access;
- and system failures that affect auction operations.

#### 3.8 No silent failure

If bid placement, lot closing, proof upload, email delivery, SSE delivery, or dashboard state fails in a way that affects auction operations, the failure must be visible to staff or operators.

A notification failure must not change auction outcome. A dashboard failure must not change bid acceptance. A close-worker failure must not make late bids valid.

---

### 4. product Feature Boundaries

#### 4.1 In scope for the native engine

AuctionPro engine includes:

- timed online auctions;
- auction statuses;
- lot statuses;
- bidder account status checks;
- auction registration checks;
- terms acceptance checks;
- proof-of-payment review state;
- deposit verification state;
- manual bidder blocking;
- bidder-specific maximum winning-lot limits;
- proxy bidding with bidder-set maximums and automatic counter-raises;
- accepted bid history;
- retained rejected bid attempts where useful;
- idempotent bid submission;
- current leading bidder tracking;
- current bid tracking;
- next required bid calculation;
- soft-close behavior;
- derived `finalizing` display state;
- automatic sold/passed lot outcomes;
- staff lot withdrawal;
- staff limit changes;
- staff manual block/unblock;
- audit events;
- email outbox rows;
- operational failure visibility;
- and required engine tests.

#### 4.2 Out of scope for product

AuctionPro engine does not support:

- live webcast auctions;
- floor bids;
- hybrid floor/online bidding;
- auctioneer clerking console;
- sealed bids;
- buy-now;
- make-offer;
- automatic payment capture;
- automatic deposit verification;
- automatic bidder identity verification;
- advanced reserve-price workflows;
- reserve-price intelligence;
- complex bundled lots;
- multi-ring auctions;
- multi-currency bidding inside one auction;
- advanced increment tables unless separately approved;
- public cross-tenant marketplace discovery;
- live audio/video;
- automatic fraud enforcement;
- customer-facing AI assistance.

These features may be considered after the timed-auction product is proven.

---

### 5. Core Entities

#### 5.1 Tenant (legacy model)

This entity and its tenant-scoped relationships describe the existing implementation, not the
target. Retain the existing controls until their replacements are implemented and tested.

A tenant represents one auctioneer or auction business using AuctionPro.
Each client installation is intended to provision one tenant; the existing tenant-scoped model
and its isolation tests remain in force.

Rules:

- every auction belongs to one tenant;
- every lot belongs to one auction under one tenant;
- every auction registration belongs to one tenant and one auction;
- every proof upload, bid, bid attempt, email outbox row, and audit event must be tenant-scoped where it relates to tenant data;
- staff from one tenant must not access another tenant's tenant-owned data;
- platform support/operator access must be explicit, controlled, and audited.

#### 5.2 User and identity

AuctionPro distinguishes platform identity from auction participation.

A user may authenticate through Cognito, but Cognito does not prove that the user may act inside a tenant or bid in an auction.

The engine must rely on Postgres records for:

- staff membership;
- staff role;
- bidder profile;
- auction registration;
- bidder readiness;
- deposit/proof approval;
- support access authorization;
- and platform-admin permissions.

#### 5.3 Auction

An auction represents one sale event for one tenant.

Core auction concepts:

- tenant;
- title;
- description;
- timezone;
- currency;
- preview start time;
- bidding open time;
- bidding close time;
- status;
- soft-close settings;
- deposit requirement;
- proof-of-payment requirement;
- terms and conditions;
- payment instructions;
- pickup/shipping notes;
- audit history.

Rules:

- an auction must belong to exactly one tenant;
- an auction must have a timezone before publication;
- an auction must have bidding open and close settings before publication;
- an auction must have at least one published lot before it can meaningfully run;
- an auction may accept otherwise eligible bids while its stored status is `open` or `closing`;
- an auction in `closed` or `archived` status cannot accept new bids;
- auction status transitions must be audited.

#### 5.4 Lot

A lot represents one item, group of items, or sale unit in an auction.

Core lot concepts:

- tenant;
- auction;
- lot number;
- title;
- description;
- images;
- category;
- opening bid;
- minimum bid increment;
- current bid amount;
- current leading registration;
- current leading bidder profile/user as needed for reads;
- bid count;
- scheduled close time;
- effective close time;
- soft-close extension count;
- stored status;
- derived display status;
- final winning registration;
- final winning bidder;
- final sale amount;
- audit history.

Rules:

- a lot must belong to exactly one auction under one tenant;
- a lot must have a title;
- a lot must have an opening bid;
- a lot must have a minimum bid increment;
- a lot must have a scheduled close time;
- only `open` lots can accept bids;
- `sold`, `passed`, `withdrawn`, and `archived` lots cannot accept bids;
- a stored `open` lot whose effective close time has passed must be displayed as `finalizing`, not as truly open.

#### 5.5 Bidder account

A bidder account represents a person or organization using AuctionPro to participate in auctions.

A bidder account alone does not grant permission to bid.

Bidder account statuses:

- `active`
- `suspended`
- `closed`

Rules:

- suspended bidders cannot bid;
- closed accounts cannot bid;
- bidders must register for each auction before bidding;
- bidder identity and contact information must be retained according to the platform's data-retention policy.

#### 5.6 Auction registration

An auction registration represents one bidder's permission state for one auction.

This is the primary participation boundary for bidding.

Core registration concepts:

- tenant;
- auction;
- bidder profile;
- user;
- registration status;
- accepted terms timestamp;
- proof status;
- deposit status;
- verified deposit amount;
- verified deposit currency;
- maximum winning-lot limit;
- current-leading lot count;
- sold-lot count;
- total winning-lot count;
- readiness status;
- blockers;
- manual block state;
- staff notes;
- reviewed by;
- reviewed at;
- audit history.

Rules:

- a bidder must have an eligible registration for the auction before placing bids;
- winning-lot count fields are stored on `auction_registrations` for the product;
- there is no separate product `winning_lot_counts` table;
- readiness is recalculated when registration, deposit, proof, manual block, limit, bid, lot close, pass, or withdrawal state changes.

#### 5.7 Accepted bid

An accepted bid is a durable record of a bid that changed or confirmed lot bidding history.

In the product, the `bids` table stores accepted bids only.

Rules:

- an accepted bid belongs to one tenant, one auction, one lot, and one auction registration;
- accepted bids are immutable for normal operations;
- accepted bids are never deleted as part of idempotency cleanup;
- accepted bids are the bid history for reports, staff review, and winner reconstruction;
- retained business rejections and duplicate attempts belong in `bid_attempts`; separate persistence
  of unexpected errors remains under review.

#### 5.8 Bid attempt

A bid attempt represents a bidder's attempt to place a bid, including attempts that are rejected, duplicate, malformed after authentication, or failed because of a system error.

Rules:

- not every unauthenticated or malformed HTTP request must become a bid attempt;
- rejected attempts should be retained when useful for support, audit, abuse detection, or auction-day debugging;
- retained attempts must include the reason code;
- retained attempts must be tenant-scoped when a tenant is known;
- retained attempts must not be confused with accepted bid history.

#### 5.9 Bid idempotency record

A bid idempotency record supports deduplication and result replay. The product owner decided on 2026-11-26 to retain committed request identifiers, request comparison data and original results permanently, without expiry or routine cleanup.

Canonical bid idempotency boundary:

```text
auction_id + lot_id + auction_registration_id + idempotency_key
```

The legacy implementation also includes `tenant_id` until the transition is complete.

Rules:

- every bid request must include an idempotency key;
- the same idempotency key for the same boundary must not create more than one accepted bid;
- the same key reused with a materially different request must be rejected;
- idempotency records are not the audit trail;
- permanently retained results remain subject to current authorization and [late-retry verification](bid-transaction.md#idempotency-retention-and-late-retries);
- exceptional deletion or retention obligations require explicit resolution, not routine expiry.

---

### 6. Status Lifecycles

#### 6.1 Stored auction statuses

Stored auction statuses are:

```text
draft
published
open
closing
closed
archived
```

##### Draft

Rules:

- internal to staff;
- not visible publicly;
- cannot accept bids;
- staff may edit auction settings and lots.

##### Published

Rules:

- public catalogue may be visible;
- bidder registration may be allowed;
- lots may be visible if published;
- bidding is not active until the auction status becomes `open`.

##### Open

Rules:

- auction can accept bids on open lots;
- bidder registration may continue if the auctioneer allows it;
- staff can monitor activity;
- lot close times and soft-close rules are active.

##### Closing

Rules:

- transition to `closing` when the first lot closes, if other lots remain unfinished;
- no new lots should open;
- some lots may still be open because of staggered close times or soft-close extensions;
- open lots can still accept bids until their own effective close times;
- closed/final lots cannot accept bids;
- auction remains `closing` until all active lots have final outcomes or are withdrawn.

##### Closed

Rules:

- auction cannot accept bids;
- all active lots must have final outcomes or be withdrawn; a lot awaiting staff review is not final;
- bidders may view results where allowed;
- staff may export reports;
- post-auction workflows may begin.

##### Archived

Rules:

- historical/read-only for normal staff;
- no bids accepted;
- no normal lot edits;
- audit history and reports remain available.

#### 6.2 Stored lot statuses

Stored lot statuses are:

```text
draft
published
open
sold
passed
withdrawn
archived
```

`finalizing` is not a stored lot status.

##### Draft lot

Rules:

- internal to staff;
- not visible publicly;
- cannot accept bids;
- staff may edit freely.

##### Published lot

Rules:

- visible in the catalogue where the auction is visible;
- cannot accept bids until the lot is opened and the auction is in a bid-accepting state;
- edits after publication should be audited.

##### Open lot

Rules:

- can accept bids only while the auction status allows bidding and server time is before the lot's effective close time;
- soft-close rules may extend its effective close time;
- bid placement must lock and validate current lot state before accepting a bid.

##### Sold lot

Rules:

- closed with a winning bidder;
- cannot accept new bids;
- final winner is recorded;
- final sale amount is recorded;
- sold lot remains counted toward the winner's winning-lot count;
- outcome is audited.

##### Passed lot

Rules:

- closed without a sale;
- cannot accept new bids;
- no final winner is recorded;
- no final sale amount is recorded;
- does not count toward any bidder's winning-lot count;
- outcome is audited.

product default:

- lot with at least one accepted bid sells;
- lot with no accepted bids passes;
- hidden reserve enforcement is not part of product.

##### Withdrawn lot

Rules:

- removed from bidding by staff;
- cannot accept bids;
- does not count toward bidder limits;
- staff reason is required;
- affected winning-lot counts must be recalculated;
- withdrawal is audited.

##### Archived lot

Rules:

- historical/read-only for normal staff;
- no bidding;
- no normal edits;
- available for reports and audit history.

#### 6.3 Derived lot display statuses

The read API may derive display-only statuses from stored state and time:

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

`finalizing` is derived when:

```text
lots.status = 'open'
and server_now >= lots.effective_close_at
```

During `finalizing`:

- bid button is disabled;
- read API returns `canAcceptBids = false`;
- countdown shows closed/finalizing;
- staff dashboard shows finalizing/closing;
- SSE updates and snapshot recovery continue until the lot becomes `sold`, `passed`, or `withdrawn`; show stale state if recovery fails;
- bid API rejects new bids as `LOT_CLOSED`.

The stored lot remains `open` only until the close worker persists the final outcome. The UI must not present that state as bid-accepting.

---

### 7. Auction Open Rules

The tenant checks in this section and section 8 describe the existing implementation. The target
retains auction and lot relationship, status, deadline and eligibility checks without tenant selection.

An auction can accept bids only when:

- tenant is active;
- auction belongs to the resolved tenant;
- auction status is `open` or `closing`;
- server time is at or after the auction's bidding open time;
- server time is before the relevant lot's effective close time;
- the lot is open;
- and the bidder/registration/bid amount validations pass.

If the auction status is neither `open` nor `closing`, the bid must be rejected as:

```text
AUCTION_NOT_OPEN
```

For the product, the stored auction status is authoritative. Time alone should not silently cause an auction to accept bids if staff has not opened it or the system has not transitioned it as expected.

---

### 8. Lot Open Rules

A lot can accept bids only when:

- tenant is active;
- auction status is `open` or `closing`;
- lot belongs to the auction and tenant;
- stored lot status is `open`;
- server time is before `effective_close_at`;
- lot is not sold, passed, withdrawn, or archived;
- and bid validation passes.

If the stored lot status is not `open`, the bid must be rejected using the most specific applicable reason:

- `LOT_NOT_OPEN`
- `LOT_CLOSED`
- `LOT_WITHDRAWN`

If server time is at or after `effective_close_at`, the bid must be rejected as:

```text
LOT_CLOSED
```

Server time is authoritative.

---

### 9. Bidder Eligibility Rules

Before accepting a bid, the engine must verify bidder eligibility.

A bidder is eligible to bid only if all required conditions are true:

- user is authenticated;
- bidder account exists;
- bidder account status is `active`;
- bidder has a bidder profile where required;
- bidder has an auction registration for the auction;
- bidder accepted auction terms;
- registration status is `approved`;
- required proof of payment is verified, if proof is required;
- required deposit is verified, if deposit is required;
- bidder is not manually blocked;
- bidder has a valid maximum winning-lot limit or explicitly unlimited limit;
- resulting winning-lot count does not exceed the approved limit;
- auction status is `open` or `closing`;
- lot is open;
- bid amount is valid;
- and the bid decision time is before the applicable deadline under the [reviewed protocol](bid-transaction.md#10-canonical-transaction-flow).

Readiness is a product-facing summary of these underlying checks. The engine must validate the underlying fields, not merely trust a stale readiness label.

---

### 10. Standard Bid Rejection Reasons

The engine must use stable reason codes.

| Condition | Code | Bidder-facing meaning |
|---|---|---|
| User is not authenticated | `BIDDER_NOT_LOGGED_IN` | Please log in before bidding. |
| Account suspended or closed | `BIDDER_ACCOUNT_NOT_ACTIVE` | Your account is not currently eligible to bid. |
| No auction registration | `BIDDER_NOT_REGISTERED` | You must register for this auction before bidding. |
| Terms not accepted | `TERMS_NOT_ACCEPTED` | Please accept the auction terms before bidding. |
| Registration pending/review | `REGISTRATION_PENDING` | Your registration is still awaiting approval. |
| Registration rejected | `REGISTRATION_REJECTED` | Your registration was not approved for this auction. |
| Manual block | `BIDDER_BLOCKED` | Your bidding access is currently blocked. Please contact the auction team. |
| Deposit required | `DEPOSIT_REQUIRED` | A deposit is required before you can bid. |
| Deposit not verified | `DEPOSIT_NOT_VERIFIED` | Your deposit has not been verified yet. |
| Proof pending review | `PROOF_PENDING_REVIEW` | Your proof of payment is still under review. |
| Proof rejected | `PROOF_REJECTED` | Your proof of payment was not approved. |
| Limit is zero or missing | `LIMIT_ZERO` | Your bidding limit has not been approved yet. |
| Resulting count exceeds limit | `LIMIT_REACHED` | You have reached your approved winning-lot limit for this auction. |
| Auction is not open | `AUCTION_NOT_OPEN` | This auction is not open for bidding. |
| Lot is not open | `LOT_NOT_OPEN` | This lot is not open for bidding. |
| Lot effective close time has passed | `LOT_CLOSED` | This lot has closed. |
| Lot withdrawn | `LOT_WITHDRAWN` | This lot has been withdrawn. |
| Amount below next required bid | `BID_TOO_LOW` | Your bid must be at least the next required bid. |
| Duplicate request | `DUPLICATE_BID_REQUEST` | This bid request was already processed. |
| Idempotency key reused differently | `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` | This bid request key was already used for a different bid. Please refresh and try again. |
| Unexpected failure | `SYSTEM_ERROR` | We could not safely place your bid. Please refresh and try again. |

The UI may improve the wording, but it must preserve the reason code for staff/support visibility.

---

### 11. Bid Amount Rules

A bid amount is valid only when:

- amount is present;
- amount is numeric;
- amount is positive;
- amount uses the auction currency;
- amount has valid currency precision;
- amount is not below the opening bid when no accepted bid exists;
- amount is not below the next required bid when a current bid exists;
- and no newer accepted bid has made the attempted amount too low by the time the transaction locks and validates current lot state.

For the product, AuctionPro uses a fixed minimum increment per lot.

If no accepted bid exists:

```text
next_required_bid = opening_bid
```

If an accepted bid exists:

```text
next_required_bid = current_bid_amount + minimum_bid_increment
```

Example:

```text
opening bid: $100
minimum increment: $10
no accepted bid exists
next required bid: $100
```

After a $100 bid is accepted:

```text
current bid: $100
minimum increment: $10
next required bid: $110
```

A bid below the next required bid must be rejected as:

```text
BID_TOO_LOW
```

---

### 12. Current Leading Bidder Rules

#### 12.1 First accepted bid

When the first valid bid is accepted on a lot:

- the bid is inserted into accepted bid history;
- lot current bid becomes the bid amount;
- bidder's auction registration becomes the current leading registration;
- bid count increases;
- bidder gains one current-leading counted lot;
- winning-lot counts are recalculated;
- readiness is recalculated;
- audit events are written;
- applicable email outbox rows may be inserted.

#### 12.2 Higher accepted bid from another bidder

When another bidder places a valid higher bid:

- the new bid is inserted into accepted bid history;
- lot current bid becomes the new amount;
- current leading registration changes to the new bidder's registration;
- previous leading registration loses that current-leading lot;
- new leading registration gains that current-leading lot;
- affected winning-lot counts are recalculated;
- affected readiness values are recalculated;
- previous leader may receive an outbid notification through the outbox;
- audit events are written.

#### 12.3 Same-bidder self-raise

When the current leading bidder places a valid higher bid on the same lot:

- the new bid is inserted into accepted bid history;
- lot current bid increases;
- current leading registration remains the same;
- bid count increases;
- the bidder's winning-lot count does not increase;
- readiness is recalculated if needed;
- audit events are written.

Important rule:

> A bidder must never gain duplicate winning-lot count for the same lot.

#### 12.4 Bid history visibility

Accepted bid history must be preserved.

Bidder-facing history may hide sensitive bidder identity details.

Staff-facing history may show fuller bidder identity details according to tenant role permissions.

---

### 13. Winning-Lot Count Rules

Winning-lot count is central to AuctionPro's deposit-backed bidding control.

#### 13.1 Count storage

For the product, winning-lot count fields are stored on `auction_registrations`:

- `current_leading_lot_count`
- `sold_lot_count`
- `total_winning_lot_count`

There is no separate `winning_lot_counts` table in the product.

#### 13.2 Counted winning lot

A counted winning lot is either:

1. an open lot where the bidder's auction registration is currently leading; or
2. a closed lot that was sold to that bidder's auction registration.

#### 13.3 Current-leading lots

Current-leading open lots count toward the bidder's winning-lot limit.

Example:

```text
Bidder leads Lot 3 and Lot 8.
Neither lot has closed.
current_leading_lot_count = 2
sold_lot_count = 0
total_winning_lot_count = 2
```

#### 13.4 Sold lots

Sold lots remain counted toward the winning bidder's limit for the rest of the auction.

Example:

```text
Bidder wins Lot 3.
Lot 3 closes as sold.
Bidder later leads Lot 8.
current_leading_lot_count = 1
sold_lot_count = 1
total_winning_lot_count = 2
```

#### 13.5 Passed lots

Passed lots do not count.

If a bidder was leading a lot and the lot is passed through a staff action or future approved rule, that bidder's count must be recalculated.

For automatic product close behavior, a lot with an accepted bid should sell rather than pass.

#### 13.6 Withdrawn lots

Withdrawn lots do not count.

If staff withdraws a lot after accepted bids exist:

- the lot stops accepting bids;
- any current-leading count for that lot is removed;
- affected readiness is recalculated;
- the withdrawal reason is audited.

#### 13.7 Outbid bidder

When a bidder is outbid on an open lot:

- they lose that current-leading counted lot;
- their `current_leading_lot_count` decreases;
- their `total_winning_lot_count` decreases unless offset by other counted lots;
- their readiness is recalculated.

#### 13.8 New leading bidder

When a bidder becomes the new leading bidder on an open lot:

- they gain that current-leading counted lot;
- their `current_leading_lot_count` increases unless they were already leading that same lot;
- their `total_winning_lot_count` is recalculated;
- their readiness is recalculated.

#### 13.9 Count correctness requirement

Winning-lot counts must remain correct under concurrent bidding.

Bid placement must serialize relevant registration-level limit checks so that a bidder cannot place simultaneous bids on different lots and exceed their approved maximum winning-lot limit.
Use current relevant registration counts, limit and eligibility state under the reviewed shared
locking protocol; values read before those locks cannot establish the limit decision. Coordinate
count and limit changes with closing, withdrawal and staff actions as well as other bids. See the
[registration locking review](bid-transaction.md#registration-state-and-locking-review).

---

### 14. Maximum Winning-Lot Limit Rules

Each auction registration may have a maximum winning-lot limit.

This limit means the number of counted lots the bidder may lead or win in that auction.

#### 14.1 Limit values

Supported product values:

1. `0` or effectively unset: bidder cannot bid.
2. Positive integer: bidder may lead/win up to that number of counted lots.
3. Explicit unlimited flag/value: count is tracked, but count-based blocking is disabled.

Unlimited must be a deliberate staff decision, not an accidental null.

#### 14.2 Zero limit

If the bidder's maximum winning-lot limit is zero or no approved limit exists:

- bidder is not eligible to bid;
- readiness should show a blocker;
- staff should see that the bidder needs a limit set.

Rejection reason:

```text
LIMIT_ZERO
```

#### 14.3 Positive limit

If the bidder has a positive limit:

- they may place a bid only if the resulting count after acceptance would not exceed the limit;
- they may become ineligible when their count reaches the limit;
- they may become eligible again if they fall below the limit and no other blocker exists.

The engine must validate the resulting count, not just the pre-bid count.

Example:

```text
Bidder limit: 2
Bidder already leads Lot 1 and Lot 7
Total winning-lot count: 2
Bidder attempts to bid on Lot 9
Result: reject LIMIT_REACHED
```

#### 14.4 Unlimited limit

If staff explicitly grants unlimited bidding:

- winning-lot counts are still tracked;
- the count does not block the bidder;
- manual block still blocks the bidder;
- the staff dashboard must make unlimited status visible.

#### 14.5 Limit reached

A bidder reaches the limit when:

```text
total_winning_lot_count >= max_winning_lot_limit
```

This applies only when the limit is a positive integer.

When a bidder reaches their limit:

- readiness becomes or includes `limit_reached`;
- bidder cannot place additional bids that would gain another counted lot;
- bidder-facing UI should explain the reason;
- staff dashboard should show the bidder at limit;
- staff may raise the limit after review.

Rejection reason:

```text
LIMIT_REACHED
```

#### 14.6 Falling below limit

A bidder may fall below their limit when:

- they are outbid on an open lot;
- a lot they led is withdrawn;
- a staff action reduces their counted lots;
- staff raises their approved limit.

If they fall below limit:

- readiness recalculates;
- bidder may become eligible if no other blocker exists;
- manual blocks must not be automatically reversed.

#### 14.7 Staff limit changes

Staff may change a bidder's limit if their role permits it.

Rules:

- limit change is audited;
- reason should be captured where appropriate;
- readiness recalculates immediately;
- lowering a limit may immediately restrict bidding;
- raising a limit may restore eligibility if no other blockers exist.

---

### 15. Bid Placement Rules

The tenant resolution and context steps below describe the existing implementation. The target
authenticates and authorizes the bidder and preserves the transaction and engine checks without
tenant selection; any remaining database context requires separate review.

Bid placement is exposed through the API as:

```text
POST /auctions/{auctionId}/lots/{lotId}/bids
```

The API handler performs outer application concerns:

- authenticate user;
- resolve tenant from host/subdomain;
- authorize tenant context;
- validate basic request shape;
- open database transaction;
- set RLS context with `SET LOCAL`;
- call `place_bid(...)`;
- commit or rollback;
- return the result.

The database transaction performs the core engine decision.

#### 15.1 Transaction requirements

For an accepted bid, the engine must perform the core work inside one safe transaction:

1. Validate raw input.
2. Resolve tenant context.
3. Resolve bidder profile and auction registration.
4. Claim/read idempotency record.
5. Lock the lot row.
6. Lock affected registration rows.
7. Acquire required registration-level advisory lock for limit safety.
8. Load auction state.
9. Validate auction status.
10. Validate lot status and effective close time.
11. Validate bidder account status.
12. Validate registration/terms/proof/deposit/manual block state.
13. Validate resulting winning-lot count.
14. Validate bid amount against current state.
15. Insert accepted bid.
16. Update lot current bid/current leader/bid count.
17. Update affected winning-lot count fields.
18. Recalculate affected readiness.
19. Apply soft-close extension where required.
20. Insert audit events.
21. Insert email outbox rows where required.
22. Store idempotency result.
23. Return response JSON.

If any required step fails, no partial accepted bid state may remain.

#### 15.2 Race conditions

If two bidders submit bids close together:

- one transaction obtains the lot lock first;
- the first transaction validates against current state;
- the second transaction validates against the updated state after the first commits;
- the second bid may be rejected as `BID_TOO_LOW` or accepted if it still meets the new required bid;
- the system must never allow two current leading bidders for the same lot.

#### 15.3 Concurrent multi-lot bidding by the same bidder

The lot lock protects one lot. It does not by itself protect a bidder from winning too many lots through concurrent bids on different lots.

Therefore, bid placement must serialize limit checks for the same auction registration across different lots.

The transaction specification requires a transaction-scoped advisory lock or equivalent registration-level serialization for the bidding registration.

#### 15.4 Partial failure

If bid placement fails unexpectedly:

- accepted bid must not be partially inserted;
- lot current state must not be partially updated;
- count updates must not be partial;
- the transaction rolls back;
- the bidder receives a safe failure message;
- system error is logged;
- staff/operator visibility is provided when relevant.

---

### 16. Bid Idempotency Rules

Bid idempotency is mandatory.

#### 16.1 Request requirement

Each bid request must include an idempotency key.

The key may be generated by the client or issued by the server, but it must be unique for the bidder's intended bid submission.

Missing or invalid keys must be rejected before accepted bid state is created.

#### 16.2 Canonical boundary

The canonical idempotency boundary is:

```text
auction_id + lot_id + auction_registration_id + idempotency_key
```

The legacy implementation also includes `tenant_id` until the transition is complete.

Do not implement idempotency only by `user_id`, `bidder_profile_id`, or raw `idempotency_key`.

#### 16.3 Duplicate request behavior

If the same request is submitted again:

- do not create another accepted bid;
- replay the original decision without making a new timing decision or extension;
- do not use that decision as a current lot snapshot.

Reason/code:

```text
DUPLICATE_BID_REQUEST
```

#### 16.4 Key reused with different request

If the same idempotency key is reused within the same boundary for a materially different bid request, such as a different amount:

- reject the request;
- do not create a new accepted bid;
- preserve the conflict for support/debugging where useful.

Reason/code:

```text
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

---

### 17. Soft-Close Rules

Soft close prevents last-second bidding from unfairly ending a lot before other bidders can respond.

#### 17.1 Definition

**Agreed product rule:** Calculate the new deadline from the accepted bid decision time, not
from the existing deadline. Use the same reviewed database decision time as the deadline check.
The deadline must never move earlier; review configuration and behavior when decision time plus
the configured extension does not exceed the existing deadline before implementation.

If a valid accepted bid is placed within a configured window before the lot's effective close time, the lot's effective close time may be extended by a configured duration.

Example:

```text
lot effective close time: 2:00 PM
trigger window: 2 minutes
extension duration: 2 minutes
valid bid accepted at: 1:59 PM
new effective close time: 2:01 PM
```

#### 17.2 product configuration

For the product, soft-close settings are configured at auction level and apply to all lots in the auction.
The first release must offer the auctioneer a choice of both closing modes before bidding opens:

- **Close together:** a qualifying bid extends the shared deadline for all open lots governed by it.
- **Close separately:** a qualifying bid extends only the deadline of the lot receiving the bid;
  other lots retain their own deadlines.

This product direction was decided on 2026-11-25. Both modes are first-release requirements,
not claims of implementation or acceptance. The detailed interaction of auction and lot deadlines,
configuration changes, extension limits and exceptional intervention remains subject to domain and
database review. The auctioneer and bidders must be able to see the selected rule and applicable
current deadlines; the detailed presentation and change restrictions require review.

The first release also requires staggered scheduling of lot closing, as decided on 2026-11-26.
Its schedule, interaction with both soft-close modes, visibility, changes and operational limits
remain to be specified and reviewed; this decision does not establish implementation or acceptance.

Settings:

- enabled/disabled;
- trigger window seconds;
- extension seconds;
- optional maximum extension count.

#### 17.3 Soft-close application rules

- only accepted bids can trigger soft close;
- rejected bids do not extend close time;
- duplicate bid replays do not extend close time again;
- soft close applies only while the lot is still open;
- new effective close time must be persisted in PostgreSQL;
- new close time must be visible to bidders and staff;
- extension count must be updated;
- extension must be audited or recorded in lot activity.

#### 17.4 Maximum extensions

If a maximum extension count is configured:

- the applicable shared or individual deadline must not extend beyond its configured count;
- staff and bidder UI should show closing behavior clearly;
- bids may still be accepted before close if they otherwise meet the rules, but no further extension occurs once the cap is reached.

If no maximum is configured, the lot may keep extending as valid bids arrive inside the trigger window.

---

### 18. Lot Closing Rules

Lots close based on their effective close time.

```text
effective_close_at = the current deadline, initially scheduled_close_at and updated by qualifying accepted bids
```

Server time is authoritative.

#### 18.1 Bid-time close rule

If the [bid decision time](bid-transaction.md#10-canonical-transaction-flow) is at or after the applicable deadline, the bid must be rejected as:

```text
LOT_CLOSED
```

The close worker does not decide whether late bids are valid. Bid-time correctness is enforced by `place_bid(...)`.

#### 18.2 Scheduled close worker

AuctionPro uses a scheduled server-side close worker running once per minute. This is not client polling.

The close worker is responsible for persisting final outcomes, not for permitting or rejecting late bids.

On each run, it should:

- find due open lots;
- discover candidates through a narrow reviewed interface;
- attempt each candidate at most once per run and close each lot in its own transaction;
- mark sold or passed;
- write final winner and final amount if sold;
- recalculate affected winning-lot counts and readiness;
- write audit events;
- insert email outbox rows;
- update auction status where applicable;
- log results;
- expose failures to staff/operators where relevant.

#### 18.3 Derived finalizing gap

Because the close worker runs on a schedule, a lot may temporarily be stored as:

```text
status = open
server_now >= effective_close_at
```

During this gap, read APIs must return:

```json
{
  "storedStatus": "open",
  "displayStatus": "finalizing",
  "canAcceptBids": false
}
```

This prevents the UI from showing a bid-accepting state after the close time has passed.

#### 18.4 Sold outcome

A lot is sold when:

- effective close time has passed;
- stored lot status is `open`;
- at least one accepted bid exists;
- and no explicitly specified product rule prevents sale.

For the product, hidden reserve enforcement is not implemented. Therefore, the highest accepted bid wins.

When sold:

- lot status becomes `sold`;
- final winning registration is recorded;
- final winning bidder is recorded for reads/reporting as needed;
- final sale amount is recorded;
- current-leading count is converted into sold count for the winner;
- total winning-lot count remains correct;
- readiness recalculates;
- email outbox rows may be inserted;
- audit events are written.

#### 18.5 Passed outcome

A lot is passed when:

- effective close time has passed;
- stored lot status is `open`;
- no accepted bids exist.

When passed:

- lot status becomes `passed`;
- no final winner is recorded;
- no final sale amount is recorded;
- lot does not count toward any bidder's limit;
- email outbox rows may be inserted;
- audit events are written.

For automatic product close behavior, a lot with at least one accepted bid should not pass.

#### 18.6 Withdrawn outcome

Staff may withdraw a lot when allowed by role permissions.

When withdrawn:

- lot immediately stops accepting bids;
- bidder-facing page shows withdrawn status;
- withdrawn lot does not count toward bidder limits;
- affected winning-lot counts are recalculated;
- staff reason is required;
- action is audited;
- email outbox rows may be inserted where appropriate.

#### 18.7 Idempotent close behavior

Lot closing must be idempotent.

If the close worker tries to close an already final lot, it should return a skipped result rather than mutate state again.

Final statuses:

```text
sold
passed
withdrawn
archived
```

---

### 19. Reserve-Price Rules

Advanced reserve-price behavior is not part of the product.

#### 19.1 product default

AuctionPro rule is:

- no hidden reserve enforcement;
- lot sells if it closes with at least one accepted bid;
- lot passes if it closes with no accepted bids.

Do not implement hidden reserve behavior unless the product scope is formally changed.

#### 19.2 Future reserve support

If reserve support is added later, it must be specified separately.

Future reserve rules must define:

- whether reserve is visible or hidden;
- whether bidders see reserve status;
- whether staff can edit reserve after publication;
- whether staff can lower reserve during the auction;
- whether below-reserve lots pass automatically;
- how reserve decisions are audited;
- how reserve behavior appears in exports;
- and how it affects bidder expectations.

Reserve support should not be added casually because it affects trust, bidder behavior, staff workflow, and closing logic.

---

### 20. Staff Actions and Corrections

Staff actions must be controlled by role permissions, audited, and reflected in readiness/count recalculations where appropriate.

#### 20.1 Manual block

Staff may manually block a bidder registration.

Rules:

- blocked bidder cannot bid;
- reason is required or strongly recommended;
- action is audited;
- manual block is not automatically reversed by count or deposit changes.

#### 20.2 Manual unblock

Staff may manually unblock a bidder registration.

Rules:

- action is audited;
- bidder still must satisfy all other eligibility requirements;
- unblocking does not automatically approve deposit, proof, terms, or limit.

#### 20.3 Limit change

Staff may change a bidder's maximum winning-lot limit.

Rules:

- action is audited;
- reason should be captured where appropriate;
- readiness recalculates immediately;
- lowering a limit may immediately restrict bidding;
- raising a limit may restore eligibility if no other blockers exist.

#### 20.4 Withdraw lot

Staff may withdraw a lot.

Rules:

- reason is required;
- lot stops accepting bids;
- affected winning-lot counts are recalculated;
- bidder-facing status changes to withdrawn;
- action is audited.

#### 20.5 Cancel accepted bid

Accepted bid cancellation is complex and is not part of the normal product engine.

product default:

- ordinary staff cannot cancel accepted bids;
- accepted bids are immutable for normal operations;
- support for cancellation requires a separate, explicit correction workflow.

If cancellation is added for pilot operations, it must require:

- elevated permission;
- reason;
- audit event;
- recalculation of current leading bidder;
- recalculation of winning-lot counts;
- readiness recalculation;
- careful handling of soft-close and close outcomes;
- regression tests.

#### 20.6 Reopen lot

Reopening a closed lot is deferred.

If later supported, it must require:

- elevated permission;
- reason;
- preserved prior close history;
- clear bidder-facing status;
- notification strategy;
- audit events;
- count and readiness recalculation;
- tests.

---

### 21. Audit and Activity Rules

#### 21.1 Accepted bid history

Accepted bid history must include enough information to reconstruct the bidding sequence.

At minimum, accepted bid history should include:

- tenant;
- auction;
- lot;
- bidder profile or user reference;
- auction registration;
- bid amount;
- submitted/accepted timestamp;
- previous current bid;
- resulting current bid;
- previous leading registration;
- resulting leading registration;
- idempotency key reference or hash where appropriate;
- request id;
- metadata where appropriate.

#### 21.2 Rejected bid attempts

Rejected attempts should be retained when useful for:

- support investigation;
- bidder confusion;
- auction-day debugging;
- suspicious activity review;
- limit enforcement verification;
- system error diagnosis.

Retained attempts may include:

- tenant;
- auction;
- lot;
- bidder profile/user if known;
- auction registration if known;
- attempted amount;
- reason code;
- request id;
- idempotency key hash/reference;
- timestamp;
- selected request metadata.

Avoid storing unnecessary sensitive raw request data.

#### 21.3 Audit events

The engine should audit:

- bid accepted;
- retained bid rejected;
- bidder became leading bidder;
- bidder was outbid;
- winning-lot count changed;
- bidder reached limit;
- bidder fell below limit;
- lot close extended;
- lot sold;
- lot passed;
- lot withdrawn;
- manual block;
- manual unblock;
- limit changed;
- proof uploaded;
- proof rejected;
- proof resubmission requested;
- deposit verified;
- bidder approved;
- bidder rejected;
- close-worker failure;
- email outbox failure;
- support/operator access.

Audit events should include:

- tenant;
- actor type;
- actor user where applicable;
- auction where applicable;
- lot where applicable;
- bidder/registration where applicable;
- action;
- before state;
- after state;
- reason;
- request id;
- metadata;
- timestamp.

Actor types:

- `bidder`
- `staff_user`
- `system`
- `support_operator`

Support access is captured through `audit_events`; there is no separate product `support_access_logs` table unless explicitly added later.

---

### 22. Update Freshness and SSE Expectations

The selected target design uses SSE refresh hints and authoritative HTTP snapshots, without periodic
client polling or WebSockets. Implementation, review and verification remain open. PostgreSQL remains the source of truth. Reconnect and explicit recovery obtain fresh
snapshots; stale or disconnected state must be visible.

#### 22.1 Bidder-facing freshness

Bidder views should update promptly enough for timed bidding through SSE-triggered snapshots.

The UI should refresh:

- current bid;
- next required bid;
- whether the bidder is currently leading;
- bid count;
- effective close time;
- display status;
- bidder readiness/limit state;
- rejected bid messages.

#### 22.2 Staff-facing freshness

Staff views should update:

- lot state;
- bidder readiness;
- bidder counts;
- deposit/proof state;
- recent bid activity;
- finalizing lots;
- close-worker failures;
- email outbox failures;
- unusual bid rejection spikes.

#### 22.3 Stale state

If the UI cannot confirm fresh state, it must not pretend the state is current.

The UI should show stale, reconnecting, or refresh-needed states where relevant. The proposed
live-update contract above requires bidding to remain disabled while freshness is uncertain,
pending review and verification.

Server validation always wins over stale client state.

---

### 23. Bidder-Facing Message Rules

Bidder-facing messages should be clear, specific, and calm.

#### 23.1 Accepted bid examples

```text
Your bid was accepted.
```

```text
You are currently winning this lot.
```

```text
Your bid was accepted. The lot closing time has been extended.
```

#### 23.2 Outbid examples

```text
You have been outbid on this lot.
```

```text
You are no longer the leading bidder.
```

#### 23.3 Rejected bid examples

```text
Your bid must be at least $110.
```

```text
This lot has closed.
```

```text
You must register for this auction before bidding.
```

```text
Your deposit has not been verified yet.
```

```text
You have reached your approved winning-lot limit.
```

```text
Your account is not currently eligible to bid.
```

#### 23.4 Limit message examples

When a bidder reaches their limit:

```text
You have reached your approved winning-lot limit for this auction. Please contact the auction team if you need your limit reviewed.
```

When staff raises the limit and the bidder becomes eligible:

```text
Your bidding limit has been updated. You may now continue bidding if no other restrictions apply.
```

---

### 24. Staff-Facing Engine State

Staff should have clear operational visibility.

#### 24.1 Lot-level state

For each lot, staff should see:

- lot number;
- title;
- stored status;
- derived display status;
- current bid;
- next required bid;
- current leading bidder/registration;
- bid count;
- scheduled close time;
- effective close time;
- soft-close extension count;
- final winner;
- final sale amount;
- outcome;
- warnings;
- recent activity.

#### 24.2 Bidder-registration state

For each bidder registration, staff should see:

- bidder name;
- email;
- registration status;
- proof status;
- deposit status;
- verified deposit amount;
- verified deposit currency;
- maximum winning-lot limit;
- current-leading lot count;
- sold-lot count;
- total winning-lot count;
- readiness status;
- blockers;
- manual block state;
- recent bid activity;
- staff notes where permitted.

#### 24.3 Auction-level state

For each auction, staff should see:

- auction status;
- total lots;
- published lots;
- open lots;
- finalizing lots;
- sold lots;
- passed lots;
- withdrawn lots;
- registered bidders;
- approved bidders;
- bidders awaiting review;
- bidders at limit;
- recent bid activity;
- close-worker warnings;
- notification warnings;
- other operational warnings.

---

### 25. Error and Failure Rules

#### 25.1 Bid transaction failure

If bid placement fails unexpectedly:

- no partial accepted state remains;
- transaction rolls back;
- bidder receives a safe message;
- system logs the error;
- retained bid attempt may be written where safe and useful;
- staff/operator visibility is provided when the issue affects operations.

Bidder-facing message:

```text
We could not safely place your bid. Please refresh the lot and try again.
```

#### 25.2 Close-worker failure

If a lot close operation fails:

- bid-time close enforcement still remains valid;
- read API should display `finalizing` if effective close time has passed;
- system retries where safe;
- stuck finalizing lots are visible to staff/operators;
- failure is logged;
- failure is audited where relevant.

#### 25.3 Notification failure

If an email or notification fails:

- auction-engine state remains valid;
- outcome does not change;
- notification failure is recorded separately;
- staff/operators may retry or investigate.

#### 25.4 Duplicate requests

Duplicate bid requests must not create duplicate accepted bids.

#### 25.5 Stale client state

If a bidder submits a bid from stale lot state:

- server validates against current state;
- bid may be rejected as `BID_TOO_LOW`, `LOT_CLOSED`, or another accurate reason;
- bidder should be shown updated state.

#### 25.6 Lot closes during bid submission

Use the [post-lock bid decision time](bid-transaction.md#10-canonical-transaction-flow), not submission or transaction start. Reject at or after the applicable deadline even if the worker has not finalized the lot. A decision before the deadline may commit afterward; acceptance still depends on all other checks, and soft close uses the same decision time.

---

### 26. Required Test Scenarios

The engine must pass these tests before pilot use.

#### 26.1 Basic bid scenarios

- first valid bid is accepted;
- first bid below opening bid is rejected;
- second bidder outbids first bidder;
- bid below next required bid is rejected;
- same bidder raises own bid;
- same-bidder self-raise does not duplicate winning-lot count;
- duplicate bid request does not create duplicate accepted bids;
- stale bid amount is rejected after another bid is accepted.

#### 26.2 Eligibility scenarios

- unauthenticated user cannot bid;
- suspended bidder cannot bid;
- closed bidder account cannot bid;
- unregistered bidder cannot bid;
- bidder who has not accepted terms cannot bid;
- bidder awaiting deposit cannot bid;
- bidder with proof pending review cannot bid;
- bidder with rejected proof cannot bid;
- bidder with verified deposit and approval can bid;
- manually blocked bidder cannot bid;
- manual unblock does not bypass other blockers.

#### 26.3 Winning-lot count scenarios

- bidder gains count when becoming leading bidder;
- old leading bidder loses count when outbid;
- sold lot remains counted;
- passed lot does not count;
- withdrawn lot does not count;
- same-bidder self-raise does not increase count;
- count recalculates after withdrawal;
- count recalculates after pass;
- counts remain correct after repeated outbid/self-raise sequences.

#### 26.4 Limit scenarios

- bidder with zero limit cannot bid;
- bidder below positive limit can bid;
- bidder reaches limit after leading enough lots;
- bidder at limit cannot bid on another lot;
- bidder falls below limit after being outbid;
- bidder becomes eligible again after falling below limit with no blockers;
- manual block prevents automatic re-eligibility;
- staff raises limit and bidder becomes eligible;
- staff lowers limit and bidder becomes restricted;
- unlimited bidder can bid while count is still tracked.

#### 26.5 Lot closing scenarios

- lot closes with no bids and passes;
- lot closes with accepted bid and sells;
- sold lot records winner and final amount;
- sold lot remains counted for winner;
- bid within soft-close window extends lot;
- rejected bid does not trigger soft close;
- duplicate bid replay does not extend soft close again;
- bid at or after effective close time is rejected;
- lot displays as finalizing after effective close time and before worker persistence;
- lot withdrawal stops bidding;
- withdrawn lot recalculates counts.

#### 26.6 Race and consistency scenarios

- two bidders bid nearly simultaneously on same lot;
- only one current leading bidder exists after concurrent bids;
- second bid validates against updated current bid;
- partial transaction failure leaves no accepted bid;
- lot close and bid attempt occur near the same time;
- duplicate requests are idempotent;
- same bidder bids on multiple lots concurrently and cannot exceed limit;
- RLS tenant context prevents cross-tenant reads/writes.

#### 26.7 Audit scenarios

- accepted bid creates audit/activity record;
- retained rejected bid includes reason code;
- limit change is audited;
- manual block is audited;
- manual unblock is audited;
- deposit verification is audited;
- proof rejection is audited;
- lot sold is audited;
- lot passed is audited;
- lot withdrawn is audited;
- close-worker failure is logged/audited where relevant;
- support/operator access is audited.

#### 26.8 Failure visibility scenarios

- close-worker failure surfaces stuck finalizing lot;
- notification failure does not change auction outcome;
- SSE disconnection or stale state is shown safely;
- bid API system error does not create partial accepted bid;
- unusual rejection spike can be detected operationally.

---

### 27. product Engine Definition of Done

AuctionPro engine is ready for pilot only when:

- bid placement is transactionally safe;
- idempotency uses the canonical boundary;
- accepted bid history is durable;
- rejected bid attempts are retained where required;
- lot current bid/current leader cannot corrupt under concurrency;
- same-bidder self-raise does not duplicate count;
- winning-lot counts stay correct;
- concurrent multi-lot bids cannot bypass bidder limits;
- soft close works and rejected bids do not extend close time;
- `finalizing` read state works;
- close worker persists sold/passed outcomes safely;
- withdrawn lots recalculate counts;
- RLS tests prove tenant isolation;
- audit events exist for critical engine actions;
- email outbox is durable and failure-safe;
- staff dashboard shows blockers, limits, finalizing lots, and failures;
- all required test scenarios pass.

---

### 28. Final Engine Statement

AuctionPro's product auction engine must safely run timed online auctions with operational control.

It must accept valid bids, reject invalid bids clearly, track current leading bidders, update winning-lot counts, enforce deposit-backed winning-lot limits, support soft-close behavior, close lots correctly, preserve audit history, and give staff clear visibility into auction activity.

The engine is successful when staff and bidders can trust the answers to these questions:

- who can bid;
- who cannot bid;
- why a bid was accepted;
- why a bid was rejected;
- who is leading;
- what the next required bid is;
- when a lot is closing;
- who won;
- which lots count against each bidder's limit;
- when a bidder has reached their limit;
- which lots are finalizing;
- and what happened during the auction.


