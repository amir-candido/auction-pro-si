# Historical proposal 5: Manage staff roles and audit access decisions

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Owner role management

Blocked by: [Staff access and audit matrix](../review-staff-roles-audit-and-field-access/README.md), [Protected synthetic path](../establish-application-identity-and-authorization/README.md). Owners change roles with attributable audit;
   subsequent protected actions use current permissions. Accept when non-owners are denied and
   revocation takes effect. Seam: API, database roles and concurrent authorization tests where
   the reviewed revocation contract requires them.
