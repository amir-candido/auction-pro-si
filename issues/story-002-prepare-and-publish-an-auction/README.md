# STORY-002: Prepare and publish an auction

As a staff member, I want to create a draft auction, set terms, buyer charges, deposit requirements, schedule and lots, so that bidders can understand the auction before participating.

**Status:** Story routing established; full outcome and current tracker status require reconciliation.
This folder does not authorize implementation. [First-release story](../../specs/001-first-release/spec.md#actors-and-journeys).

## Existing implementation context

[Publication](../../docs/architecture/frontend-and-api.md#auction-publication), [catalogue](../shared/prepare-sellers-lots-and-catalogue/README.md), [schedules](../shared/configure-and-review-an-auction-schedule/README.md). These records may cover other stories or contain historical status;
check their acceptance criteria, current evidence and applicable decisions before relying on them.

## Reviewed inputs

[Publication spec](../../docs/architecture/frontend-and-api.md#auction-publication), [schedule review](../../docs/architecture/scheduling.md#staggered-schedules-and-soft-close). These are starting points; read the applicable product and architecture
contracts and reconcile open decisions when the slice is selected.

## Tasks and tracker

- [Reconcile and refine the next slice](01-reconcile-and-refine.md).
- [Auction lot direction and proposed slices](02-lot-slice-proposal.md).
- [Delete a saved draft](03-delete-draft.md).
- [Draft auction lots](04-draft-lots.md).
- [Auction bid defaults](05-auction-bid-defaults.md).
- [Auction and lot images proposal](06-auction-images-proposal.md).
- [Shared-auction closing rules first slice](07-closing-rules.md).
- [Accepted closing and scheduling rules](../../docs/architecture/scheduling.md).
- Identify actual GitHub implementation issues, their status and blockers during reconciliation.
  GitHub access was unavailable during this organization; no issue number is implied by the story ID.
- Record agreed acceptance criteria, verification and any additional implementation tasks before
  considering the full story complete. Link evidence and published issues here.

The closing implementation sequence is: (1) enforce whole-auction soft close with bid and close
transactions, audit, a narrow worker and concurrency tests; (2) add whole-auction hard close;
(3) add independent lots with simultaneous and staggered deadlines; (4) add linked groups and
mixed units. Each subsequent slice builds on the relevant earlier behavior and includes bidder
visibility and applicable authorization, transaction and concurrency checks.
