# GitHub issue #18: financial corrections review

[GitHub issue #18](https://github.com/amir-candido/auction-pro-si/issues/18) is the tracker for this review. [Historical proposal and related unpublished ideas](../drafts/correct-issued-financial-documents/README.md) provide context; they do not authorize implementation.

The [financial corrections proposal](../../docs/evidence/018-financial-corrections-review/financial-corrections-proposal.md) is revised after independent critique. Its recommendations are not yet accepted or authorized for implementation; the lock graph and database enforcement remain blockers.

Input from the owner-approved [invoice and payment direction](../../docs/evidence/016-invoicing-payment-review/invoicing-payment-proposal.md): a finalized invoice-total correction is a reasoned signed line in the same financial logbook; the bidder sees the original invoice, correction line and revised balance. This review must define its review, finalization, document, notice and reconciliation mechanics.

Cross-issue input from the accepted [settlement proposal](../../docs/evidence/017-seller-settlement-review/seller-settlement-proposal.md): if a buyer-payment follow-up has a foreign key to an allocation, an allocation correction that holds that row and waits for an invoice can deadlock with the invoice-holding follow-up insert. The candidate is a non-key active-flag update using `FOR NO KEY UPDATE`, compatible with the foreign key's key-share lock; validate the actual schema and every writer with real concurrent transactions, or redesign the reference or lock order before implementation.
