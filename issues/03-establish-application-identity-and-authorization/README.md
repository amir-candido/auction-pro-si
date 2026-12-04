# 03: Establish application identity and authorization

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Protected synthetic path

Blocked by: reviewed access design and backend authorization.
   Authenticate an identity and enforce current database ownership and permissions on one real
   protected operation. Accept when authorized access succeeds and invalid, inactive and other
   owners are denied; transaction context resets on connection reuse. Seam: API plus disposable
   PostgreSQL, RLS and runtime-role tests.
