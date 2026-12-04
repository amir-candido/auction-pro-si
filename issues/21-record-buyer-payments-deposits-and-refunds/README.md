# 21: Record buyer payments, deposits and refunds

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: External buyer payment and deposit records

Blocked by: [Invoice and payment workflow review](../19-specify-invoicing-payments-and-corrections/README.md) and applicable invoice
    behavior from [Winner invoice](../20-issue-and-view-winner-invoices/README.md). Finance records external actions and sees balances, credits and follow-up.
    Accept when histories retain corrections and overpayments, and money is not moved automatically.
    Seam: financial histories, access and overpayment tests. Refine deposits without wins separately
    if they can be safely delivered without an invoice.
