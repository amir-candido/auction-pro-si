# Draft auction lots v0.1

**Status:** Owner authorized local implementation on 2026-12-15. The saved-draft creation,
listing and editing slice is implemented and has synthetic local verification at the staff,
HTTP and database seams. Browser and deployed verification and release acceptance remain open. See
[working evidence](../../docs/evidence/draft-auction-lots/local-verification.md).

Staff prepare a saved draft auction by creating and editing lots. A lot has a required title,
opening bid and bid increment, and an optional description. New lots receive the next sequential
number for their auction and are displayed in number order. Auction-level seller association, photos, reordering,
removal, public catalogue access and published-auction editing are later work. The owner approved
these boundaries and the staff journey and database authorization/audit test seams.

## Acceptance

- Active staff can create, list and edit lots for a saved draft, and see useful validation and errors.
- Lot amounts are precise monetary values in the auction currency; validation and database checks
  agree. Draft data remains private. Access uses verified staff identity and current authorization.
- Number allocation and edits are safe against concurrent writes; audit records the staff actor and
  action with each successful change. Failed writes leave no partial state or audit.
- Missing, inactive and unmapped identities cannot access the capability; runtime privileges and
  row security enforce the boundary. Schema upgrades and fresh installations are checked.
- Verify staff interaction, HTTP, database authorization, audit and relevant concurrency with
  synthetic data. Record the red step, results and limitations in issue-specific evidence.

## Follow-up slices

1. Published catalogue visibility and published-auction lot management, after reconciling the
   shared closing and visibility contracts. Blocked by the relevant contract review.
2. Lot removal, including withdrawal and retained history, after those workflows are reviewed.
3. Auction-level seller association and seller-specific settings, ordering changes and photos, each
   after its own requirements are specified. Each auction has one seller; lots derive that seller
   from the auction, and one seller may have multiple auctions.

Existing draft deletion rejects related records. Lot creation must not silently change that
protection or extend its audit-deletion exception. The seller and financial contracts still need
reconciliation; this slice does not decide them.

## Working interface and rule authority

The [HTTP and database interface](../../apps/api/src/lots/README.md) records the working request,
response, audit and retry behavior. Implementation and local verification remain in progress.

| Rule | Authority and invariant | API and staff behavior | Evidence |
| --- | --- | --- | --- |
| Current staff and saved draft | PostgreSQL checks staff and draft state within the operation. | API verifies staff token; staff screen opens lots from a saved draft. | Database and HTTP allow/deny; staff journey. |
| Title and amounts | Database constraints enforce nonblank title, nonnegative opening bid and positive increment. | API parses exact types and integer-cent bounds; staff form provides guidance and displays currency. | Database and HTTP journey, validation checks. |
| Number and stale edit | Auction row serializes lot writes; unique per-auction number and lot version protect allocation and edits. | API returns 409 for unavailable or stale state; screen preserves the editor and requires reload. | Independent-session database tests and staff stale-edit test. |
| Audit and privacy | Writes and actor-attributed audit commit together; forced RLS and restricted grants protect both tables. | No audit or public lot response in this slice. | Audit, rollback and effective privilege tests; startup checks. |
| Response projection | Database list returns only lot editor fields. | API names the seven list fields and returns amounts as strings. | HTTP list projection assertion. |
