# Historical proposal 12: Review bid, close and revocation transaction protocol

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../../specs/001-first-release/spec.md) and [handoff](../../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#9](https://github.com/amir-candido/auction-pro-si/issues/9). Implementation proposals in this folder remain unpublished.

The owner chose this as a separate review coordinated with schedule design. Neither review blocks
the other's start; the relevant schedule interactions must be resolved before protocol approval.

## Refined proposal: Transaction schema and lock graph

Blocked by: none to begin; an accepted schedule
   contract from [Schedule contract](../../008-staggered-schedules/historical-proposal/README.md) and resolution of interacting access decisions gate final protocol approval.
   Review schema, interfaces, all relevant explicit and implicit locks, RLS, grants and worker
   boundaries using the #4 findings. Accept when unsafe schedules are resolved or recorded as
   blockers and synthetic concurrency and capacity checks are specified. Seam: schema/privilege
   review and forced independent-transaction schedules. Coordinate iteratively with the
   [schedule contract](../../008-staggered-schedules/historical-proposal/README.md).
