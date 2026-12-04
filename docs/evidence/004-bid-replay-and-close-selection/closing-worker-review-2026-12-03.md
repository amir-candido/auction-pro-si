# Closing-worker selection review - 2026-12-03

Status: proposed contract for review, not an approved protocol, implementation or test result.
This addresses task 02 of [issue #4](https://github.com/amir-candido/auction-pro-si/issues/4).
The [combined review](combined-review-2026-12-03.md) is complete; the concrete schema and lock
graph remain outstanding.

## Existing boundaries

The [closing contract](../../architecture/lot-closing.md) requires idempotent sold or passed
outcomes, fresh locked state, narrow worker privileges, and operator visibility. The
[bid transaction candidate](../../architecture/bid-transaction.md#proposed-transaction-map-for-review)
uses one auction lock at a time and orders candidates by effective deadline, auction ID and lot ID.
Selection confers no claim; each lot is independently committed. Shared-group deadline changes
and concurrent bids must be observed by the eventual close decision.

## Candidate selection and retry

1. A narrow worker interface returns a bounded page of due open lot candidates ordered by the
   observed effective deadline, auction ID and lot ID. It returns only identifiers and ordering
   fields required for closing, not bidder or proof data. Selection is advisory: its snapshot can
   be stale and no lease or close decision follows from appearing in the page.
2. At the start of each pass, materialize a finite snapshot of currently due candidate identifiers
   and their observed ordering fields, in deadline, auction ID and lot ID order. This snapshot is
   advisory and is held separately from the close transactions; no auction lock is retained.
   Process that fixed list in bounded pages, advancing past busy, failed and no-longer-due
   candidates. After its last entry, discard it and take a fresh snapshot for the next pass.
   Newly due lots and changed deadlines are picked up on a later pass. A crash discards the
   transient list and restart begins with a fresh snapshot.
3. For each candidate use a separate short transaction. Attempt to acquire that auction's lock
   without waiting indefinitely; on a busy lock roll back or skip that attempt and continue to the
   next candidate. Apply a bounded transaction deadline to other waits as well. Never hold an
   auction lock across candidates. Multiple workers may select the same lot; selection does not
   confer exclusive ownership.
4. After acquiring the auction lock, use fresh statements to reread the lot and its current
   individual or shared-group deadline, sample database decision time and close only if it is
   still open and due. A terminal, withdrawn, postponed or extended lot produces no close effects.
   Commit the terminal outcome, counts, required audit and notification intent together; send
   email separately. Each lot has at most one terminal transition and logical set of effects.
5. On lock timeout, deadlock or a retryable transaction abort, roll back the entire attempt and
   continue scanning; reconsider the candidate on a later pass. After an unknown commit outcome,
   retry through the same idempotent interface, which rechecks durable state. On worker failure,
   committed results remain; a restarted scan finds any remaining due open lots. A persistent
   failure must remain visible and retryable rather than silently disappearing.

Snapshot creation and storage, scheduling, pass duration and concurrency limits require concrete
design and measurement: a finite list is not necessarily small or quick to create. No long-lived
database transaction or auction lock should be held while processing it. Recurring completed passes
revisit eligible lots under finite workloads and successful retries; repeated crashes, unavailable
locks or overload can prevent progress. Overlapping workers may duplicate work. No numeric latency
or starvation-free guarantee follows without workload, capacity and failure assumptions and tests.

## Privileges, observability and review

Expose selection and one-lot closing only through narrowly scoped database interfaces. The worker
must not gain broad direct table access, RLS bypass or request-user privileges. Review effective
roles, RLS, function owner, safe search path, indirect calls and all grants with the actual schema;
selection must not provide an arbitrary private-data query. The lock graph must include implicit
foreign-key, trigger, index and audit/outbox waits, and must remain compatible with bid, withdrawal,
postponement and shared-group operations.

Operators need overdue open-lot age, failure category and last failure, with appropriate alerting.
Avoid private proof, credentials and sensitive payloads in logs. Operational failure recording
must not falsely report a close outcome or depend on a rolled-back close transaction. Agree the
retention and exact monitoring interface during implementation design.

## Evidence and open targets

Use synthetic data and independent real PostgreSQL sessions with actual runtime roles. Force a
busy auction ahead of another due auction across page boundaries and show the latter can progress;
release the first and show it is revisited. Exercise multiple workers selecting the same lot,
restart mid-pass and after commit, retryable failures, unknown acknowledgement, new due lots and
deadline changes during a pass. Verify each outcome, count, audit and notification intent exactly once.
Force both orders of bid/close, extension, postponement and withdrawal, including overlapping
shared groups; assert fresh deadline and state checks. Test denied direct table and unrelated
function access as well as intended narrow privileges.

The operator must agree peak bidding and closing workload, concurrent auction count, test duration,
worker concurrency and cadence, and acceptable oldest-overdue-lot and lock-wait/decision-latency
ceilings. No numeric target, SQL lock proof, concurrency test or capacity result exists yet. The
candidate is a review input, not a guarantee of bounded progress.
