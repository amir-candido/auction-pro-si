# 17: Handle ordinary schedule changes and withdrawal

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Postpone and withdraw

Blocked by: [Transaction schema and lock graph](../12-review-bid-close-and-revocation-transaction-protocol/README.md), [Configure and review schedules](../09-configure-and-review-an-auction-schedule/README.md), [Bid decision and replay](../13-submit-and-safely-replay-a-bid/README.md) and applicable [closing integration](../16-close-due-lots-reliably/README.md). Staff postpone open lots/groups or withdraw lots with reasons and audit; withdrawal updates
    winning counts transactionally. Accept when shortening/reopening is denied and withdrawal
    cannot award the lot. Seam: database race, authorization, audit and count tests. Split the two
    journeys if the reviewed protocol permits independent safe delivery.
