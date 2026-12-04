# 16: Close due lots reliably

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

The owner chose this as a separate issue with bid submission and soft close. Bidding cannot be
made available until the applicable extension and closing behavior is verified; see the
[shared rollout gate](../13-submit-and-safely-replay-a-bid/README.md).

## Refined proposal: Reliable closing

Blocked by: [Transaction schema and lock graph](../12-review-bid-close-and-revocation-transaction-protocol/README.md) and the bid and extension contracts in [Bid decision and replay](../13-submit-and-safely-replay-a-bid/README.md) and [Soft-close behavior](../15-apply-soft-close-extensions/README.md);
    coordinate delivery with them as needed for a safe rollout. Due lots become sold or passed;
    retries are idempotent and stuck work is visible. Accept when a close observes qualifying
    bids and uses narrow worker privileges. Seam: real bid-versus-close races, worker retries and
    privilege tests.
