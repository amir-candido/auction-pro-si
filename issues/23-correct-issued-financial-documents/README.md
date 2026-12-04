# 23: Correct issued financial documents

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Financial correction workflow review

Blocked by: none to begin; coordinate with
    [Invoice and payment workflow review](../19-specify-invoicing-payments-and-corrections/README.md) and [Settlement workflow review](../22-specify-and-manage-seller-settlements/README.md). Define effective dates, original preservation, revised balances and affected
    settlement follow-up. Accept when unresolved mechanics and owner decisions are explicit. Seam:
    worked invoice, payment and settlement correction examples.


## Refined proposal: Correct financial documents

Blocked by: reviewed [Financial correction workflow review](../23-correct-issued-financial-documents/README.md) and the document workflows
    being corrected in [Winner invoice](../20-issue-and-view-winner-invoices/README.md) and [Prepare and finalize settlements](../22-specify-and-manage-seller-settlements/README.md); notification support from [Auction notification delivery](../18-deliver-and-monitor-auction-notifications/README.md) where applicable. Finance records
    attributable corrections preserving originals and payment history. Accept when revised amounts
    and settlement follow-up are visible and no money moves automatically. Seam: history,
    authorization, calculations and notification-failure tests. Split invoice and settlement
    corrections if independently implementable under the approved workflow.
