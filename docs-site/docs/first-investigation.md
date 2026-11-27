---
sidebar_position: 10
---

# Lab: trace a request without running an auction

**Outcome:** find the route, tenant boundary, database query and tests for a public auction-list request. You need a local checkout and a text editor or terminal. This exercise is read-only and uses no real client data, credentials, database or AWS resources.

This exercise traces the legacy implementation. The target validates trusted hosts without tenant
resolution; the existing boundary must remain effective until its replacement is verified.

## Find the path

From the repository root, search for the function that reads the list:

```sh
rg -n 'listPublicAuctions|setPublicTenantContext|resolvePublicTenant' apps/api/src
```

1. Open `apps/api/src/routes/public-routes.ts` at the call to `listPublicAuctions`. Write down the operations before and after the query, including the error path.
2. Open `apps/api/src/public-tenant.ts`. What input identifies the public host? Where is that host resolved against server-side data? Find the conditions for a local host override and explain why they are not production host-trust evidence.
3. Open `apps/api/src/public-auctions.ts`. Locate the transaction-local context and the query. What data is returned to the route?
4. Read `apps/api/tests/public-auctions.test.js` and `apps/api/tests/public-tenant.test.js`. Choose one assertion from each and write down what it proves and what it does not prove.
5. Check the current `specs/001-tenant-free-transition/spec.md`: what related integration or browser checks remain open?

You should find tenant resolution before the tenant-scoped read, then a transaction, context setup, query and commit, with rollback on failure. The route returns a snapshot; it does not grant permission to bid. Follow the actual code if it changes and report discrepancies rather than assuming this explanation is current.

## Extend the investigation

Search for a database function or policy in `packages/db/migrations`. Check every later migration that mentions it before drawing conclusions. Then find a relevant test and identify its actor, input and assertion. Avoid executing migrations or tests against any database whose isolation and contents you have not established.

**Cleanup:** none; this exercise only reads repository files. It was authored against the working tree on 2026-11-17. The search and code trail were checked by the author on 2026-11-17; it has not been independently completed by a novice or verified as a local end-to-end run.
