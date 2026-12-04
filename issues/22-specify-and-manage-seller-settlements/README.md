# 22: Specify and manage seller settlements

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#17](https://github.com/amir-candido/auction-pro-si/issues/17). Implementation proposals in this folder remain unpublished.

## Refined proposal: Settlement workflow review

The owner chose this as a separate review issue, coordinated with the invoice/payment and
correction reviews; none must be finished before the others can begin.

Blocked by: none to begin; coordinate with [Invoice and payment workflow review](../19-specify-invoicing-payments-and-corrections/README.md) and [Staff access and audit matrix](../04-review-staff-roles-audit-and-field-access/README.md).
    Resolve eligibility, commission, adjustments, payment recording and reconciliation. Accept when
    open decisions and proposed calculation, duplicate-inclusion and access seams are recorded.
    Seam: worked examples and review of original and corrected statements.


## Refined proposal: Prepare and finalize settlements

Blocked by: reviewed [Settlement workflow review](../22-specify-and-manage-seller-settlements/README.md) and eligible paid invoice
    evidence from [Winner invoice](../20-issue-and-view-winner-invoices/README.md) and [invoice-related buyer payments](../21-record-buyer-payments-deposits-and-refunds/README.md). Finance finalizes statements for eligible lots.
    Accept when amounts are reproducible and a lot cannot appear in multiple finalized
    settlements outside the reviewed correction process. Seam: exact-money, concurrent inclusion,
    role and history tests.

## Refined proposal: Record external seller payments

The owner chose a separate issue for finance to record external payments against finalized
settlements with attributable history. Blocked by the reviewed settlement workflow and finalized
settlement capability above. Accept when authorized records reflect external actions without moving
money automatically. Seam: role, payment-history and settlement association tests.
