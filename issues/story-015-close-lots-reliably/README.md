# STORY-015: Close lots reliably

As a bidder and staff member, I want due lots to reach a reliable sold or passed outcome, so that winners and later financial work reflect the auction result.

**Status:** Story routing established; full outcome and current tracker status require reconciliation.
This folder does not authorize implementation. [First-release story](../../specs/001-first-release/spec.md#actors-and-journeys).

## Existing implementation context

[Close due lots](context/close-due-lots-reliably/README.md). These records may cover other stories or contain historical status;
check their acceptance criteria, current evidence and applicable decisions before relying on them.

## Reviewed inputs

[Closing-worker review](../../docs/evidence/004-bid-replay-and-close-selection/closing-worker-review-2026-12-03.md), [transaction review](../../docs/evidence/009-transaction-schema-lock-graph/interface-privilege-review.md). These are starting points; read the applicable product and architecture
contracts and reconcile open decisions when the slice is selected.

## Tasks and tracker

- [Reconcile and refine the next slice](01-reconcile-and-refine.md).
- Identify actual GitHub implementation issues, their status and blockers during reconciliation.
  GitHub access was unavailable during this organization; no issue number is implied by the story ID.
- Record agreed acceptance criteria, verification and any additional implementation tasks before
  considering the full story complete. Link evidence and published issues here.
