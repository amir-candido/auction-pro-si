# Transaction schema and lock inventory - issue #9

Initial design input, 2026-12-04. This is a candidate for review, not an approved schema,
implementation, exhaustive SQL lock proof or test result. The database and runtime roles do not
exist yet. [Issue #9](https://github.com/amir-candido/auction-pro-si/issues/9) was read via GitHub
API; it was later closed as an accepted design review. Inputs: [bid contract](../../architecture/bid-transaction.md),
[database and authorization](../../architecture/database-and-rls.md),
[#4 combined review](../004-bid-replay-and-close-selection/combined-review-2026-12-03.md),
and [#8 schedule review](../008-staggered-schedules/schedule-contract-review.md).

## Candidate records and invariants

These are logical relations, not a grant of direct table access or a final physical schema.
All identifiers below are immutable, and historical records are retained as required.

| Record | Candidate keys and constraints | Transaction significance |
| --- | --- | --- |
| Principal and staff role | Principal ID; unique verified provider, pool and subject binding. Role references principal. | Authenticate the binding, lock principal, then read current status and roles. Identity provisioning and role administration need their own reviewed paths. |
| Auction | Auction ID, status, bidding start, fixed published time zone, closing mode and extension settings. | One parent serialization row per auction; no ordinary operation locks two auctions. Settings obey #8. |
| Group and lot | Group unique by auction and group ID; lot unique by auction and lot ID; composite lot-to-group reference enforces same auction. Shared mode uses one group deadline/count; individual mode uses one lot deadline/count. | Exactly one effective deadline and counter for each visible lot, with mode and group membership enforced across changes. Composite foreign keys alone cannot enforce all mode-dependent and lifecycle rules. |
| Registration | Unique auction and bidder principal; eligibility, terms/proof references, limit and leading/won counts; bid references must point to the same auction and registration. | Current eligibility and counts are checked after the auction lock. Preserve historical terms and proof review. Actual access predicates depend on #10/#11. |
| Bid request and decision | Unique `(bidder principal ID, request key)`; canonical lot and integer CAD-cent amount, original decision and optional accepted bid reference. | Claim precedes auction lock; original outcome and comparison data persist. No incomplete claim may commit; enforcement must be demonstrable even for privileged function errors and direct paths. |
| Accepted bids and lot outcome | Immutable bid identity and acceptance ordering; auction/lot/registration consistency; at most one terminal outcome per lot. | Price, leader, counts and terminal transition commit together. Proxy calculation and exact constraints remain to be designed. |
| Audit, notification and refresh intent | Stable logical effect identities tied to the relevant transition and recipient/channel where applicable; enforce uniqueness at that semantic granularity. | Commit required effects atomically with changes; dispatch later. A sequence alone proves neither semantic uniqueness nor commit order. |
| Schedule revision | Server-maintained revision covering every edit that can change regeneration output or overwrite its inputs, including membership and manual edits. | Proposed optimistic preview check: under the auction lock, compare preview's base revision to current revision, revalidate all inputs, then apply and increment atomically. Revision is concurrency control, never authorization. Define full invalidation set and preview binding before implementation. |

For timestamps use unambiguous instants and a single database precision consistently for stored
deadlines, decision timestamps and window arithmetic. Choose and document that precision and input
rounding before implementation; test equality at the stored precision. Decision time is sampled
once after locks and fresh reads. A qualifying extension changes deadline and count only when
`decision time + duration` is later than the current deadline and the cap permits it. Ordinary
postponement preserves the count; withdrawal leaves a shared group's deadline and count unchanged.

## Writers and candidate explicit order

`P` is the relevant stable principal row, `K` a bid-request uniqueness claim, and `A` the auction
row. The candidate uses READ COMMITTED, P FOR SHARE for protected actions, ordered principal locks
with the strongest required mode for global access changes, and A FOR NO KEY UPDATE. Locks remain
to transaction end. Subsequent statements reread current decision data. Group, lot and registration
writes follow A, in that class order and ascending immutable IDs. This is an intended ordering,
not an assertion about the as-yet-unwritten SQL.

| Writer | Intended order and writes | Particular dependencies |
| --- | --- | --- |
| Bid or authorized replay | P → K; new bid then A → decision data and effects. Conflict takes a fresh authorized replay read; no A is needed for replay. | Claim must not wait on A or children before A; replay authorizes original resource before comparison; snapshot is independently authorized. |
| Closing worker | A → group/lot/registration → outcome and effects, one lot per transaction. | Advisory selection has no reservation; reread deadline and state after A. Duplicate attempts and unknown commits recheck durable state. |
| Withdrawal, postponement, schedule edit, publication, start change | Actor P → A → affected group/lot and effects. | Recheck status and deadline; revision protects regeneration. Withdrawal and extension races share A. |
| Registration, terms, proof review, limit or auction eligibility | Actor P → A → registration and effects. | Staff do not lock the target principal explicitly for auction-specific changes; bid checks current global and auction state. Object transfer stays outside transaction. |
| Global account or staff-role change | Actor and target P in ascending immutable ID order, strongest mode first → role/status and audit; no A. | Conflicting protected actions serialize with revocation; actor authorization is read after locks. Multi-principal foreign keys and trigger effects still require review. |
| Auction creation, identity provisioning, repair and migrations | New parent or separately reviewed maintenance path. | Inventory every actual write and privilege. Repair must use reviewed operations; migration of decision state requires writers drained and invariant checks. |
| Financial and exceptional actions | Separate contracts pending. | Any eventual writer of bid decision state must join this graph; no assumed independence or automatic eligibility change. |

Candidate edges are `P → K → A → children → effects`, `P → A → children → effects`, and
ordered `P → P → role/audit`. A worker begins at A. There must be no conflicting reverse edge,
including in error, retry, policy and trigger paths. In particular, no A holder claims K; the claim
must not first lock auction, lot or registration in a mode conflicting with A; and no child or
effect trigger updates a principal after A. Immutable referenced keys and compatible KEY SHARE
checks address specified foreign-key cases, but do not prove the graph. Unique-index conflict
waits and deferred constraint checks can create additional edges, including at commit.

## Privilege and implicit-lock review gates

- Enumerate actual tables, writable columns, indexes, foreign keys, cascades, defaults, triggers,
  deferred checks and policy functions for each writer and each audit/outbox effect. Include unique
  claim and effect conflicts, row locks from updates, and foreign-key checks on both insert and
  referenced-key modification. Build edges for failure and retry paths as well as success.
- Define effective roles, memberships, function owners, execution grants, safe search paths and
  transaction-local verified identity. Runtime roles neither own protected tables nor bypass RLS;
  test actual RLS behavior, including security-definer ownership and indirect calls. Merely using a
  function does not establish that its owner is subject to RLS. Deny direct DML and unrelated
  function access where the approved interface requires it; do not retire existing controls.
- Specify a narrow worker candidate projection and one-lot close operation. Their actual execution
  authority, policy predicates and owner must permit only the reviewed work without broad direct
  reads, proof access or arbitrary query capability. Design finite snapshot materialization and
  bounded retry without a long-held auction lock; measure resource use and pass completion.
- Coordinate provider/pool/subject binding, principal creation, transaction-local context, role
  updates, replay and access revocation with #10; staff permission predicates with #11. Do not
  infer extra auction access restrictions from bidding ineligibility. Review policy reads and their
  snapshots as well as their implicit locks. Ordinary denials must not reveal retained decisions.
- Check audit and outbox effect identity, ownership, rollback behavior, key references and any
  dispatch interactions; email and SSE dispatch occur after commit. The live-update contract owns
  ordering and reconciliation across transactions.

## Evidence required before implementation approval

Use independent real PostgreSQL sessions with synthetic data and actual runtime roles and schema.
Force bid/close in both orders, including decision before deadline and commit after; extension,
postponement and withdrawal against close; same/different groups and cap/equality boundaries;
concurrent bidders and cross-lot winning limits. Force global and auction revocation versus bid and
replay, including the three-session bid waiting on A while suspension waits on P. Verify ownership,
RLS, direct and indirect privilege denials, context reset on commit and rollback, request conflict,
changed payload, rollback, timeout and lost acknowledgement. Test duplicate workers, restart,
unknown commit, candidate changes, stale schedule previews and unique audit/intent effects.
Assert exact state, deadlines, counts and effects, not merely successful calls.

Agree peak one-auction bid rate, closing burst, concurrent auctions, worker cadence and concurrency,
test duration, p99 decision/lock wait and oldest-overdue ceilings with the operator. Measure those
and revocation latency under contention, worker pass duration and snapshot resources. No starvation,
throughput or latency guarantee follows from the candidate graph.

## Review status and next action

The accepted schedule decisions are mapped above, but actual constraints, precision, access
predicates, SQL and effective roles are unresolved. Issue #10's identity coordination, complete
writer and implicit-lock inventory, worker snapshot design, meaningful test schedules and agreed
capacity targets gate approval of the protocol or dependent implementation. No PostgreSQL,
privilege, concurrency, worker or capacity checks have run. The completed review leaves physical interface and lock/privilege analysis as blockers for
protocol approval and dependent implementation.
