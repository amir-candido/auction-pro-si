# Database and authorization

PostgreSQL is the durable source of auction truth. The database is being rebuilt; no new schema,
roles, policies or migration chain have yet been implemented or verified.

Cognito establishes identity. Current database-backed permissions and bidder ownership determine
access. Preserve provider, pool and subject identity; do not accept client-supplied identity or
permission claims. Staff and bidder identity pools remain separate. Validate trusted hosts without
using a host to select a business.

Design protected tables, keys, referential integrity, policies, grants and function ownership
as a unit. Runtime roles must not own protected tables, have superuser or RLS-bypass privileges,
or inherit equivalent authority. Use narrow worker permissions and transaction-local context;
verify context resets on both commit and rollback. Review and test effective privileges, including
indirect calls, role memberships, function owners and direct database access.

Protect proof documents in private, encrypted installation-scoped storage. Validate uploads,
restrict access to authorized owners and staff, use short-lived access and audit required access.
Do not place proof contents, private links, tokens or secrets in logs. Preserve consequential audit
history and apply role-specific projections and redaction to all access paths.

The [product spec](../../specs/002-first-release/spec.md), [decisions](decisions.md) and
[open work](../../roadmap/restart-open-work.md) describe accepted outcomes and unresolved review.
Design the schema and privilege manifest incrementally; use synthetic data and disposable databases
for verification in an approved isolated environment. The earlier implementation and its evidence are available in Git history.
