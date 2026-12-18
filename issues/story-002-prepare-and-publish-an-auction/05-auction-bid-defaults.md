# Auction opening bid and increment defaults v0.1

**Status:** Owner approved the decisions and implementation slice. Implemented on the working
tree; local synthetic checks are recorded in [evidence](../../docs/evidence/auction-bid-defaults/local-verification.md).
Browser and deployed verification remain open.

## Outcome

Staff set a required default opening bid and fixed bid increment when creating an auction.
New lot forms start with those values, and staff can change either value before or after creation.
Changing auction defaults affects subsequently created lots; existing lot values stay unchanged.
The current draft-lot editor already supports individual lot amounts.

## Acceptance criteria

- Staff can enter, save, view and edit both defaults in the auction editor. The opening bid is
  nonnegative; the increment is positive. Amounts use the auction currency and exact cents.
- Creating a lot starts with the auction's current saved defaults; the lot's saved values can
  be edited independently. Later default changes do not change existing lots.
- Changes use current staff authorization, transactional writes and attribution/audit. Existing
  auction version conflict handling applies. Invalid amounts cannot be persisted.
- Existing auctions and lots remain accessible and retain their values. Auctions missing defaults
  must have both set before another lot can be created. No arbitrary monetary values are assigned
  during migration.
- Draft lot management remains within its existing scope. Published lot management and bidding
  remain separate; the first-release restriction on changing lot amounts after bidding opens
  continues to apply when those workflows are implemented.

## Verification seams

Use the existing staff journey, HTTP and database tests to verify saving and reloading defaults,
defaulted lot creation, individual overrides, later default changes, validation and authorization.
Check audit, failed-write rollback, fresh installs and upgrades with existing synthetic auction
and lot data. Browser and deployed checks are separate. Record test-first failure and results.

## Proposed implementation slice

1. **Auction bid defaults and draft lot values** - one end-to-end slice covering stored auction
   defaults, staff entry, defaulted draft lot creation and independent lot editing.
   Blocked by: none.

## Initial test-first evidence

- Before implementation, `node --test apps/api/tests/draft-lots-http.test.ts` failed: auction
  creation returned HTTP 400 rather than 201 when sent the proposed default fields.

The API accepts and returns those fields. The database checks that defaults exist when creating
a lot while holding the auction lock, then stores the individual lot's submitted values.

Research input: [Wavebid auction settings](https://support.wavebid.com/hc/en-gb/articles/360013930897-Auction-Settings)
describes auction defaults and individual lot starting bids. The behavior above follows the
owner's decisions; the external example does not define this product's scope.
