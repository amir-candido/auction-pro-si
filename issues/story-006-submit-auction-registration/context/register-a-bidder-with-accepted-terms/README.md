# Historical proposal 10: Register a bidder with accepted terms

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../../specs/001-first-release/spec.md) and [handoff](../../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#13](https://github.com/amir-candido/auction-pro-si/issues/13). Implementation proposals in this folder remain unpublished.

## Refined proposal: Review private proof storage and access

The owner chose a separate design issue before registration implementation. Review private,
encrypted, installation-scoped storage, upload validation, restricted short-lived access,
ownership, staff permissions and required access audit. Accept when the proposed controls,
unresolved security decisions and synthetic authorization and audit test seams are reviewable.
Seam: threat and access-path review with allowed and denied scenarios; no private proof is exposed.

## Refined proposal: Submit registration

Blocked by: [Staff access and audit matrix](../../../../docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read), [Protected synthetic path](../../../../docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read), [Draft and publish an auction](../../../../docs/architecture/frontend-and-api.md#auction-publication) and reviewed proof access/storage design.
   A bidder accepts versioned terms and submits their own timely registration and required proof.
   Accept when ownership, deadline, private storage, validation and access audit are enforced.
   Seam: API, RLS and private-storage authorization tests with synthetic proof.
