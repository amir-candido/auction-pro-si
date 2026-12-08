# Historical proposal 21: Record buyer payments, deposits and refunds

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

The owner chose separate issues for invoice-related buyer payments and deposits held for bidders
without wins. The reviewed financial workflow must define the exact boundaries.

## Refined proposal: Record invoice-related buyer payments

Blocked by: reviewed [invoice and payment workflow](../../../docs/evidence/016-invoicing-payment-review/historical-proposal/README.md)
and applicable [invoice behavior](../issue-and-view-winner-invoices/README.md). Finance records
external actions and sees balances, credits and follow-up. Accept when histories retain corrections
and overpayments and money is not moved automatically. Seam: financial history, access and
overpayment tests.

## Refined proposal: Track deposits held without wins

Blocked by: the applicable reviewed [invoice and payment workflow](../../../docs/evidence/016-invoicing-payment-review/historical-proposal/README.md)
and availability of the registration and auction outcome information the workflow needs. Finance
can identify deposits held for bidders without wins and record applicable external actions. Accept
when the history is attributable and no deposit is automatically applied or returned. Seam:
financial history, authorization and no-win outcome tests. Invoice issuance is not an assumed blocker.
