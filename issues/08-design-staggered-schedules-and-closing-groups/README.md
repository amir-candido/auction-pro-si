# 08: Design staggered schedules and closing groups

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#8](https://github.com/amir-candido/auction-pro-si/issues/8). Implementation proposals in this folder remain unpublished.

The owner chose a separate schedule review coordinated with the transaction review. Neither must
finish before the other starts; relevant schedule interactions must be resolved before the
transaction protocol is approved.

## Refined proposal: Schedule contract

Blocked by: none; use the closed #4 review and coordinate with [Transaction schema and lock graph](../12-review-bid-close-and-revocation-transaction-protocol/README.md).
   Review staggered deadlines, groups, editing and soft close. Accept when rules, interactions,
   unresolved decisions and proposed concurrency tests are documented for review. Seam: worked
   schedules and transaction scenarios; no capacity claim.
