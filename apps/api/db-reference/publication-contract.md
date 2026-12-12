# Publication database interface

This describes the locally implemented interface, not release acceptance. The [product specification](../../../docs/architecture/frontend-and-api.md#auction-publication) is authoritative for product outcomes. The [ordered migrations](../migrations/) are authoritative for changes; `003_publication.sql` introduces publication and `004_edit_published_auction.sql` replaces `save_draft`. The [generated schema](application.sql) shows the resulting application objects; it is not deployable source.

## Operations and boundary

| Operation | Database interface | Caller and result |
| --- | --- | --- |
| Create | `create_draft()` | `staff_runtime`; returns ID, creates private draft and `created` audit event. |
| Delete draft | `delete_draft(uuid, integer)` | `staff_runtime`; permanently removes a current draft and its publication audit history in one transaction. |
| Save details | `save_draft(uuid, integer, jsonb)` | `staff_runtime`; returns incremented version, saves draft or published details and writes `edited` audit event. Despite its name this also edits published auctions. |
| Publish | `publish_draft(uuid, integer)` | `staff_runtime`; returns incremented version, publishes a draft and writes `published` audit event. |
| Staff read | `SELECT` on auction | `staff_runtime`; application also checks current staff mapping. |
| Public reads | Column-limited `SELECT` on auction | `public_read`; RLS exposes published rows only; API projects public fields. |

The API verifies Cognito identity and sets provider, pool and subject transaction-locally. Functions resolve and lock an active staff account; database policies enforce current account and staff membership. Security-definer functions use a fixed search path, are owned by the non-login owner, and execute under forced RLS. Runtime roles do not own protected tables. See [database and RLS](../../../docs/architecture/database.md#database-and-authorization-contract), [identity transaction](../src/db/identity-transaction.ts), [role provisioning](../role-provisioning.sql) and [startup checks](../src/db/runtime-checks.ts). The generated schema displays object grants and policies, not cluster role membership or effective privilege closure; consult provisioning and tests for those.

## Lifecycle rules

| Rule | Save draft | Publish | Save published auction |
| --- | --- | --- | --- |
| Required fields | May be incomplete | Title and terms nonblank, start, valid named time zone, stored currency, premium 0–100, explicit deposit requirement and consistent positive amount when required | Same, except start need only be present |
| Start time | May be absent | Must be future at decision time after auction lock | Current implementation permits a past start; the product specification does not settle a separate edit-time rule |
| Version | Expected version required | Expected version and draft status required | Expected version required |
| Audit | Edited event | Published event; terms version starts at 1 | Edited event; a terms change increments its version and records prior terms and version |

All saves require explicit timestamp offsets and premium precision of at most four decimals when provided. Publication and save lock the auction row before checking its version. Publication also checks the clock after acquiring that lock. Changes and audit events are atomic. A missing or stale auction and an attempt to publish a non-draft produce SQLSTATE `40001` (HTTP 409); invalid details produce class `22` (HTTP 400); denied staff access produces `42501` (HTTP 403). Unexpected failures map to 503. Authentication failures are handled before the operation.

The owner approved a narrow exception to publication-audit retention for deletion of a draft that
has never been published. Deletion locks the active staff actor and auction, checks draft status and
version, then removes the draft and its publication audit together. Existing foreign keys prevent
deletion of related records; a conflict rolls the transaction back. Runtime roles have no direct
table deletion grant. Published auctions and their audit are outside this operation.

## Verification and changes

[Staff access tests](../tests/staff-access.test.ts) cover staff and public journeys, stale concurrent publication, forced audit failure, permission boundaries, account suspension and decision-time locking. [Registration tests](../tests/registration.test.ts) cover migration reapplication and checksum detection as well as identity context cleanup. These links identify coverage, not a claim that every rule or an upgrade path has been independently tested. See the [work record](../../../docs/Verification.md#publication-database-maintainability) for current gaps.

For a field or operation change: confirm the product rule and lifecycle differences; add a behavioral test at the public database or HTTP boundary; add an ordered migration and review exact signatures, ownership, security mode, search path, effective grants, forced RLS and audit together; update callers; run relevant fresh-install, upgrade, authorization and behavior checks; regenerate and review the reference; update this contract and evidence. PostgreSQL's [CREATE FUNCTION documentation](https://www.postgresql.org/docs/16/sql-createfunction.html) explains replacement, ownership, permissions and safe security-definer functions.

The [publication HTTP interface](../src/publication/README.md) documents the separate wire shapes,
request validation, responses and compatibility. The database interface remains authoritative for
transactional decisions and independently enforces its access and lifecycle rules.
