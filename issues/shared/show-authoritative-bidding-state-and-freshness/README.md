# Historical proposal 14: Show authoritative bidding state and freshness

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#12](https://github.com/amir-candido/auction-pro-si/issues/12). Implementation proposals in this folder remain unpublished.

Working follow-up: [authoritative bidding view and SSE freshness](01-freshness-implementation.md).

## Refined proposal: Review SSE freshness protocol

The owner chose a separate design issue before the bidding-view implementation. Review snapshot
and SSE checkpoint behavior, freshness bounds, disconnects, races and recovery. Accept when the
protocol identifies how fresh state is established, when bidding is disabled, remaining decisions
and proposed verification scenarios. Seam: reviewed event/snapshot race and failure schedules;
implementation and proof of bounds require later tests. Coordinate with the bid and snapshot
contracts; no polling or authoritative push state is implied.

## Refined proposal: Fresh bidding view

Blocked by: reviewed SSE freshness protocol and available
    authoritative bid snapshot from [Bid decision and replay](../../story-010-submit-and-recover-a-bid/context/submit-and-safely-replay-a-bid/README.md). Show current and bidder-specific state using SSE refresh
    hints. Accept when races, disconnects and recovery preserve the reviewed freshness guarantee,
    and unconfirmed state disables bidding. Seam: API snapshots and browser/SSE failure and race
    tests. Do not assume periodic polling or authoritative push state.
