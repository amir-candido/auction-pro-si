# 09: Configure and review an auction schedule

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Configure and review schedules

Blocked by: [Prepare catalogue](../07-prepare-sellers-lots-and-catalogue/README.md), accepted applicable design from [Schedule contract](../08-design-staggered-schedules-and-closing-groups/README.md) and [Transaction schema and lock graph](../12-review-bid-close-and-revocation-transaction-protocol/README.md).
   Staff configure valid staggered lots, groups and soft-close settings before bidding. Accept when
   the published schedule is reviewable and prohibited changes fail. Seam: API and database tests
   for representative schedules and lifecycle boundaries.
