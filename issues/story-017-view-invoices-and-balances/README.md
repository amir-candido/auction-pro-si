# STORY-017: View invoices and balances

As a winner, I want to see my issued invoice, payments, balance and any credit or refund, so that I know what remains due. Issuance notifies me by email but does not collect payment.

**Status:** Story routing established; full outcome and current tracker status require reconciliation.
This folder does not authorize implementation. [First-release story](../../specs/001-first-release/spec.md#actors-and-journeys).

## Existing implementation context

[Invoices](../shared/issue-and-view-winner-invoices/README.md), [payments](../shared/record-buyer-payments-deposits-and-refunds/README.md). These records may cover other stories or contain historical status;
check their acceptance criteria, current evidence and applicable decisions before relying on them.

## Reviewed inputs

[Invoicing and payment](../../docs/architecture/finance.md#invoicing-and-external-payment-records), [notifications](../../docs/architecture/notifications.md#email-and-notification-delivery). These are starting points; read the applicable product and architecture
contracts and reconcile open decisions when the slice is selected.

## Tasks and tracker

- [Reconcile and refine the next slice](01-reconcile-and-refine.md).
- Identify actual GitHub implementation issues, their status and blockers during reconciliation.
  GitHub access was unavailable during this organization; no issue number is implied by the story ID.
- Record agreed acceptance criteria, verification and any additional implementation tasks before
  considering the full story complete. Link evidence and published issues here.
