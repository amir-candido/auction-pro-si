# 15: Apply soft-close extensions

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

The owner chose this as a separate issue with bid submission and closing. Bidding cannot be made
available until the applicable extension and closing behavior is verified; see the
[shared rollout gate](../13-submit-and-safely-replay-a-bid/README.md).

## Refined proposal: Soft-close behavior

Blocked by: [Transaction schema and lock graph](../12-review-bid-close-and-revocation-transaction-protocol/README.md), [Configure and review schedules](../09-configure-and-review-an-auction-schedule/README.md) and the bid transaction interface in [Bid decision and replay](../13-submit-and-safely-replay-a-bid/README.md).
    Accept when qualifying accepted bids extend the correct lot or group under its cap and rejected
    bids do not extend. Seam: database transactions with concurrent bids and deadline boundaries.
