---
sidebar_position: 10
---

# Closing one lot and recovering from failure

**Outcome:** distinguish the current worker's code from the agreed operating model and explain why a failure needs to be visible. Read [bids, deadlines and closing](./bids-and-closing.md) first.

The clock reaches its effective deadline with Maya leading. The table is still open. The product rule requires late clock bids to fail even if no worker has run yet. Until an outcome is recorded, an open stored clock can display **finalizing**. A sold outcome requires an appropriate accepted leading bid; without one, an eligible due lot can be passed. The table may continue accepting eligible bids before its own deadline while the auction is `closing`.

## From candidate to durable outcome

**Agreed direction:** a bounded worker run discovers candidates, then processes each lot in its own transaction. Discovery is not a reservation or proof that a lot is still due: deadlines and status must be checked again under the reviewed coordination protocol. Each successful transaction commits the outcome, applicable count and readiness changes, audit and notification outbox work together. A retry must be harmless. Failure of one lot should not prevent progress on others, and repeated failures and oldest backlog age must be visible.

```text
candidate discovery → lock and recheck → outcome + audit + outbox → commit
                                ↘ failure → rollback → later retry and visible backlog
```

These arrows describe responsibilities, not an approved lock order. The selection interface, permissions, coordination with bids and staff changes, shutdown and deadline handling remain under review. A notification worker sends separately; delivery failure cannot reverse the outcome.

## Compare with existing code

**Implemented:** `apps/api/src/close-worker.ts` calls `close_due_lots` once per invocation and reports a summary. Migration `046_close_due_lots_overdue_open_count.sql` defines a batch function that iterates due lots with exception handling. The contract explicitly says exception handling inside one transaction does not independently commit each lot. Existing batch behavior therefore must not be presented as the agreed one-lot-per-transaction implementation. The current handler and legacy wakeups do not prove a reviewed non-Lambda scheduler or SSE delivery.

Read the stubbed success test in `apps/api/tests/close-worker.test.ts`: it asserts one SQL call with a limit and request ID and checks summary logs. It does not execute PostgreSQL or demonstrate independent commits, scheduled operation or bid/close concurrency. Database tests in `packages/db/tests/lot-closing-functions.test.js` provide different evidence; check the active feature and historical evidence for recorded runs and remaining work.

**Check:** if a later candidate fails, does an exception block alone prove earlier candidates committed? No. Commit boundaries determine that. **If the email worker is down, should the lot return to open?** No; its committed outcome remains, and the delivery backlog needs attention.

Checked against the working tree, `docs/architecture/lot-closing.md` section 6 and the active feature and historical evidence on 2026-11-17. Human correctness review and release acceptance remain open.
