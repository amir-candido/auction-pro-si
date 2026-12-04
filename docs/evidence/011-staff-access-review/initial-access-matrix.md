# Initial staff access and audit matrix

**Status:** Completed initial review for #11, based on accepted decisions, with capability-specific
follow-ups recorded below. This is not an implemented or verified access control.

Sources: [first-release specification](../../specs/001-first-release/spec.md),
[staff access and audit decisions](../../docs/architecture/decisions.md#staff-access), and
[database and authorization](../../docs/architecture/database-and-rls.md). Staff authenticate
individually; current database-backed permissions govern private actions. Multiple roles may apply.
A blank or unspecified permission is not a grant.

| Action or information | Accepted access and constraints | Open detail |
| --- | --- | --- |
| Grant, change or revoke staff roles | Account owner only; managers, finance and support cannot change roles. | Owner bootstrap and recovery, role combinations and audit fields. |
| Create, edit and publish auctions | Owners and auction managers. Finance cannot create, edit or publish. | Specific field permissions and other roles. |
| Ordinary postponement and withdrawal | Owners and auction managers, subject to the applicable timing, reason and audit rules. | Exceptional interventions are reviewed in #15. |
| Review registrations and set winning limits | Owners, managers and finance; decisions and changes require reason and audit. | Field-level access and detailed proof-review rules, coordinated with #13. |
| Auction and lot status, current bids and outcomes | Finance may view them; managers may view outcomes. Support may use status and opaque references for triage. | Exact projections and access for other roles. |
| Buyer invoices, payments, deposits and seller settlements | Owners and finance perform the specified financial actions; managers need the finance role to do so. | Detailed actions and fields depend on reviews #16–#18. |
| Financial exports | Owners and finance may export invoice, payment and seller-settlement records for reconciliation; apply the same restrictions and source traceability. | Export fields, format and audit details. |
| Support investigation | Support cannot see bidder names, contact details, payment evidence, deposit amounts or private review notes; operational views may use status, error categories and opaque references. | Remaining support actions, fields and safe correlation across views. |
| Audit and proof | Consequential changes and required audit commit together. Authorized proof viewing and review are audited without proof contents or links. Audit projections are action-specific and role-appropriate; unknown actions expose only reviewed common fields. | Event-level fields, denial categories, retention, exceptional corrections and proof-link lifetime. |

The same restrictions and redaction must apply to API responses, staff screens, exports, audit
views and alternate access paths. Free-text reasons, private review notes, proof contents, private
links and email contents are not exposed merely because they are attached to an audit event.

## Required audit coverage and follow-up ownership

Accepted requirements include attributable staff role changes; registration decisions and limit
changes; published schedule changes, postponements and other consequential auction changes; and
authorized proof viewing and review. Financial actions and corrections retain attributable history.
The individual event fields and projections remain to be specified for each capability, under the
common redaction rules above. Role management is an implementation follow-up; proof access and link
lifetime belong to #13; exceptional interventions to #15; and financial actions and exports to
#16–#18. Owner bootstrap and recovery should be resolved alongside role management and #19. These
follow-ups do not grant permissions or block unrelated reviews.

The identity review #10 supplies the separate staff-pool and current database-permission boundary;
actual staff roles, grants, RLS and revocation ordering still require implementation and tests.

## Review scenarios and implementation seams

- Owner grants a role; manager, finance and support attempts are denied. A changed or revoked role
  affects subsequent protected decisions under the accepted revocation boundary.
- Finance can review a registration and view auction status but cannot publish an auction. A manager
  without finance cannot record a payment; a manager who also holds finance can perform the actions
  granted to that role.
- Support investigates an error using an opaque reference without receiving restricted bidder or
  financial fields, including through audit, exports or alternate endpoints.
- Required audit is attributable and succeeds or fails with the consequential change; proof access
  audit excludes document content and links. Unknown audit actions expose only reviewed common fields.
- Exercise the eventual API and database authorization paths with active and inactive staff, current
  role changes, role combinations, projections, direct privileges and connection reuse. These are
  proposed tests, not results.

The unresolved cells are follow-up inputs to their relevant journey reviews and implementation
issues; this initial matrix does not block unrelated design reviews or settle their product rules.
