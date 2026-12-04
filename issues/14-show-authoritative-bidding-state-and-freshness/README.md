# 14: Show authoritative bidding state and freshness

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Fresh bidding view

Blocked by: reviewed SSE freshness protocol and available
    authoritative bid snapshot from [Bid decision and replay](../13-submit-and-safely-replay-a-bid/README.md). Show current and bidder-specific state using SSE refresh
    hints. Accept when races, disconnects and recovery preserve the reviewed freshness guarantee,
    and unconfirmed state disables bidding. Seam: API snapshots and browser/SSE failure and race
    tests. Do not assume periodic polling or authoritative push state.
