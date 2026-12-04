# 05: Manage staff roles and audit access decisions

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

Owners can manage staff roles, with current permissions enforced and changes attributable.

## Proposed tasks

1. Implement the role-management journey.
2. Enforce role checks at protected boundaries.
3. Record audit events.
4. Test revocation and denied actions.

## Acceptance outcome

Only owners can change roles and current permissions govern subsequent operations.

## Blocked by

Proposals 3 and 4.
