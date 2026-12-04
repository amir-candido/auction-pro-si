# 14: Show authoritative bidding state and freshness

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

A bidder sees current state, their history and readiness, with SSE refresh hints and bidding disabled when freshness cannot be established.

## Proposed tasks

1. Review the open freshness protocol and bounds.
2. Implement snapshots and hints.
3. Expose current and next bids, deadline and bidder-specific state.
4. Test races and recovery.

## Acceptance outcome

The reviewed freshness guarantees are demonstrated and stale or unconfirmed state cannot be used to submit a bid.

## Blocked by

Proposal 13 and review of the currently open SSE protocol.
