# Bid transaction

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

The accepted auction-row locking direction serializes auction-changing transactions. The complete
lock graph, revocation coordination, all participating writers, detailed protocol and representative
contention evidence remain open. The transaction must keep accepted bids, leader and winning counts,
soft-close effects and required audit/outbox effects consistent. Rejections and rollbacks must not
produce accepted state or extensions. Email is delivered outside the transaction.

Use real concurrent synthetic PostgreSQL transactions to verify lock waits, late bids, concurrent
bidders and limits, revocation ordering, both closing modes, retries, rollback and response loss.

See the [accepted critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.
