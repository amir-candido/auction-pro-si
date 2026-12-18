# Select a seller for an auction

**Status:** Published as [#24](https://github.com/amir-candido/auction-pro-si/issues/24); implemented and locally verified on the working tree. [Evidence](../../docs/evidence/24-auction-seller/local-verification.md). Real-browser and deployed verification remain open.

## What to build

Staff select one reusable seller when preparing an auction; its lots derive that seller.

## Acceptance criteria

- The auction form provides searchable selection of existing sellers. Staff create sellers on the
  Sellers page. A seller can be reused for multiple auctions.
- Staff can save a draft without a seller, select or change its seller, and see the saved selection
  when reopening it. Publishing a draft without a valid seller fails.
- Seller assignment or changes after publication are deferred and rejected. Existing published
  auctions without sellers remain editable for their other permitted fields.
- Authorization, referential integrity and attributable audit are enforced at the relevant
  boundaries. Failed writes and audit failures leave no partial changes.
- Synthetic staff, API and database tests cover selection, persistence, publishing, unauthorized
  access, post-publication restrictions and upgrade behavior for existing published auctions.

## Blocked by

- Create and maintain seller records.

Seller commission, settlement and lot ordering are separate work. Create issue-specific
verification evidence when this ticket is worked.
