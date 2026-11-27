---
sidebar_position: 8
---

# Bids, deadlines and closing

**After this lesson:** you can explain the responsibilities of a bid transaction and why a delayed worker must not allow late bidding. Read [database isolation](./database-isolation.md) first.

## One bid is a decision, not just an insert

Maya bids on the clock. The API authenticates and validates the request, establishes transaction context and calls the database function `place_bid(...)`; `apps/api/src/bid-placement.ts` contains the function call. The contract assigns the database transaction the bid decision, including eligibility, current state, amount, idempotency, relevant state changes, audit and any required outbox rows. It must not send email within the transaction.

An **idempotency key** identifies a request at the specified boundary. If a network retry repeats the same bid, it must not create another accepted bid or repeat side effects. A response replay reports the original decision; it may not describe the current lot after Lee subsequently bids. The planned bidder flow therefore needs a separate authoritative snapshot, with visible stale state and disabled bidding if freshness cannot be established.

## Why concurrency matters

If Maya and Lee bid at the same time, both cannot independently become the final current leader. A lot lock coordinates same-lot decisions. A bidder may also bid concurrently on different lots, so a per-lot lock alone cannot protect an auction-wide winning-lot limit. The contract describes further coordination; the shared lock order and fresh reads require human review. This diagram explains the problem and is not an executable locking recipe.

## Time and the worker

The agreed rule uses the decision time after required locks: at or after the applicable deadline the bid is late; a decision before the deadline may commit later. A qualifying soft-close extension uses that same decision time. The implementation, lock protocol and boundary tests remain open in the active feature and historical evidence; a request arriving before close is not automatically an accepted pre-close decision.

When a lot remains open in storage after its deadline, its display can derive **finalizing**. The bid path must reject late bids even before the close worker records sold or passed. The agreed worker direction processes one lot per transaction, but its detailed selection, permissions, locking and verification remain open. Retry must not create duplicate outcomes.

Continue with [closing and failure recovery](./closing-worker.md) for a code-to-contract comparison and [freshness](./freshness.md) for snapshot recovery.

## Check your understanding

**A request waits on a lock until after the deadline. Is its arrival time enough to accept it?** No. Under the agreed rule the decision time and applicable deadline govern.

**Does an email failure reverse an accepted bid?** It must not. The transaction records an outbox entry; delivery is separate.

Checked against the working tree on 2026-11-17. Read `docs/architecture/bid-transaction.md` section 10, `docs/architecture/lot-closing.md` section 6, `packages/db/tests/place-bid-function.test.js`, `packages/db/tests/lot-closing-functions.test.js` and the active feature and historical evidence. These references have different scopes; neither the contract nor this lesson establishes release acceptance.
