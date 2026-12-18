# STORY-003: Assign sellers and order lots

As a staff member, I want to associate an auction with one reusable seller record and order lots, so that the seller's auction can be prepared and settled. Lots derive their seller from the auction.

**Status:** Story routing established; full outcome and current tracker status require reconciliation.
This folder does not authorize implementation. [First-release story](../../specs/001-first-release/spec.md#actors-and-journeys).

## Existing implementation context

[Catalogue](../shared/prepare-sellers-lots-and-catalogue/README.md). These records may cover other stories or contain historical status;
check their acceptance criteria, current evidence and applicable decisions before relying on them.

## Reviewed inputs

[Seller settlement](../../docs/architecture/finance.md#seller-settlement). These are starting points; read the applicable product and architecture
contracts and reconcile open decisions when the slice is selected.

## Tasks and tracker

- [Reconcile and refine the next slice](01-reconcile-and-refine.md).
- [Seller management and auction assignment proposal](02-seller-management-proposal.md) - owner-approved direction and breakdown.
- [Create and maintain seller records](03-manage-sellers.md) - [#23](https://github.com/amir-candido/auction-pro-si/issues/23).
- [Select a seller for an auction](04-select-auction-seller.md) - [#24](https://github.com/amir-candido/auction-pro-si/issues/24), blocked by #23.
- Identify actual GitHub implementation issues, their status and blockers during reconciliation.
  GitHub access was unavailable during this organization; no issue number is implied by the story ID.
- Record agreed acceptance criteria, verification and any additional implementation tasks before
  considering the full story complete. Link evidence and published issues here.
