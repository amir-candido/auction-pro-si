# 10: Register a bidder with accepted terms

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

A bidder can accept versioned terms and submit a registration, including proof only when required.

## Proposed tasks

1. Implement registration and terms acceptance.
2. Enforce registration deadlines and ownership.
3. Validate and privately store synthetic proof.
4. Audit protected access.

## Acceptance outcome

A bidder can submit their own registration and cannot submit or read another bidder’s proof.

## Blocked by

Proposals 3, 4 and 6; proof-storage and access details require security review.
