# 03: Establish application identity and authorization

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

A protected synthetic application path authenticates a user and enforces current database permissions and ownership.

## Proposed tasks

1. Review identity and role boundaries.
2. Implement the smallest protected operation.
3. Verify denied access, RLS and transaction-context reset.
4. Document the testing seam.

## Acceptance outcome

Authorized access succeeds and invalid, inactive and unauthorized identities fail safely.

## Blocked by

Reviewed access design and authorization to begin the backend rebuild.
