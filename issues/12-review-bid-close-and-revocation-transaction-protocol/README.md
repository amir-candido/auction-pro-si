# 12: Review bid, close and revocation transaction protocol

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

A reviewed schema, interface and lock graph covers bid decisions, replay, revocation, withdrawal and closing interactions.

## Proposed tasks

1. Reconcile the existing replay and closing-worker reviews.
2. Specify locks and decision time.
3. Design concurrency tests.
4. Identify capacity verification.

## Acceptance outcome

The protocol resolves the relevant safety questions or records explicit blockers before implementation.

## Blocked by

Proposal 8 and reconciliation with issue #4. The handoff identifies this as a candidate, subject to owner direction.

The closed [issue #4](https://github.com/amir-candido/auction-pro-si/issues/4) produced inputs,
not the complete protocol. Schedule and lock-graph design may need iteration; whether all of
proposal 8 must precede this review remains to be decided during refinement. See the
[reconciliation](../../docs/evidence/cross-cutting/first-release-proposal-reconciliation-2026-12-03.md).
