# Auction lots: direction and proposed slices v0.1

**Status:** Owner decisions recorded; slice breakdown and detailed contracts need review. No
implementation or verification is claimed. GitHub issue status remains unconfirmed because the
tracker was unreachable.

**Update, 2026-12-15:** After previously rejecting the association, the owner reaffirmed one seller
per auction. Lots derive their seller from the auction; staff do not assign sellers per lot. One
seller may have multiple auctions with different seller-specific settings. Reconcile the seller and
settlement requirements and define the settings before implementing those workflows.

The separate auction-details slice adds optional description, closing time, collection location
and collection instructions to the staff and public publication interfaces. Synthetic local tests
and builds pass; the closing time is not yet enforced by a bid or closing engine, and no browser or
deployed verification is claimed. Lot addition and removal remain unimplemented.

## Outcome

Staff prepare an auction's catalogue with Cloudscape screens. They can add and remove lots,
including after publication. A lot has a title, description, opening bid and bid increment;
its seller comes from the auction, and its deadline follows the auction's selected
[closing rules](../../docs/architecture/scheduling.md).

## Owner decisions

- Associate the seller with the auction rather than directly with each lot. Reconcile the existing
  multiple-seller and settlement designs with this change.
- Use the accepted auction-wide or independent closing units and schedules.
- Removing a lot removes it from the active catalogue and preserves its bid, outcome and audit
  history. Removing an open lot with bids follows withdrawal: end bidding, release the leading
  position and notify affected bidders.
- A later win after an invoice has been issued may be invoiced separately. Preserve the issued
  invoice and its payment history.

Seller and settlement contracts still need reconciliation with the seller and invoice decisions.

## Proposed review sequence

1. **Reconcile seller and settlement contracts.** Define seller association and its effects on
   sales and settlements. Review transaction, authorization and audit boundaries.
2. **Prepare auction lots.** Staff configure closing rules and add and view lots in draft or
   published auctions through Cloudscape. Newly added lots inherit the auction's seller and acquire
   a valid closing unit and deadline before bidder visibility. Demonstrate persistence,
   active-staff authorization and attributable audit with synthetic data.
3. **Remove auction lots.** Staff remove a lot from the active catalogue while history remains
   available. Open lots with bids use the reviewed withdrawal and notification behavior. This
   requires the relevant bid, withdrawal and notification capabilities for a complete demonstration.

The sequence is a proposal, not an approved implementation breakdown. Confirm genuine dependencies
and split or combine work as needed. Existing configuration does not enforce bidding or closing.

## Contract reconciliation in progress

The existing financial contract issues one invoice per winner and auction after the complete sale
set is final. The owner selected a separate invoice for later wins, so this cardinality and the
definition of the invoiced sale set require revision before financial implementation. Preserve
issued documents and payment history. Similarly, seller changes must preserve the seller frozen on
a completed sale. The conditions for changing an auction's seller are not yet specified.

The existing transaction direction serializes auction-changing operations on the auction row.
Addition, removal, deadline changes, bid decisions, close and invoice issuance must coordinate on
the reviewed protocol and recheck state after locking. A row lock coordinates conflicting writers
until transaction end; it does not itself supply the application rules or prove the full lock graph.
See [PostgreSQL row-level locks](https://www.postgresql.org/docs/16/explicit-locking.html#LOCKING-ROWS).
The actual SQL, privileges, close behavior, and concurrent ordering remain to be reviewed and tested.

## Verification seams

Use the staff-facing API and Cloudscape journey for observable behavior, plus PostgreSQL transaction,
RLS and privilege tests for authorization, audit, deadline and withdrawal guarantees. Use synthetic
data. Concurrency and worker tests are necessary when bids, close and withdrawal are implemented.
Deployed identity and release acceptance remain separate.
