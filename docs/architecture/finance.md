# Finance

**Reconciliation in progress:** The owner agreed that a later win in the same auction can receive
a separate invoice after an earlier invoice has been issued. Issued invoices and payment history
remain intact. References below to one invoice per bidder and auction or a permanently complete
auction sale set require revision before implementation. Auction-level seller association also
supersedes per-lot seller assignment; see the [lot direction](../../issues/story-002-prepare-and-publish-an-auction/02-lot-slice-proposal.md).

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

#### Invoicing and external payment records

The owner accepted the issue #16 financial design direction, with implementation and verification
outstanding. Document-correction workflows in the historical proposal are outside current
first-release scope; the product spec governs scope. Auction businesses collect and return money
externally, and staff record those actions. Proof approval is not a financial receipt and there is
no automatic payment capture or deposit application.

After every lot is final or withdrawn, staff prepare one draft invoice per winning bidder and
auction. Before issue, recheck the complete eligible wins and require staff to refresh and review
changed contents. Drafts are private to staff and have no payment effect. Staff review and issue an
immutable snapshot of lot prices, buyer premium, separately entered tax and charges, total, due date
and external payment instructions. Use CAD and exact cent arithmetic; calculate each lot's premium
with half cents rounded away from zero before summing. AuctionPro does not determine tax rates.
Issue, attributable audit and notification intent commit together; delivery failure cannot undo it.

The proposed append-only financial logbook records signed invoice and deposit entries with real
account references, action, amount, external date, entry time, actor, applicable method/reference,
and linked reasoned reversals. Payments and deposits add; refunds and returns subtract. Applying a
deposit writes a deposit debit and invoice credit atomically under one action. Reverse both sides
of an application together. A wrong-invoice payment is reversed and recorded on the correct invoice
as two linked steps. A reversal corrects a record; it does not move money. Retain originals and audit.
Calculate invoice balance from the issued total and signed entries, showing due and credit
separately; calculate held deposits from their entries. Staff reconcile against external records.

Ordinary deposit application and return cannot exceed recorded held funds; reasoned corrections
and reversals are exempt so staff can repair discrepancies. Use an actor/action-scoped request key:
same payload returns the original result, changed payload conflicts, and the key remains for the
life of the affected invoice or deposit account, or both where applicable. Separately keyed entries
can still duplicate an external transfer, so staff must reconcile references.

The proposed transaction order locks invoice before deposit for an application; invoice actions
serialize on the invoice, and deposit-only actions on the deposit. Settlement finalization locks
the invoice and rechecks payment; a later refund or reversal records follow-up for an affected
finalized settlement in the same transaction. That boundary alone does not prove duplicate-lot
prevention or safe multi-invoice settlement ordering. Active staff manage financial actions; bidders
see only their own issued invoices and permitted history. Preserve RLS, narrow grants, attributable
audit and safe logs across documents, exports and alternate endpoints.

Owner and finance review remains for external reconciliation, refund and due-date semantics,
bidder-visible payment details and client-specific legal, tax, retention and invoice-number needs.
Test rounding, snapshots, invoice uniqueness, paired entries and reversals, request retries and
conflicts, ownership and RLS, transaction rollback, competing deposit actions and payment versus
settlement finalization with synthetic data. Verify notification and recovery behavior separately;
the review ran no financial implementation tests.

#### Seller settlement

Each auction has one seller, inherited by its lots; a seller can have multiple auctions with
different seller-specific terms. Earlier per-lot or multi-seller assignment language is superseded.
The treatment of existing published auctions without sellers and post-publication seller assignment
is recorded in the [seller proposal](../../issues/story-003-assign-sellers-and-order-lots/02-seller-management-proposal.md).
The financial transaction and snapshot contracts still require detailed reconciliation and verification.

The owner accepted the issue #17 design direction with open decisions and verification blockers;
it is not implemented or verified. Document-correction workflows in its historical proposal are
outside current first-release scope. Staff manually select a seller's eligible sold lots whose
buyer invoices are fully paid and which are not already in a finalized settlement. Unpaid lots
remain for a later settlement. Treating zero amount due, including an overpaid invoice, as fully
paid remains a finance decision. Drafts do not reserve lots or move money.

Staff review proceeds, the agreed seller commission rate, described adjustments and separately
entered taxes before finalizing. Use exact CAD cents and rates, rounding each lot's commission
half cents away from zero before summing. The proposed server review persists its reviewer, time,
draft revision and displayed input facts or versioned fingerprint. Finalization names that exact
review, locks and rereads the inputs and rejects any stale revision or changed facts; an edit
waiting behind finalization rechecks status. A negative total blocks review and finalization and
leaves the draft editable until its business workflow is decided.

Finalization atomically records audit, an immutable snapshot and allocations with a uniqueness
constraint preventing a lot being finalized twice. Snapshot the seller and auction, lots, prices,
invoice eligibility facts, commission agreement and rate, currency, calculation and rounding version,
ordered tax and adjustment details, total, selected review, actor and time. Staff download and
deliver the statement externally. Regeneration uses retained facts rather than current master data
and reproduces financial content, not necessarily identical bytes; legal fields and artifact
retention remain open. Download failure does not undo finalization.

Staff record external seller payments only after they occur, with date, method, amount, actor and
available reference. Show multiple payments, amount owed and overpayment separately, with no
automatic recovery. The proposed signed settlement logbook distinguishes external returns from
recording reversals and links corrections to a stable external-payment action. Require attributable
reasons and retain the original history; do not present a recording correction as a new transfer.
The proposal's idempotency key is scoped to settlement and action, binds the originating actor and
canonical payload, and is retained for the settlement's life. Reauthorize retries, return the
stored result only for the same actor and payload, and reconcile separately keyed transfers manually.
The logbook extension, overpayment handling and correction mechanics still require review.

The candidate READ COMMITTED finalization order is draft → stable seller/auction commission
agreement pointer → buyer invoices in ascending ID → selected lots in ascending ID. A rate writer
locks the same stable pointer before installing a new version. Protect and recheck reviewed facts
through commit; sale price and seller assignment cannot be assumed immutable without an enforced
contract. A buyer payment change that commits first is seen by finalization; if finalization wins,
the later change opens a staff finance follow-up without silently changing the snapshot. A proposed
follow-up reference through invoice and finalized allocation avoids a specific settlement-row
foreign-key deadlock only if the actual foreign keys and lock modes prove compatible. Review all
writers, allocation updates and implicit locks with the auction protocol before implementation.

Active staff manage settlements; sellers have no portal. Audit draft, review, finalization, payment,
statement access and follow-up actions with current authorization. Confirm statement requirements,
commission precision, negative totals, overpayments, reconciliation responsibilities and any
separation of duties with the owner and finance representative. Use synthetic real-transaction
tests for stale reviews, overlapping lots, rate and sale changes, multi-invoice lock ordering,
payment/finalization races, foreign-key waits, retries, authorization, rollback and reproducible
financial content. Restore and external-payment reconciliation require a separate exercise.


