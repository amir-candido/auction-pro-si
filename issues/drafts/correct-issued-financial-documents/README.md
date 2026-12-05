# Historical proposal 23: Correct issued financial documents

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#18](https://github.com/amir-candido/auction-pro-si/issues/18). Implementation proposals in this folder remain unpublished.

## Refined proposal: Financial correction workflow review

The owner chose this as a separate review issue, coordinated with invoice/payment and settlement
reviews; none must be finished before the others can begin.

Blocked by: none to begin; coordinate with
    [Invoice and payment workflow review](../specify-invoicing-payments-and-corrections/README.md) and [Settlement workflow review](../specify-and-manage-seller-settlements/README.md). Define effective dates, original preservation, revised balances and affected
    settlement follow-up. Accept when unresolved mechanics and owner decisions are explicit. Seam:
    worked invoice, payment and settlement correction examples.


The owner chose separate invoice and settlement correction implementation issues following the
coordinated workflow review. Buyer-side changes affecting finalized settlements must surface the
reviewed follow-up; detailed mechanics remain to be decided.

## Refined proposal: Correct issued invoices

Blocked by: the reviewed correction workflow above, [winner invoices](../issue-and-view-winner-invoices/README.md),
and applicable [notification delivery](../deliver-and-monitor-auction-notifications/README.md).
Finance corrects an issued invoice with attributable history. Accept when original documents and
payment history are preserved, revised amounts and applicable settlement follow-up are visible,
and no money moves automatically. Seam: history, authorization, calculation and notification-failure tests.

## Refined proposal: Correct finalized settlements

Blocked by: the reviewed correction workflow above and [finalized settlements](../specify-and-manage-seller-settlements/README.md).
Finance corrects a finalized settlement with attributable history. Accept when the original,
changes, reasons and payment history remain available and no money moves automatically. Seam:
history, authorization, calculations and duplicate-inclusion tests.
