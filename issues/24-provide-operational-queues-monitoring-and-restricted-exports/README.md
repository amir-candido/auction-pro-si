# 24: Provide operational queues, monitoring and restricted exports

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

Authorized staff and provider support can see appropriate work queues and operational failures without unnecessary private data.

## Proposed tasks

1. Define role-specific views and exports.
2. Instrument the specified critical paths.
3. Surface failures and backlog.
4. Test redaction and alternate access paths.

## Acceptance outcome

Relevant failures are actionable and support views exclude bidder names and contact details.

## Blocked by

Proposal 4 and the capabilities each queue or metric observes. Split by operational journey as those capabilities are built.
