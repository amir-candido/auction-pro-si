---
sidebar_position: 9
---

# Read a transaction and its tests

**Outcome:** explain rollback, replay and the limits of a test. Read [bids and closing](./bids-and-closing.md) first.

A transaction groups database work into a decision: on commit its durable changes become visible together; on rollback those changes do not persist. A row lock coordinates competing transactions on that row until the transaction ends. An advisory lock is a separate database coordination mechanism; its usefulness depends on all relevant paths following the reviewed protocol.

Imagine Maya leads the clock and Lee makes a higher bid. A successful decision changes more than a bid row: the lot's current state, affected registration counts, audit and required notification work must agree. A failure partway through must not leave half of that decision. The bid contract is referenced in the source trail below; this explanation does not prescribe lock order.

Maya retries a request after losing the response. At the target auction, lot, registration and key boundary, a replay must not create another accepted bid or repeat its effects. The existing boundary also includes tenant until transition. If Lee subsequently leads, the replay describes Maya's original decision, not necessarily the latest position. **Planned:** a fresh authoritative snapshot must be obtained separately and bidding disabled when freshness is uncertain.

## Follow replacement definitions

**Implemented code trail, checked 2026-11-17:** `apps/api/src/bid-placement.ts` calls `place_bid`. Migration `055_enqueue_bid_and_close_broadcast_events.sql` renames the previous function and wraps it to enqueue legacy broadcast work after an accepted result in the same database transaction. The decision function was replaced in `039_place_bid_proxy_engine.sql`; its deadline and soft-close conditions use PostgreSQL `now()`, which represents transaction start time. The active feature calls for a fresh wall-clock decision time after the necessary locks. These are different statements: the code trail illustrates why the correction is planned, not an exhaustive audit of every wrapper or proof of a safe lock protocol. Legacy broadcast work is not the agreed SSE implementation.

## Read a test as evidence

1. Search `packages/db/migrations` for `place_bid` and follow later definitions and grants; an early migration may no longer be the effective function.
2. In `packages/db/tests/place-bid-function.test.js`, find a retry or competing-bid case. Identify setup, actor, input, actual database operation and assertions. Does it assert side effects as well as the returned code?
3. Compare the test with `docs/architecture/bid-transaction.md` and the active feature and historical evidence. A passing test proves its observed scenario in its test environment; it does not prove every possible interleaving or release acceptance.
4. Read `packages/db/tests/tenant-context.test.js`: the commit and rollback cases check that transaction-local context does not leak. The tests begin a transaction, set synthetic context, commit or roll back, and assert empty values afterward on the same client. They are distinct from tests that check whether an actor is authorized, and their existence does not show they ran during this site review.

**Open review:** the active feature calls for a database wall-clock decision time after required locks, deadline comparison and extension from the same time. Existing code and tests do not establish that complete corrected protocol. Coordination with closing, configuration and status transitions needs review before changes.

**Prediction:** if a bid waits past its deadline, does its earlier HTTP arrival suffice? No: the agreed decision-time rule rejects it at or after the applicable deadline. **If a transaction rolls back after an insert?** That insert and the other changes in the transaction do not persist, although external effects would not automatically roll back; this is why delivery is separate through the outbox.

Checked against the working tree on 2026-11-17. Consult `docs/architecture/bid-transaction.md`, `docs/architecture/lot-closing.md` and the active feature and historical evidence for the current contract and gaps.
