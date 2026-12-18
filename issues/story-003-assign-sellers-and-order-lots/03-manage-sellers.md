# Create and maintain seller records

**Status:** Published as [#23](https://github.com/amir-candido/auction-pro-si/issues/23); implemented and locally verified on the working tree. [Evidence](../../docs/evidence/23-manage-sellers/local-verification.md). Real-browser and deployed verification remain open.

## What to build

Active staff maintain reusable seller records for auction preparation.

## Acceptance criteria

- Staff can list, create and edit sellers. A seller has a required name and optional contact
  person, email, phone, mailing address and internal staff notes.
- Saved details persist and are available to active staff; absent, invalid and inactive staff
  authorization cannot read or change them.
- Creation and editing are attributable and auditable; audit failure rolls back the change.
- Seller information is protected by the applicable database access and RLS boundaries.
- Synthetic staff workflow, API authorization and database access and audit tests cover the behavior.

## Blocked by

None.

Seller deletion and seller-facing access are out of scope. Create issue-specific verification
evidence when this ticket is worked.
