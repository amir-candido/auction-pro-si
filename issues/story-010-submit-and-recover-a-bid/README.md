# STORY-010: Submit and recover a bid

As a bidder, I want to confirm and submit a bid, see an understandable decision and safely recover an uncertain result, so that retries do not accidentally create another bid. Accepted bids are binding; ordinary bidder actions can raise but not reduce a proxy maximum or retract a bid.

**Status:** Story routing established; full outcome and current tracker status require reconciliation.
This folder does not authorize implementation. [First-release story](../../specs/001-first-release/spec.md#actors-and-journeys).

## Existing implementation context

[Bid decision and replay](context/submit-and-safely-replay-a-bid/README.md). These records may cover other stories or contain historical status;
check their acceptance criteria, current evidence and applicable decisions before relying on them.

## Reviewed inputs

[Bid replay](../../docs/evidence/004-bid-replay-and-close-selection/bid-replay-review-2026-12-03.md), [transaction review](../../docs/evidence/009-transaction-schema-lock-graph/interface-privilege-review.md), [freshness](../../docs/evidence/012-freshness-review/freshness-review.md). These are starting points; read the applicable product and architecture
contracts and reconcile open decisions when the slice is selected.

## Tasks and tracker

- [Reconcile and refine the next slice](01-reconcile-and-refine.md).
- Identify actual GitHub implementation issues, their status and blockers during reconciliation.
  GitHub access was unavailable during this organization; no issue number is implied by the story ID.
- Record agreed acceptance criteria, verification and any additional implementation tasks before
  considering the full story complete. Link evidence and published issues here.
