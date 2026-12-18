# Seller management and auction assignment - draft v1

**Status:** Product choices and two-ticket breakdown approved by the owner, 2026-12-18.
Published as [#23](https://github.com/amir-candido/auction-pro-si/issues/23) and
[#24](https://github.com/amir-candido/auction-pro-si/issues/24); implemented and locally verified
on the working tree. Real-browser and deployed verification remain open.

**Owner update:** Seller creation belongs on the Sellers page; the auction editor only selects
existing sellers. This supersedes the earlier inline-creation decision.

## Outcome

Active staff can maintain reusable seller records and select one seller for an auction, so
the auction and its lots can be prepared for the correct seller and eventual settlement.

## Agreed product behavior

- A seller has a required name and optional contact person, email, phone, mailing address and
  internal staff notes. A seller may be a person or a business.
- Staff can list, create and edit seller records. Deletion is outside the first slice.
- The auction form offers a searchable selector for existing sellers.
  A seller can be reused across auctions. Each auction has one seller; lots derive it from the auction.
- A draft can be saved without a seller; publication requires one. Staff may change the seller
  while the auction is a draft. Changing it after publication is deferred until the effects on
  sales and settlements are specified.
- Commission is an auction-specific seller setting. Its detailed workflow and timing, and seller
  settlement, are separate work; no seller portal is included.

## Proposed implementation tickets

### 1. Create and maintain seller records

**Blocked by:** None.

Active staff can create, list and edit sellers with the agreed fields. Changes persist and are
auditable; unauthorized and inactive users cannot access or change staff seller information.
The form clearly indicates that the name is required. Synthetic tests cover the staff journey,
API authorization and database access and audit boundaries.

### 2. Select a seller for an auction

**Blocked by:** Ticket 1.

Staff can search and select an existing seller, save or change
the selection on a draft, and see it when reopening the auction. Drafts without sellers remain
saveable; publishing requires a valid seller. Published seller changes are rejected. Tests cover
the staff workflow, API authorization, persistence, publication enforcement and audit, including
the database boundary. Lots derive the seller through their auction.

## Design and verification notes

| Rule | Authority and database invariant | API and response | Staff guidance | Verification |
| --- | --- | --- | --- | --- |
| Seller access | Forced RLS and current staff identity; runtime has read only and narrow writes. | Verified staff token; staff-only fields. | Signed-in staff workflow. | HTTP denial, effective privileges and RLS tests. |
| Seller fields | Name is nonblank; creation and editing write actor and action atomically to restricted audit history. | Exact typed fields; invalid input is 400. | Name required; other fields optional. | HTTP journey, invalid input and audit rollback. |
| Auction seller | Foreign key and locked versioned save; only drafts may change seller. New publication requires one. | Staff projection includes seller ID; public projection excludes it; conflicts are 409. | Searchable selection and publication guidance; sellers are created on the Sellers page. | HTTP/database assignment, publication, legacy and public projection checks. |

Seller audit retains actor, action, seller and time; runtime roles cannot read or mutate its rows
directly. Administrative audit access and retention follow the installation's database audit
controls; a staff audit viewer and tamper-resistant audit verification are separate work.

- Preserve existing authorization, RLS and transactional audit controls; seller contact and notes
  are staff information. Use existing staff and auction test seams and synthetic data.
- Existing published auctions may have no seller and must remain editable. Require a seller on
  new publication; assigning one to an already published auction is deferred with other
  post-publication seller changes. Verify upgrades and editing at the database and API seams.
- Reconcile older per-lot and multi-seller language in the seller and settlement contracts with
  the agreed one-seller-per-auction direction before implementing affected behavior. Preserve
  historical records and avoid claiming that settlement itself has been designed or verified.
- Seller deletion, post-publication reassignment, seller-specific commission configuration,
  settlement, lot ordering and seller-facing access are outside these tickets.
