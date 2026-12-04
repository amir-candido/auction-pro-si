# 13: Submit and safely replay a bid

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

An eligible bidder can submit a binding bid and safely recover an uncertain response.

## Proposed tasks

1. Implement the reviewed transaction and bid confirmation.
2. Retain request identity and result.
3. Reauthorize replay.
4. Test eligibility, increments, limits, concurrency and changed-payload conflicts.

## Acceptance outcome

Accepted and rejected decisions satisfy the transaction contract, and retries do not repeat side effects.

## Blocked by

Proposals 9, 11 and 12.
