---
sidebar_position: 7.5
---

# Walk through a tenant boundary

**Outcome:** read a tenant-aware key, an RLS policy and a test without confusing their responsibilities. Read [database isolation](./database-isolation.md) first. The two tenants below are synthetic test fixtures, not the intended deployment model.

## Relationships and visibility answer different questions

In `packages/db/migrations/008_bidder_profiles_and_auction_registrations.sql`, the initial `bidder_profiles` primary key contains `(tenant_id, id)`. The initial registration definition references a profile using `(tenant_id, bidder_profile_id)`. That foreign key requires the referenced profile to exist under the same tenant value as the registration. It does not by itself decide whether Maya may view Lee's profile or whether staff have permission to review it. Search later migrations before using these initial definitions as a complete current schema.

The initial profile policy compares a row's `tenant_id` with the transaction's `app.current_tenant_id`. Its `USING` expression constrains rows available to operations, while `WITH CHECK` constrains new row values for applicable writes. Table grants still govern which operations a role can attempt. The exact effects depend on the operation, role, all applicable policies and later migrations. RLS does not establish that the selected tenant belongs to a particular authenticated user: the application must resolve and authorize that context.

```text
identity → application checks membership or bidder relationship → transaction-local context
                                                   → grants + RLS → permitted database rows
                              tenant-aware foreign keys constrain valid relationships
```

## Read a concrete test

In `packages/db/tests/tenant-test-records-rls.test.js`, the test for Tenant A creates synthetic records for A and B through an app-role client and asserts that an A-context read returns only A's label. Separate tests assert that no context returns no rows and rejects an insert, and that an A-context transaction cannot insert a B row. Test setup obtains fixture IDs using a migrator connection; the access being checked uses the app connection. The cleanup and rollback in those tests matter because fixtures are database writes.

These are tests of a deliberately small test table and its context, not proof that every business table has correct policies or every API route authorizes correctly. `packages/db/tests/tenant-context.test.js` separately checks that context clears after commit and rollback. Historical evidence links a historical local baseline; a historical run is not a current release acceptance.

## Try it on paper

1. Predict the result of a B-row insert while the app transaction has A context. The test expects an RLS policy error.
2. Predict whether the foreign key alone prevents an authenticated A user from seeing another A user's data. It does not; same-tenant relationships do not establish individual authorization.
3. Explain why a passing test for the test table does not prove proof-document privacy. The latter also depends on its own policies, application authorization and private object access, each requiring relevant tests and review.

These are read-only investigations. Running the database tests creates and removes synthetic records and must only target an explicitly established disposable local database; see `packages/db/README.md`. No database tests were run for this lesson. Checked against the working tree and feature artifacts on 2026-11-17; subject review remains open.
