# 15: Apply soft-close extensions

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

Qualifying accepted bids extend the correct lot or group within the configured cap.

## Proposed tasks

1. Implement extension within the bid transaction.
2. Expose the effective deadline.
3. Test both modes, caps and concurrent bids.
4. Verify rejected bids do not extend.

## Acceptance outcome

Extension behavior matches the published rules and remains safe under concurrency.

## Blocked by

Proposals 9, 12 and 13.
