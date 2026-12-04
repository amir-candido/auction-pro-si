# 03: Establish application identity and authorization

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#10](https://github.com/amir-candido/auction-pro-si/issues/10). Implementation proposals in this folder remain unpublished.

## Refined proposal: Review identity and authorization design

The owner chose a separate review before the first protected synthetic path. Review identity
mapping, current database permissions, bidder ownership, RLS, runtime-role boundaries and
transaction-local context. Accept when the interfaces, unresolved decisions and allowed and
denied test scenarios are reviewable. Seam: identity and database privilege review, including
connection reuse and context reset; this design does not establish that controls have been tested.

## Refined proposal: Protected synthetic path

Blocked by: reviewed access design and backend authorization.
   Authenticate an identity and enforce current database ownership and permissions on one real
   protected operation. Accept when authorized access succeeds and invalid, inactive and other
   owners are denied; transaction context resets on connection reuse. Seam: API plus disposable
   PostgreSQL, RLS and runtime-role tests.
