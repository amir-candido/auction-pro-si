---
sidebar_position: 7
---

# The database and tenant isolation

This lesson describes the current legacy implementation. The approved target removes the tenant
model; replacement authorization and database boundaries remain under review. Existing controls
must remain effective until their replacements are implemented and verified. See `specs/001-tenant-free-transition/spec.md`.

**After this lesson:** you can explain the main record relationships and why application checks and PostgreSQL row-level security (RLS) both matter.

## Map the records

```text
tenant ── auction ── lot ── bids and outcome
   │         │
   ├── bidder profile ── auction registration ── proof and readiness
   └── staff membership

important actions ── audit events; notifications to send ── email outbox
```

This is a conceptual map, not an exhaustive schema or a literal foreign-key diagram. A bidder's user identity, profile and auction registration identify different things. Tenant-aware keys and constraints help prevent relationships from crossing tenant boundaries; inspect the migrations for the actual keys.

## Two layers of protection

Application authorization asks whether this actor may perform this action. RLS adds database-enforced restrictions to rows the runtime role may see or change. One is not a substitute for the other. Runtime roles must not own tenant tables or bypass RLS; the migrator and worker have distinct responsibilities.

For tenant-scoped work, the application begins a transaction and establishes context that lasts only for that transaction. For example, `setStaffTenantRlsContext` uses PostgreSQL `set_config` with its local flag. This matters with connection reuse: session-wide context could otherwise be accidentally inherited by a later request. Application authorization must still validate the selected tenant and role before protected actions.

Continue with [a concrete tenant-boundary walkthrough](./rls-walkthrough.md) to see how keys, policies and tests address different questions.

## How to investigate

1. Read the entity and RLS sections of `docs/architecture/database-and-rls.md`, remembering its status guidance in `docs/Architecture.md`.
2. Search `packages/db/migrations` for the table, policy or function, including later replacements and grants.
3. Read `packages/db/tests/tenant-context.test.js` and the relevant table's tests. Identify setup, actor, action and asserted result.
4. Check `specs/001-tenant-free-transition/spec.md` for what has actually been verified and what still needs review.

**What if the request supplies another tenant's ID?** A client-supplied ID is not authority. Application membership checks and RLS are intended to prevent unauthorized access.

**Why use transaction-local context?** It is scoped to the transaction, avoiding reliance on session state surviving safely across pooled requests. Tests must still verify the actual setup and reset behavior.

This conceptual lesson was checked against the working tree on 2026-11-17. It does not certify every policy, role or migration.
