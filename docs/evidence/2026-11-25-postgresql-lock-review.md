# Historical PostgreSQL lock review handoff

This source-derived review predates the agreed auction-wide transaction advisory lock direction in the [active plan](../../specs/001-tenant-free-transition/plan.md). Candidate alternatives below are review context, not the approved direction or a completed human review. Existing development data need not be preserved.

## 4. Observed source lock order and questions

Read-only inspection of the effective 001–074 synthetic catalog found the following. These are
source-derived wait edges, **not experimentally reproduced deadlocks**, and they are not claimed to
be a complete lock graph. The catalog also showed that the effective bid decision checks deadlines
using transaction-start `now()`, which does not implement the agreed post-lock wall-clock rule.

| Path | Observed relevant order or action |
| --- | --- |
| `place_bid` → `place_bid_without_broadcast` → `place_bid_decide` | The decision function acquires the requester's registration transaction advisory lock, handles idempotency, locks the lot, then locks affected registration rows in UUID order. It can subsequently update the auction for trailing close. Proxy rows, triggers and implicit locks also matter. |
| `close_lot` → `close_lot_without_broadcast` | The outer wrapper locks the auction, then its invoker-security inner function locks the lot. For a winner it then acquires the winner registration advisory lock and registration row lock. |
| `close_due_lots` | The current batch selects due lot rows using `FOR UPDATE SKIP LOCKED`, then invokes the auction-locking `close_lot` wrapper. This composition is blocking for the target because it acquires locks in the conflicting order. |
| Staff lifecycle and draft operations | Relevant paths lock auction before lot. Staff registration decisions and limits lock the registration row; proof review locks proof and registration rows. |

The conflicting lock orders are established in the effective source and are a blocking design
defect. The following schedules are source-derived possible deadlocks, not reproduced incidents;
they need a complete wait graph, barrier tests and a reviewed replacement:

1. A trailing-close bid holds a lot and waits to update its auction; a direct close or staff path
   holds that auction and waits for the same lot.
2. Batch close holds a selected lot and waits for an auction held by direct close, which waits for
   that lot.
3. A bid holds the requester's registration advisory lock and waits for a lot held by close; close
   waits for that same registration's advisory lock when it is the current winner.

Please include implicit foreign-key and trigger locks, idempotency claims, proxy rows, auction
lifecycle and configuration, proof review, registration changes, and status/role revocation. Assess
`READ COMMITTED`, row-lock strengths, lock upgrades, advisory-lock scope and ordering, fresh reads,
deadlocks, lock and statement timeouts, and transaction retries. A shared auction row lock that is
later upgraded may itself introduce cycles; an exclusive auction lock on every bid may create
auction-wide contention. Neither is an approved design. Explain any assumptions needed for correctness
and how to measure contention.

Consider a transaction-scoped advisory key for each auction/registration to serialize that bidder's
cross-lot winning-limit decisions, alongside a lot lock for the leader decision. Unrelated bidders
need not contend on that bidder key. One candidate reverses the current bid order: lock the lot
before the requester's registration advisory lock, then read and update the winning count under
that advisory lock. This removes the particular registration-advisory-to-lot edge in schedule 3,
assuming close keeps its lot-before-registration-advisory order. It is not a complete protocol:
holding different lot locks while waiting for registration locks, idempotency, affected registrations
and other paths can introduce different cycles or stale reads. Establish how close, outbid, affected registrations, account
revocation across auctions, lifecycle changes and any auction deadline write fit the same global lock
order; this candidate alone does not establish correctness.

**Composition with a shared deadline:** the candidate bid order followed by the existing auction
write is lot → requester advisory → auction; close is auction → lot → winner advisory. On the same
lot, a close holding the auction waits for the bid's lot while the bid waits for the auction: this
is schedule 1, even after reversing the registration edge. **Schedule 4, the cross-lot composition:**
if the bidder is also the winner of a different lot being closed, close can hold the auction and
its lot while waiting for that bidder's advisory lock, as the bid holds the advisory and waits for
the auction. This depends on the proposed lot-first bid order, not just the current source. Both are
source-derived
possible cycles under the combined candidate, not reproduced results. A lot-only deadline removes
this particular auction write and its associated edges, but not other possible auction coordination
or cycles. For a shared deadline, assess a consistent auction-before-lot-before-advisory lock order
and its contention, as well as any alternative protocol with equivalent timing and atomicity; an
auction-wide advisory root is not established as the only solution. Both required modes constrain
whether the proposed lot-first order can be combined safely with the deadline protocol.

For close work, assess an out-of-band claim record with a unique active claim, token, claimant,
timestamps and outcome. Acquisition, expiry and reclaim must be atomic; the close transaction must
verify and fence the current token while atomically deciding the lot outcome and writing audit and
outbox effects. Test a stale worker racing a reclaim, duplicate workers, crash recovery and existing
deduplication. A token alone or `ON CONFLICT DO NOTHING` without a defined uniqueness and reclaim
protocol is not sufficient. Compare this with a safe single-transaction lock order; either replacement
must avoid holding a lot lock while waiting for the auction in the conflicting order. No claim design
or new table is approved by this brief.

The candidate changes address different edges, not the entire graph:

1. **Bid versus direct close or staff:** neither the out-of-band claim nor reversing the bid's
   registration advisory order removes bid lot-to-auction versus close auction-to-lot. Deadline
   semantics and a compatible shared protocol must resolve this schedule.
2. **Batch close versus direct close:** an out-of-band claim can avoid this schedule only if selection
   and claim do not retain a conflicting lot lock while waiting for the auction and the subsequent
   close follows a compatible order. The claim does not resolve schedules 1 or 3.
3. **Bid versus close on the winner's registration:** lot-before-registration-advisory in both
   paths removes the particular inversion shown above; a claim does not. Test the revised order
   against the complete graph rather than treating removal of this edge as proof of safety.

Proposed revocation semantics for review: a mutating operation and its corresponding revocation
serialize on the same authorization decision boundary. If revocation commits first, deny the new
operation; if the operation obtains the relevant decision locks first, revocation waits for its
commit or rollback. A request authorized before revocation may finish, and a later request must
check access again. A signed URL already issued has its own expiry or separate storage-revocation boundary.
Please identify a viable lock order with the bid/close graph and assess whether a different mechanism
would satisfy the same guarantee more safely.

