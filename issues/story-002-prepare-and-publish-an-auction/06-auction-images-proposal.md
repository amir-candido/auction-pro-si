# Auction and lot images - proposal v1

Status: Featured images and draft lot photo management are locally implemented and verified.
Published lot visibility and S3 are future slices. See the local verification for
[featured images](../../docs/evidence/auction-featured-image/local-verification.md) and
[draft lot photos](../../docs/evidence/draft-lot-photos/local-verification.md).

Staff need to illustrate auctions and lots while preparing a catalogue. Visitors need to see
published catalogue photos, while draft content remains private.

## Agreed direction

- An auction has one optional featured image, which staff can replace or remove.
- A lot can have multiple photos; staff control their order and the first is the main photo.
- Deliver the featured image first, end to end, using local storage for development and a storage
  boundary that can later support installation-scoped S3. Implement and verify the S3 adapter when
  its configuration and integration environment are available.
- Uploads go through the authenticated API. Current staff authorization remains a database
  decision. Public reads expose images only for published content; drafts remain private.
- Switching storage configuration does not migrate files. Production storage, permissions and
  migration of any retained files need their own verification. Proof documents are separate.

## Proposed slices

1. **Auction featured image** - no blocker. Staff add, replace, view and remove a featured image
   on a saved auction; visitors see it when the auction is published. The local adapter persists
   files across local restarts. Validate file type and size at the API boundary and store image
   metadata with the auction. Preserve authorization, version conflict handling and audit.
2. **Draft lot photos** - staff manage ordered photos through the featured-image storage boundary.
   Implemented and locally verified.
3. **Published lot gallery** - visitors see lot photos after the accepted deadline and closing-group
   visibility rules are implemented. Published-lot corrections retain the audit requirement.
4. **S3 storage** - builds on the first slice and requires an available installation-scoped AWS
   integration environment. Configure the S3 adapter, least-privilege access and any required
   migration; verify real S3 behavior separately from local tests.

## Verification seams

Use the staff and public HTTP interfaces with real database roles to cover upload, replacement,
removal, invalid files, inactive staff and draft privacy. Exercise version conflicts and audit at
the database boundary, and the staff image workflow in UI tests. Use synthetic images only. Local
tests establish local behavior; they do not establish S3 or deployment readiness.

## Design work before implementation

Specify file limits and supported image formats, the database/storage commit and cleanup protocol,
the image read path and access checks, and deletion behavior. Reconcile these with publication,
draft deletion, audit and database privileges before writing the first behavioral test. Record
verification evidence separately from this proposal.
