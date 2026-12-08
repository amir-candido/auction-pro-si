# Draft and publish an auction - product specification

**Version:** 0.2, 2026-12-07. **Status:** The owner authorized local implementation and directed that staff may edit auctions after creation, including after publication. Release acceptance remains separate. The owner requested the existing Cloudscape installation for staff screens.

## Outcome

A staff member can prepare and publish an auction. A visitor can see its published details before bidding begins. Drafts are private. The first slice supports an empty catalogue; preparing lots and schedules follows separately.

## Product behavior

- Authorized staff create and edit a draft using the existing Cloudscape staff application. Save incomplete work as a draft; report missing or invalid publication details clearly.
- Publication requires a title, bidding start in the future, named time zone, terms, CAD, buyer premium and an explicit deposit requirement, including no deposit where applicable. Publication may occur without lots.
- Publish explicitly. Public visitors can discover and view the published auction, its terms and requirements, and an empty-catalogue state. Public access never reveals drafts.
- Active staff may create, edit and publish. Authenticate staff using the separate staff identity boundary and check current account status. Inactive staff cannot perform these actions.
- Active staff can edit auction details after creation, including after publication. Changes to terms, premium, deposit requirement and time zone are permitted. Preserve terms version and attribution. Published schedule and lot interfaces remain separate work.
- Use trusted hosts, PostgreSQL RLS, narrow privileges, transaction-local identity and attributable audit. Recheck authorization, draft state, required fields and decision time in the publication transaction; reject stale or conflicting changes without partial publication.
- Each visible lot must satisfy existing seller, deadline and group rules. This slice does not create lots or permit bidding. It does not imply that an empty auction is ready for registration, bidding or release.

## Verification seams

Use synthetic identities and data. Exercise the staff and visitor journey through the application, with API integration and PostgreSQL/RLS tests for current account type and activity checks, draft privacy, published edits, transaction-local context cleanup, publication boundaries, stale changes and audit. Include representative competing edit/publication requests. Verify the Cloudscape form and public empty state in a browser. Reuse the existing API and database test seams; add seams only where behavior cannot otherwise be verified. Test deployed identity and proxy behavior separately under the user-operated AWS policy.

## Design and delivery follow-ups

The implementation issue needs a reviewed physical schema, staff identity mapping and bootstrap path, public read grants/projection, precise validation and conflict behavior, and audit interface consistent with the accepted database direction. Initial staff provisioning must use synthetic data locally. Review these before implementation; no privileged bypass or client-supplied authorization is implied. Actual deployment and release acceptance remain separate.

PostgreSQL documents that RLS policies are default-deny when enabled without applicable policies and that table owners normally bypass RLS unless forced; grants and role ownership still need review together: [PostgreSQL 16 row security](https://www.postgresql.org/docs/16/ddl-rowsecurity.html).
