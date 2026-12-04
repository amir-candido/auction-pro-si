# 18: Deliver and monitor auction notifications

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

Required auction emails are queued outside business transactions, with failures visible for follow-up.

## Proposed tasks

1. Identify notification triggers and content.
2. Implement delivery and retry.
3. Expose failures to authorized staff.
4. Test delivery failure independently of auction outcomes.

## Acceptance outcome

Failure to send cannot undo a bid, close or withdrawal and is visible for follow-up.

## Blocked by

The relevant triggering journeys in proposals 11 and 16–17. Individual notification types can be delivered with their owning slice if that proves smaller.
