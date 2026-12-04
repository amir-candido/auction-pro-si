# 16: Close due lots reliably

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

Due lots become sold or passed, with safe worker retries and visible failures.

## Proposed tasks

1. Implement narrow worker selection and closing.
2. Record outcomes transactionally.
3. Test bid-versus-close races and retry.
4. Expose stuck work.

## Acceptance outcome

Closing is idempotent and correctly observes qualifying committed bids.

## Blocked by

Proposals 12, 13 and 15.
