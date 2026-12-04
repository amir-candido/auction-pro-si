# Historical proposal 8: Design staggered schedules and closing groups

**Status:** Owner-confirmed design review; GitHub issue #8 closed as completed. The original folder number was a local proposal identifier. This review does not authorize implementation.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#8](https://github.com/amir-candido/auction-pro-si/issues/8). Implementation proposals in this folder remain unpublished.

The owner chose a separate schedule review coordinated with the transaction review. Neither must
finish before the other starts; relevant schedule interactions must be resolved before the
transaction protocol is approved.

## Refined proposal: Schedule contract

Blocked by: none; use the closed #4 review and coordinate with [Transaction schema and lock graph](../review-bid-close-and-revocation-transaction-protocol/README.md).
   Review staggered deadlines, groups, editing and soft close. Accept when rules, interactions,
   unresolved decisions and proposed concurrency tests are documented for review. Seam: worked
   schedules and transaction scenarios; no capacity claim.

## Review tasks

1. [Map accepted rules and open decisions](../../008-staggered-schedules/01-schedule-contract-review.md), including synthetic
   schedules and transaction interactions; obtain owner decisions where required.
2. Reconcile the resulting contract and concurrency scenarios with issue #9 and record remaining
   blockers and verification limitations. The owner confirmed the review and issue #9 records its
   inputs; the actual protocol, implementation and tests remain outstanding.
