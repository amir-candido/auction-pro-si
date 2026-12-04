# 08: Design staggered schedules and closing groups

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

A reviewed schedule and transaction contract covers staggered deadlines, shared groups, soft close and their interactions.

## Proposed tasks

1. Define schedule generation and editing rules.
2. Review lock ordering and close interactions.
3. Identify concurrency and deadline tests.
4. Resolve remaining decisions.

## Acceptance outcome

The contract supports the accepted schedule rules and identifies capacity and protocol verification still needed.

## Blocked by

Reconcile with the existing issue #4 review; no new implementation dependency is assumed.

The [#4 review](../../docs/evidence/004-bid-replay-and-close-selection/combined-review-2026-12-03.md)
is an input, not an approved complete schedule or transaction contract. See the
[tracker reconciliation](../../docs/evidence/cross-cutting/first-release-proposal-reconciliation-2026-12-03.md).
