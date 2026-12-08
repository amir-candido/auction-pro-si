# STORY-011: Follow bidding and extensions

As a bidder, I want to see current leading status, outbid information and deadline extensions, so that I can respond before the effective close. Other bidders' names and contact details remain private.

**Status:** Story routing established; full outcome and current tracker status require reconciliation.
This folder does not authorize implementation. [First-release story](../../specs/001-first-release/spec.md#actors-and-journeys).

## Existing implementation context

[Bidding view and freshness](../shared/show-authoritative-bidding-state-and-freshness/README.md), [soft close](../shared/apply-soft-close-extensions/README.md). These records may cover other stories or contain historical status;
check their acceptance criteria, current evidence and applicable decisions before relying on them.

## Reviewed inputs

[Freshness](../../docs/evidence/012-freshness-review/freshness-review.md), [schedule review](../../docs/architecture/Architecture.md#staggered-schedules-and-soft-close). These are starting points; read the applicable product and architecture
contracts and reconcile open decisions when the slice is selected.

## Tasks and tracker

- [Reconcile and refine the next slice](01-reconcile-and-refine.md).
- Identify actual GitHub implementation issues, their status and blockers during reconciliation.
  GitHub access was unavailable during this organization; no issue number is implied by the story ID.
- Record agreed acceptance criteria, verification and any additional implementation tasks before
  considering the full story complete. Link evidence and published issues here.
