# Historical proposal 13: Submit and safely replay a bid

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../../specs/001-first-release/spec.md) and [handoff](../../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

The bid, soft-close and closing slices must remain safe at every intermediate state. Until the
applicable behavior is present and verified, prevent affected configurations or bidding journeys
from being made available; define the rollout in the reviewed protocol.

The owner chose separate bid, soft-close and closing issues with this shared rollout gate. The
gate applies to each issue; the concrete rollout remains subject to protocol review.

## Refined proposal: Bid decision and replay

Blocked by: [Transaction schema and lock graph](../../../../docs/evidence/009-transaction-schema-lock-graph/historical-proposal/README.md), [Configure and review schedules](../../../shared/configure-and-review-an-auction-schedule/README.md), [Review registration and readiness](../../../shared/review-registration-and-communicate-readiness/README.md) and a reviewed safe rollout for
    extension and closing. An eligible bidder submits a binding bid and replays an uncertain
    result after current access is checked. Accept when eligibility, increments, limits, deadline,
    idempotency and changed-payload conflicts hold atomically. Seam: real PostgreSQL functions,
    API authorization and independent concurrent transactions.
