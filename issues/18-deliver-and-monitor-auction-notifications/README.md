# 18: Deliver and monitor auction notifications

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Auction notification delivery

Blocked by: the relevant triggering journey and a
    reviewed delivery contract; notification types may accompany their owning slice. Accept when
    failure is visible and cannot undo bid, close or withdrawal. Seam: transactional effects and
    worker tests with simulated delivery failure; no email inside business transactions.
