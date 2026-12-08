> Historical design evidence: document correction workflows are outside current first-release scope. The first-release spec and current architecture decisions govern scope; retain the payment-record, authorization, settlement integrity and concurrency safeguards described below.

# Winner invoicing and external payments: revised proposal for critique

**Status:** Proposal accepted by the owner for [issue #16](https://github.com/amir-candido/auction-pro-si/issues/16) after critique. The API and database are being rebuilt; existing web screens are synthetic previews. No financial backend or proposed behavior has been implemented or verified. This acceptance does not authorize implementation.

## Context and recommendation

AuctionPro runs timed online auctions for individual businesses, each with a separate provider-operated installation and PostgreSQL database. Bidders register and bid; staff run auctions. Once every lot has a final outcome or is withdrawn, a staff member prepares one invoice per winning bidder. The auction business receives and returns money externally, and staff record those actions. Bidders need an accurate invoice and balance; staff need an understandable history and a practical way to reconcile it with external records.

This proposal covers the invoice and the money logbook. Seller payouts are a first-release requirement, with mechanics reviewed in #17.

Recommend an **immutable issued invoice snapshot and one append-only signed financial-entry ledger** for invoice and deposit accounts. A separately identified deposit account represents recorded money held for a registration; registration proof is not a receipt. Staff explicitly record payments, refunds, deposit actions and reversals. Balances are calculated from entries, and staff reconcile against external sources. Send the invoice email using the approved transactional outbox. This keeps the first implementation small while preserving history and separating AuctionPro records from actual money movement.

The [first-release specification](../../../specs/001-first-release/spec.md), [financial decisions](../../../docs/architecture/decisions.md#invoicing-and-payment-records), [currency and finance decisions](../../../docs/architecture/decisions.md#currency-and-finance), and [staff access review](../011-staff-access-review/initial-access-matrix.md) contain the accepted rules. This document proposes mechanics; the coordinated [seller settlement review #17](https://github.com/amir-candido/auction-pro-si/issues/17) provides the related design. Seller settlement is a first-release requirement.

## Invoice and calculation

A staff member prepares a draft from the bidder's final sold lots and prices. A database constraint enforces one invoice per auction and bidder; reopening a draft returns the existing one. Before issuing, recheck that all auction lots have final outcomes or are withdrawn and that the draft contains the bidder's complete eligible wins. If its contents changed, staff refresh and review it before issuance. Drafts are not visible to bidders and have no payment effect.

Staff review each lot's hammer price and buyer premium, separately described staff-entered tax and other charges, the total, due date, external payment instructions and collection instructions or link. They explicitly issue the invoice. AuctionPro does not determine tax law or rates. First release uses CAD and exact monetary arithmetic: amounts have cent precision, percentages are exact, and each lot's premium is rounded to the nearest cent with half cents away from zero before summing. Preserve the prices, rate, rounding rule, lines and displayed instructions in the issued snapshot; later source changes cannot silently alter it.

For example, two lots sold for CAD 10.05 and CAD 20.05 at a 10% premium yield premiums of CAD 1.01 and CAD 2.01. Adding separately entered CAD 1.50 tax and CAD 2.00 charge gives an issued total of CAD 36.62. This illustrates arithmetic, not tax determination. A CAD 20.00 payment leaves CAD 16.62 due; a second CAD 20.00 payment produces CAD 3.38 credit. Recording a subsequent CAD 3.38 external refund returns the balance to zero. Credit is displayed separately and is not automatically applied or refunded.

Issue the snapshot, attributable audit and one notification intent in a single database transaction. The worker sends after commit. The [approved delivery proposal](../014-notification-delivery-review/notification-delivery-proposal.md) makes failures and uncertain sends visible for staff follow-up; email failure cannot undo issuance and provider acceptance does not prove delivery. The email includes the amount, due date and payment instructions. An authorized staff member can request an audited resend, with a duplicate warning for uncertain prior attempts; the implementation must preserve the approved handling of uncertain sends. The bidder can view the issued invoice in the application. Invoice-specific resend permissions and corrected-invoice notices remain to be decided.

## Financial entries and deposits

Use one append-only `financial_entries` table. Each entry identifies its invoice or deposit account, action, kind, signed amount in cents, actual external date, entry time, actor, optional external reference and, where applicable, a reason and the entry it reverses. An action groups the two entries of a deposit application and carries a stable request key. The precise physical schema is an implementation choice: enforce real foreign keys to invoice and deposit accounts, exactly one account per entry, and valid reversal links rather than relying on an unchecked polymorphic ID. Retain payment method where applicable. Corrections never edit original entries.

| Staff-recorded action | Signed entries |
| --- | --- |
| External invoice payment | Invoice `+amount` |
| External invoice refund | Invoice `-amount` |
| Deposit receipt | Deposit `+amount` |
| Apply held deposit | Deposit `-amount` and invoice `+amount` in one transaction, grouped as one action |
| External deposit return | Deposit `-amount` |
| Reverse a wrong entry | Opposite signed entry on the same account, linked to the exact original and accompanied by a reason |

A correction may reverse a wrong entry and record the correct action, preserving both histories. For a payment recorded against the wrong bidder or invoice, staff perform two separate steps: reverse the exact wrong invoice entry with a reason, then record the actual payment against the correct invoice; link the two actions so the reconciliation view shows them side by side, including if the second step remains outstanding. A reversal corrects an assertion in AuctionPro and does not itself move money. A refund records an external return that has already happened. Link corrections or reversals to the original, preserve its actual date, entry time and actor, and show the history to authorized users. Reverse both lines of a deposit application together in one action; a correction to just one side for a separate reason is a separate linked adjustment.

**Net paid** is the sum of invoice payment, refund, application and related reversal entries; **balance** is the issued total minus net paid. Show `max(balance, 0)` as due and `max(-balance, 0)` as credit. Deposit held is the sum of its entries.

A staff member records a deposit receipt only after confirming an external receipt, with amount, actual date, method or reference where available, entry time and actor. Proof approval alone creates no financial entry. Support partial applications and returns. On application, lock the invoice and deposit, check recorded funds, and write both entries atomically; a return records an externally completed return. Ordinary application or return must not exceed the recorded held balance. Corrections and reversals are exempt from that limit, so staff can record a reasoned repair before an ordinary action when external evidence and recorded funds disagree. This constraint does not claim the application knows the actual bank balance; the owner and finance representative must confirm their reconciliation process.

Use a stable request key per submitted action, tied to the actor/action and payload. A retry returns the original result; reuse with different details conflicts. Retain the key for the life of the invoice or deposit account; for an action involving both, retain it for as long as either account exists. This prevents an ordinary lost-response retry from duplicating entries, but cannot detect two separately keyed recordings of the same transfer. Staff must compare references and external records.

## Access, concurrency and operations

Cognito authenticates separate bidder and staff identities; current database-backed account status and bidder ownership determine access. Active staff may issue invoices and record financial actions. A bidder may read only their own issued invoice, payments, balance and corrections. Apply these boundaries to documents, exports, audit views and alternate endpoints. Protected tables require RLS, narrow grants and transaction-local identity context; runtime roles neither own protected tables nor bypass RLS. Review the eventual schema, foreign keys, policies, function ownership and grants together under the [database contract](../../../docs/architecture/database-and-rls.md). Financial changes and required attributable audit commit together; logs exclude payment evidence, proof contents and private document links.

Serialize invoice payment, refund, reversal and deposit-application actions on the invoice row, rereading current data inside the transaction. A deposit application locks the invoice first and then the deposit account before checking and writing both entries. Deposit-only receipt, return and reversal actions lock the deposit account. Database uniqueness protects the invoice and request key. If a transaction fails, its entries and audit roll back; after a lost response, retrying the same key retrieves the committed result.

For the relevant settlement race, #17 should use the same invoice-row boundary: finalization locks the invoice, rechecks fully paid status and lot eligibility, and writes the settlement atomically. A later refund or reversal waits, then records a finance follow-up for an affected finalized settlement in the same transaction. If the payment change commits first, finalization sees the updated balance. This addresses that race without prescribing a separate settlement lock. #17 still must establish how its final design prevents the same lot entering two finalized settlements and handles a settlement involving multiple invoices; the invoice boundary alone is not evidence for those broader invariants.

Staff manually reconcile against external records. Recommend simple indexed staff views for overdue invoices, credits, payments without an external reference, corrections, deposits still held after auction end including bidders with no wins, and finalized settlements affected by later refunds or corrections. The held-deposit view and its exports or alternate screens are restricted to staff. A missing reference is a follow-up cue, not proof of error. AuctionPro cannot detect an external transfer that was never recorded: staff must compare external records. Passing the due date does not change the sale. Restore procedures must reconcile financial records and potentially sent notices before normal operation resumes; exercise this with #19. Workload is unknown, so measure representative queries before adding summary tables or automation.

## Trade-offs and decisions

A mutable paid total is easy to display but cannot explain corrections. Signed entries and a retained snapshot make history reproducible with modest complexity. A full general ledger or bank integration would add scope without an accepted requirement; these records do not replace the business's accounting system. Automatic deposit application conflicts with the accepted explicit-action rule, and automatic payment capture is excluded. A single ledger does not remove the need for foreign keys, action atomicity or authorization.

Before implementing affected slices:

- The **owner and finance representative** should confirm receipt and discrepancy procedures, remaining refund semantics, the due-date cutoff, and who reconciles external transactions. Decide which payment methods, references and correction reasons the bidder sees, preserving their accepted access to their own payment history.
- The **engineer and operator** must define payload comparison, ledger constraints, authorized resend access, actionable delivery-failure follow-up and recovery checks. Client-specific legal, tax, retention and invoice-number requirements need business advice; this design makes no compliance claim.

These decisions block only the affected implementation or release behavior, not critique of the design. The [draft invoice](../../../issues/shared/issue-and-view-winner-invoices/README.md) and [payment and deposit proposals](../../../issues/shared/record-buyer-payments-deposits-and-refunds/README.md) remain unpublished.

## Verification and review

When foundations exist, use synthetic data and a disposable PostgreSQL database. Test the worked rounding example, retained snapshots, draft review and one-invoice constraint; payment, overpayment, refund, exact-entry reversal and linked wrong-invoice correction, including an outstanding second step; partial deposit receipt, application and return; paired application reversal and reasoned repair beyond recorded held funds; and the staff-only no-win held-deposit view and exports. Verify proof approval creates no financial entry and demonstrate staff reconciliation. Test lost-response retry, changed-payload conflict, retained keys, atomic paired deposit entries and rollback. Exercise bidder ownership, inactive staff, direct privileges, RLS, reused transaction context and redacted audit and exports. Verify issue/audit/outbox atomicity and actionable email failure, including an audited resend of an uncertain attempt.

Use real concurrent transactions for duplicate submission, competing deposit applications and the payment-change versus settlement-finalization race. Separately test #17's duplicate-lot and multi-invoice guarantees. Exercise restore/reconciliation and notification recovery before release. These are proposed tests, not results; deployed AWS verification remains user-operated by default.

The next reviewer should challenge whether the ledger and correction links explain actual financial history, whether its constraints prevent inconsistent paired deposit actions, and whether the proposed invoice-row boundary works with #17's eventual settlement model. The owner and finance representative should assess whether manual queues and reconciliation fit their operations.

## Critique reconciliation

The critique's single signed ledger, exact-entry reversal, fixed invoice-then-deposit order, actionable manual views and audited resend are incorporated. The owner approved the direction and decided paired application reversal, two linked wrong-invoice steps, the repair exemption and request-key retention. Seller settlement remains a first-release requirement. The invoice-row lock addresses the stated paid-status race; it does not by itself demonstrate duplicate-lot prevention or safe ordering for a settlement spanning multiple invoices. The approved notification design also requires uncertain sends to be handled deliberately, with a duplicate warning. The direction is approved; implementation and verification remain open.
