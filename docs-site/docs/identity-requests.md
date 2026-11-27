---
sidebar_position: 6
---

# Follow staff and bidder requests

**After this lesson:** you can distinguish authentication, identity resolution, tenant context and authorization. Begin with the [public catalogue request](./public-catalogue-request.md).

The code trails and diagrams below describe the existing tenant-based implementation. The target
uses active installation-wide staff access and permissions, and bidder ownership of auction-specific
resources, without tenant selection. Existing controls remain in force during the transition.

## Staff: identity is only the start

Cedar's staff member signs in and asks to see auctions. The current chain is:

```text
credential → authenticated staff principal → application user
           → selected tenant + active membership → required permission → data
```

Cognito establishes identity; the database-backed membership and applicable role checks establish access. A valid identity does not automatically grant access to every tenant. The selected tenant is checked against membership, rather than being accepted as proof of membership.

In `apps/api/src/routes/staff-routes.ts`, find a route using `authenticateStaff`, `resolveStaffUserContext` and `authorizeStaffTenantContext`. Follow that route's transaction, any permission check and query. In `apps/api/src/staff-tenant-context.ts`, inspect the membership status check and transaction-local RLS context. Inside `authorizeStaffTenantContext`, the code first rejects an inactive user, sets transaction-local context for the selected tenant, and then queries the tenant and membership, rejecting inactive or missing records. Setting context is not a grant of permission; the membership result and route-specific checks matter. Different routes may have different required permissions; do not assume one route proves all others.

## Bidder: registration belongs to an auction

Maya's request has a different chain:

```text
public host → tenant; credential → bidder identity → tenant context
            → bidder profile → registration for this auction → applicable checks
```

In `apps/api/src/routes/bidder-routes.ts`, find the registration route calling `createAuctionRegistration`. Trace public tenant resolution, `authenticateBidder`, identity resolution, transaction and `setBidderTenantContext`. Then read `apps/api/src/auction-registration.ts`. The registration handler rejects client-supplied bidder context, authenticates the bidder, resolves tenant and user, begins a transaction, sets bidder context, reads the profile and creates the registration before commit; errors roll back. A registration is distinct from the identity and profile. Bidding requires further checks; merely creating a profile or signing in does not make Maya eligible.

Both flows use database context in a transaction. Missing context and access from another tenant or user should fail safely. Read `apps/api/tests/staff-tenant-context.test.ts`, `apps/api/tests/auction-registration.test.js` and `packages/db/tests/tenant-context.test.js` for the scope of individual tests.

## Status and questions

These are code trails checked against the working tree on 2026-11-17, not evidence of a completed browser journey. Historical evidence records connected-screen and browser gaps. Local synthetic identity does not verify production Cognito, sessions or host trust.

**If a staff user's credential is valid but membership is inactive, should access succeed?** No. Authentication and active tenant membership are separate requirements.

**If Maya registered for one auction, is she automatically ready for another?** No. Registration and readiness are auction-specific.
