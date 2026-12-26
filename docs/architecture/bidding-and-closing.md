# Bidding And Closing

**Closing model:** On 2026-12-26 the owner accepted hard or soft close, whole-auction or
independent lot and linked-group deadlines, and independently staggered schedules. The
[scheduling contract](scheduling.md) defines the product rules. This is an accepted logical
direction, not a claim that the bid and closing engines are implemented or verified.

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

### Bidding and closing

#### Bid transaction contract

The API authenticates the caller and validates the request boundary. The auction decision and all
accepted state changes belong inside a database transaction; do not move bid rules into handlers.
PostgreSQL remains the source of truth. This is an accepted requirement, not an implemented design.

Within the reviewed transaction protocol, check current identity, permissions, registration
ownership, eligibility, auction and lot state, current amount, applicable limit and effective
deadline. Capture the decision time after all decision locks and fresh state checks. A bid decided
before the deadline may commit later; closing must observe its result and any extension. A bid
decided at or after the deadline is rejected, even if submitted earlier.

Retain committed request identities, comparison data and original outcomes without expiry.
Reauthorize retries; return the original result without repeating side effects for the same request,
and reject changed payloads. Present the original decision separately from current lot state. If a
result is uncertain, preserve that uncertainty and safely check or retry the same request.

The [accepted auction-row locking direction](decisions.md#auction-row-locking-direction---2026-11-30)
serializes auction-changing transactions. The complete
lock graph, revocation coordination, all participating writers, detailed protocol and representative
contention evidence remain open. The transaction must keep accepted bids, leader and winning counts,
soft-close effects and required audit/outbox effects consistent. Rejections and rollbacks must not
produce accepted state or extensions. Email is delivered outside the transaction.

Use real concurrent synthetic PostgreSQL transactions to verify lock waits, late bids, concurrent
bidders and limits, revocation ordering, hard and soft close across the supported deadline scopes,
retries, rollback and response loss.

See the [accepted critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.

##### Proposed transaction map for review

This candidate covers ordinary first-release decisions. Exceptional interventions, the complete proxy algorithm and the physical schema remain open. The table names logical records. Review the resulting SQL lock graph before adopting it.

###### Review findings - 2026-11-30

The candidate is consistent with the accepted auction-row serialization direction, but is not
approved for implementation. This is a design review against the current contracts, not a proof of
the eventual SQL, privileges or performance.

1. **Writer coverage remains conditional.** The table covers the ordinary decision writers named
   in the current contracts, including global revocation, but exceptional interventions, identity
   provisioning and financial workflows are not specified. Before implementing each such path,
   identify every field it can change and coordinate any auction-decision write with A. Enumerate
   actual grants, functions, triggers, constraints and cascading effects with the schema; the
   logical table alone cannot establish complete coverage.
2. **The lock graph is not yet proven.** The proposed ordering and immutable keys address the
   documented foreign-key waits, but other unique-index conflicts, foreign keys, RLS policy
   functions, triggers and deferred checks may add edges. The principal lock held while a bid
   waits for A also delays revocation. Review the concrete SQL and effective roles, then force the
   documented concurrent schedules, including multi-principal operations and this revocation wait.
   Agree and measure an operational latency bound; no such bound is currently established.
3. **Replay needs a precise authorization seam.** Authentication and global principal status must
   be checked before lookup; the stored resource, not a potentially changed submitted lot, must
   govern authorization before either the original result or a payload conflict is disclosed. Define
   the database policy/function and the protected authorization decision point for that lookup,
   including concurrent auction-specific access changes. Verify denied access reveals no record
   existence and that a changed lot cannot substitute its permissions for the original resource.
   A separate snapshot is independently authorized and may reflect a later state.
4. **Worker ordering alone does not guarantee progress.** Selecting the earliest due lots with
   bounded batches and independent commits can repeatedly select a busy auction or contend with
   other workers. Define a narrow selection and retry strategy that gives other due auctions an
   opportunity to progress, bounds each wait and preserves fresh rechecks under A. Verify it under
   sustained contention and worker restart; agree the workload and oldest-overdue-lot target with
   the operator before claiming bounded progress.

These findings do not change accepted product behavior. The proposed replay, worker and lock details
remain subject to review; implementation and capacity acceptance require the evidence below.

The 2026-12-03 [combined replay and worker review](#review-and-verification-still-needed)
records proposed interfaces and outstanding schema, privilege, lock-graph and progress questions.
It does not approve the detailed protocol.

###### Proposed field ownership

These names describe a candidate schema, not existing tables. `principal(id, provider, pool,
subject, active)` represents a local account with an immutable ID and unique immutable verified
identity binding. Global account status coordinates on that principal. Determine all
principal locks and their strongest required modes before acquiring any, acquire them in ID order,
and do not later upgrade them. An implicit foreign-key KEY SHARE before the explicit auction lock
is compatible with NO KEY UPDATE; auction keys must remain immutable during ordinary operations.

`auction_participation(auction_id, bidder_principal_id)` holds the current registration state,
accepted terms version, proof review reference and status, winning-lot limit, and leading and won
counts. Preserve historical terms acceptances and proof reviews. Eligibility combines these facts,
auction requirements and global account status. Every writer of auction-specific decision state
takes the auction lock. Staff approval or a limit change locks the acting principal and auction,
not the target principal explicitly. Approval can coexist with suspension: a bid requires both an
active principal and eligible participation.

`close_group(auction_id, group_id)` holds the shared deadline and extension count. A lot's group
reference must identify a group in the same auction. All group writers hold the auction lock.
Closing an individual lot reads the group and writes no group state. Duplicate close attempts
must create exactly one terminal transition, its required audit event, and each required logical
notification intent exactly once.

Use READ COMMITTED. Acquire these locks in order, skipping inapplicable steps. Hold them to transaction end.

1. **Principal.** Maintain one stable local principal row per verified provider, pool and subject. Take FOR SHARE for a protected action. The principal is a local account keyed by immutable ID with a unique, immutable verified provider/pool/subject binding. Staff accounts and bidder profiles refer to it. Changes to global account status take FOR NO KEY UPDATE on the affected principal. Online writers cannot delete or rekey principals. When staff act on another principal's global access, acquire actor and target principal locks in ascending immutable ID order, using the strongest required mode on first acquisition. Then read current permissions. A missing binding denies access. Global revocation needs no auction lock. Auction-specific eligibility changes use the auction lock below. RLS, account-type checks and ownership checks still apply.
2. **Bid request.** Only the bid path claims a request, using the procedure below. No writer holding an auction lock may subsequently claim a bid request.
3. **Auction.** Take FOR NO KEY UPDATE on the single parent auction row for every operation marked A below. Use subsequent statements for fresh decision reads. Workers enter here through a narrow closing interface. All child writes follow the parent lock. For multi-row changes use group, lot, then registration order and ascending immutable IDs within each class. No ordinary operation holds two auction locks. Readers needing a coherent snapshot read it in one authorized statement.
4. **Time and effects.** After locks and fresh state reads, sample clock_timestamp() once for the decision. Use that value for every opening, expiry and extension comparison. Keep the transaction short. Commit required attributable audit, notification intent and domain changes together. Dispatch email and SSE after commit.

| Operation and caller | Locks in order | Fresh state and decision | Writes and required effects | Repeat or conflict |
| --- | --- | --- | --- | --- |
| Submit maximum, including self-raise (bidder) | Principal, request, A | Own registration, terms, proof, eligibility, limit and leading plus won count, auction, lot, maxima in acceptance order, increment, effective deadline and cap | Original result for a business decision. On acceptance also record bid, proxy price/leader, affected counts, applicable extension, audit and notification intent | Replay procedure below |
| Close one lot (worker) | A | Lot still open and due at decision time using its current group or individual deadline | Sold or passed, convert leading to won where applicable, outcome, audit and notification intent | Terminal or no longer due returns without effects |
| Withdraw open lot (authorized staff) | Principal, A | State, deadline, leader | Withdraw, end proxy competition, release leading position, reason, audit and notifications | Terminal lot cannot transition again |
| Postpone lot/group or extend registration deadline (authorized staff) | Principal, A | Applicable schedule, current deadline and allowed change | Revised deadline, actor, reason as required, audit and refresh intent | Recheck current schedule and expected prior value |
| Submit/resubmit registration, accept terms, submit replacement proof (bidder) | Principal, A | Ownership, published terms version, submission window and current review state as applicable | Registration, acceptance or reference to validated proof, review state, required audit and refresh intent | Check expected version and prior state. Object transfer occurs separately |
| Approve/reject registration or proof, suspend auction eligibility, raise/lower limit (permitted staff) | Principal, A | Target registration, evidence version, current decision, leading plus won count | Attributed decision, reason, limit or eligibility, audit, applicable bidder notice and refresh intent | Check expected version. Preserve existing bids |
| Publish/cancel auction or postpone start (staff) | Principal, A | Publication, start, schedule and permitted transition | Status or schedule, reason where required, audit and applicable notifications | Recheck expected state and decision time |
| Create auction, add/edit lots, configure opening prices, increments, terms, premium, deposit requirement, closing mode/window/duration/cap, generate stagger or assign groups (staff) | Principal, A for existing auction. Creation establishes parent | Publication and opening restrictions, group membership, configured deadlines | Permitted fields and schedule only, audit and applicable refresh intent | Reject stale edit or disallowed transition |
| Disable/enable account (authorized actor) | Ordered principal locks | Current actor permission and target state | Global authorization change and required audit | Recheck expected prior state. No fan-out across auctions |
| Record external deposit application, return, refund or payment (authorized finance actor) | Principal, financial protocol separately reviewed | Financial history | Financial records and financial audit. Manual proof approval governs bidding eligibility | No implicit eligibility change. Financial retry rules belong to finance contract |

Direct staff tools and repair jobs must use the same reviewed operations and permissions. Migrations that change decision state require exclusive maintenance with writers drained and invariants checked before reopening. At schema review enumerate every writable table/column, effective grant, function, trigger, unique index and foreign key against this map. Include implicit waits involving principal references in audit and bidder references on bids. A child write taking a conflicting principal lock after A would invalidate the proposed graph. Review role bootstrap and identity provisioning separately. Restrict direct DML, retain RLS and test with actual runtime roles.

**Request lifecycle.** Authorize the principal and ownership before exposing request information. Insert a claim unique on bidder and key with ON CONFLICT DO NOTHING inside the business transaction. Store the canonical lot and maximum in CAD minor units. A conflicting insert waits for the first transaction. After its commit, read the stored request in a fresh statement, reauthorize access to its original resource, then compare payloads. Return the original decision for a match, conflict for a mismatch, or a generic denial without exposing or changing the stored record. Replay authorization concerns present access to the result, independent of whether bidding is still open. Fetch the current authorized snapshot separately. After rollback the waiting insert can win and decide afresh. No pending claim commits alone. A known concurrency abort rolls back the whole attempt and permits bounded retry with the same key. On wait-budget exhaustion or lost commit acknowledgement report unresolved and retry the same key. Record operational failures separately. Select the wait and retry budgets against the agreed latency target.

The candidate unique key is `(bidder_principal_id, request_key)` within the installation database.
Compare lot identity and the submitted maximum in integer CAD cents. A replay returns the original
submitted maximum, decision time, outcome, reason and accepted bid reference where applicable,
separate from the current snapshot. A denied replay returns the ordinary access denial without
revealing a stored result, conflict detail or snapshot. The proposed unresolved response is
`outcome_unresolved`; the numeric wait budget and final response contract remain open.

**Review traces.** These traces specify allowed dependencies for the future schema.

- A bidder holds a shared lock on their principal, claims the key, then waits for A. A staff limit or proof decision holds the actor's shared principal lock, takes A and changes the target registration. The target's global permissions do not change. A concurrent account suspension instead locks the actor and target in ID order, changes the target's global state and commits without requesting A. Later protected actions read the committed suspension.
- A close worker holding A may insert audit, winner and notification references to existing immutable keys. A foreign-key check taking KEY SHARE is compatible with both SHARE and NO KEY UPDATE. This removes the specific reverse wait on a principal even during global revocation. Auction locks use NO KEY UPDATE for the same reason: two transactions acquiring foreign-key references before A must not both need to upgrade from KEY SHARE to FOR UPDATE. Review key-changing updates, cascades, deferred checks, policy functions, other referenced rows and triggers individually. A trigger updating a principal while closing violates this design. See the [PostgreSQL row-lock conflict table](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS).
- The pre-auction request claim may contain scalar comparison data. Its insert, including defaults, references and triggers, must never acquire a conflicting auction, lot or registration lock. Review any requests referenced by child writes for reverse dependencies. Require the complete decision before commit. No other path may edit a committed request.
- Use INSERT ... ON CONFLICT (bidder_id, request_key) DO NOTHING RETURNING ... . One returned row owns the new decision. Zero rows selects the replay path in a subsequent READ COMMITTED statement. That statement checks current access and ownership against the stored resource before returning any outcome or payload conflict. This read acquires no auction decision lock. Apply the same current-access rules when reading the separate snapshot. Limit claim waits with a transaction-local lock_timeout within an overall request deadline. On timeout roll back before responding. Reuse the same key on every retry and stop at the overall deadline. Numeric budgets require operator input and measurement.

**Shared close.** Store effective deadline and extension count once per group, or per lot for individual close. Under A, a qualifying acceptance, including a self-raise or immediately outbid maximum, advances the applicable deadline and increments its count only when the calculated candidate is later and the cap permits, as specified in the product rules. Other groups retain their deadlines even when schedules overlap. Select candidates by effective deadline, auction ID and lot ID, with bounded work and independent lot commits. Selection confers no claim. Recheck under A so a prior extension or postponement wins and an expired group cannot be reopened by ordinary postponement. After a worker restart, scan due open lots again. Record one terminal transition per lot and unique effect identities for its outcome. Report overdue open lots as finalizing, with age and last worker failure. Verify bounded progress when one auction is busy.

**SSE handoff.** Commit refresh intent with each relevant change. Auction serialization orders participating changes within one auction. It does not establish a cursor across auctions, private audiences or other writers. An allocated outbox ID cannot certify delivery through a commit. The [live-update contract](live-updates.md#sse-live-update-design) owns commit-ordered dispatch, snapshot reconciliation, restart invalidation and browser evidence. Require rollback-without-hint and committed-intent tests here, plus cross-transaction ordering and restart tests at that interface.

**Acceptance evidence still required.** Keep barrier-controlled, independent PostgreSQL session tests in CI with real grants and constraints. Force both orders for bid/close, extension/postponement/withdrawal versus close, simultaneous competing bids and equal maxima, cross-lot limit contention, eligibility/terms/proof/limit changes and global revocation versus bid or replay. Cover shared multi-lot close with overlapping staggered groups, self-raise at cap, duplicate workers, restart between lot commits, duplicate keys across auctions, changed payload, owner denial, rollback, deadlock retry and connection loss before and after commit. Assert exact outcomes, deadlines, counts, audit and effect multiplicity. Any invariant violation fails. Separately agree peak bids per second in one auction, closing burst, concurrent auctions, test duration and numeric ceilings for p99 lock wait, decision latency and oldest overdue lot with the operator before benchmarking. Report deadline misses attributable to queueing. Capacity acceptance requires measured results within the agreed bounds.

Also force a three-session schedule: hold the auction lock, queue a bid holding its principal lock,
then request suspension of that bidder. Release the auction and verify the permitted ordering and
denial of a subsequent bid. Measure revocation latency during auction contention as well as bid
latency. The principal lock lasts through commit, so a bid waiting for the auction delays global
revocation. No schema-bound lock proof, concurrent test result or capacity acceptance exists yet.

#### Auction rules contract

The accepted [first-release product spec](../../specs/001-first-release/spec.md) and
[product decisions](decisions.md#product-and-architecture-decisions) define auction outcomes, eligibility, schedules, bidding,
closing, invoicing and settlement. They describe requirements, not verified implementation.

A bidder may participate only when their current account, registration, accepted terms, proof,
deposit and other applicable requirements permit it. A bid must satisfy the current opening or
next required amount and the bidder's applicable winning-lot limit. A bidder cannot acquire two
counted leading positions for the same lot through a self-raise. Preserve accepted bid history and
protect other bidders' private identity.

A bid decision uses current state and the effective deadline after decision locks are acquired.
A bid decided at or after the deadline is rejected. A committed request identity and original
result are retained for safe authorized retries; changing the request conflicts and retrying must
not repeat its effects. An uncertain outcome remains unknown until safely resolved.

The auctioneer chooses hard or soft close and the deadline scope before bidding opens. A qualifying
soft-close bid can extend its auction-wide deadline, individual lot or linked group according to
the configured window, duration and optional cap. Hard-close bids do not extend deadlines. A due lot with an accepted bid
becomes sold; a due lot without one becomes passed. Withdrawal,
postponement and other staff actions require their specified permissions, reasons and audit.

Accepted state, winning counts and required audit and outbox effects belong in the relevant
transaction. Email delivery happens outside that transaction. The detailed lock protocol, rules for
exceptional actions and complete permissions remain open. See the [bid](#bid-transaction-contract),
[closing](#lot-closing-contract) contracts.

See the [accepted critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.


#### Bid decision replay

An active bidder may read their own retained bid decision even after the auction closes or their
registration is rejected, suspended or otherwise ineligible to bid. Reading a historical decision
is distinct from placing a new bid. Account-level revocation and other applicable current access
controls still apply. The owner accepted these access decisions and the ordering of the protected
authorization decision against auction-specific revocation: a read authorized before revocation
may finish; a read whose authorization snapshot follows the committed revocation is denied.

An identical authorized retry returns the original decision without repeating effects. The request
key is scoped to the bidder within the installation, and committed decisions do not expire. A
changed lot or amount conflicts only after access to the original resource is authorized. A current
auction snapshot is separate from the original decision and requires its own authorization. A
denial must not disclose or overwrite the retained decision.

The proposed protected read authenticates the provider, pool and subject, establishes
transaction-local context and checks the active principal. Following a request-key conflict, it
uses a narrowly granted, RLS-protected database operation to authorize the original resource before
revealing whether a decision exists or comparing the canonical lot and amount. The concrete policy,
claim behavior, privileges, side channels and coordination with global revocation and the lock
graph remain to be reviewed and tested; a statement snapshot alone does not prove the protocol.

Concurrent retries should wait for the first transaction where practical, then reauthorize its
committed result; after rollback a contender may claim the key and decide afresh. A timeout, lost
connection or unknown commit acknowledgement leaves the outcome unresolved: retry or check with
the same key. A claim must not commit without its complete decision. Wait budgets and response
details remain open.

<a id="closing-decisions"></a>

#### Lot closing contract

A due lot with an accepted bid becomes sold; a due lot without one becomes passed. Closing must be
idempotent, safe to retry and consistent with bids, extensions, withdrawal and winning counts.
Closing state, the outcome and required audit and outbox effects belong in the same transaction;
email is delivered separately and failure must not undo the outcome.

The accepted auction-row locking direction must be coordinated with bid decisions and other
participating changes. A closing decision must use fresh state and deadline information after the
relevant locks; it must observe a bid decided before the deadline that commits after it. The detailed
lock order, worker selection interface, bounded progress and retry protocol require review.

The [combined replay and worker review](#review-and-verification-still-needed)
links a proposed selection strategy and its unresolved scan, privilege and capacity questions.

Use narrowly privileged workers. Make failed or stuck finalizing work visible to operators; safely
retry without duplicate outcomes. Test sold and passed cases, bid-versus-close ordering, lock waits,
soft-close extensions, rollback, duplicate attempts, worker failure and recovery using synthetic
data and real concurrent transactions. Hard and soft close, auction-wide, individual and linked
units, and independent staggering are required.

The new closing implementation does not yet exist. See the [product spec](../../specs/001-first-release/spec.md)
for acceptance requirements.

See the [accepted critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.

Selection of a due lot does not reserve it or authorize closing it. The proposed worker obtains the
auction lock for each candidate in a separate short transaction, then rereads the lot and its
current individual or shared-group deadline and samples database decision time. It closes only an
open lot that is still due. A terminal, withdrawn, postponed or extended lot produces no close
effects. The terminal outcome, counts, required audit and notification intent commit together;
email is sent separately. Closing must be idempotent, including after an unknown commit outcome.

Bid and close decisions coordinate on the auction row. The detailed lock graph must include other
writers and implicit waits from policies, triggers, indexes, foreign keys, audit and notification
intent. The reviewed design must preserve fresh state checks and avoid reverse lock ordering.

### Workers


#### Closing-worker selection and retry

The issue #4 review proposed a narrowly privileged interface that selects due open lot identifiers
and necessary ordering fields by observed deadline, auction ID and lot ID. Each pass materializes
a finite advisory snapshot, processes it in bounded pages and advances past busy, failed or
no-longer-due candidates. It then starts a fresh pass; newly due lots and changed deadlines are
reconsidered later. A restart discards the transient list. No auction lock or long-lived database
transaction is held across candidates.

Workers may select the same lot. Lock waits and transaction time are bounded; a lock timeout,
deadlock or retryable abort rolls back the attempt and allows scanning to continue. An unknown
commit outcome is retried through the idempotent close interface. Persistent failures must remain
visible and retryable. Selection and closing interfaces must expose only the access needed for
their work, without broad table access or RLS bypass.

The finite snapshot is a proposal, not a proven progress or latency guarantee. Its creation and
storage costs, worker cadence and concurrency, retry budgets, workload and acceptable overdue and
lock-wait targets need design and measurement. Operators need visibility into overdue open-lot age,
failure category and last failure, with appropriate alerts; failure reporting must not claim a
close outcome or depend on a rolled-back close transaction.

#### Review and verification still needed

Issue #4 was completed as a design review, not as an implementation or test result. Review the
actual schema, ownership, RLS policies, effective grants, function ownership and complete lock graph
together. With synthetic data, actual runtime roles and independent PostgreSQL sessions, verify
replay ownership and revocation, changed and missing keys, concurrent retries and uncertain
outcomes. Verify worker contention and revisiting, duplicate workers, restarts, transaction failures,
deadline changes and bid/close ordering, including shared groups. Check that outcomes, counts, audit
and notification intent occur exactly once, and measure progress under an agreed workload. No
PostgreSQL, security, concurrency or capacity tests ran as part of the issue #4 review.


