# 17: Handle ordinary schedule changes and withdrawal

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

Authorized staff can postpone an open lot or group, or withdraw an open lot, with reasons and visible effects.

## Proposed tasks

1. Implement postponement and withdrawal separately within the reviewed protocol.
2. Update winning counts transactionally.
3. Show audit and bidder-facing changes.
4. Test races.

## Acceptance outcome

Prohibited reopening or shortening is rejected and withdrawal cannot result in an automatic award.

## Blocked by

Proposals 12 and 13. Exceptional interventions remain a separate unresolved design area.
