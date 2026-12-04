# 20: Issue and view winner invoices

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Winner invoice

Blocked by: [Reliable closing](../16-close-due-lots-reliably/README.md), applicable [notification delivery](../18-deliver-and-monitor-auction-notifications/README.md), and
    reviewed invoice design from [Invoice and payment workflow review](../19-specify-invoicing-payments-and-corrections/README.md). Finance prepares and issues one invoice per winner after all
    lots are final or withdrawn; the winner can view it. Accept when retained inputs reproduce
    amounts and email failure does not undo issuance. Seam: exact-money calculation, role/ownership
    and notification-failure tests.
