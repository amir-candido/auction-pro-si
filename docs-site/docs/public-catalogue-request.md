---
sidebar_position: 5
---

# Follow a public catalogue request

**After this lesson:** you can trace the public auction-list request to tenant resolution and a database transaction. First read [the auction journey](./auction-journey.md) and [repository tour](./repository-tour.md).

This is the current legacy request path. In the approved target, the installation validates a
trusted host but does not use it to select a tenant or business. Host trust and proxy handling
still require design and verification; keep the existing controls until replacements are verified.

Maya visits Cedar Auctions and requests its auction list. A simplified path is:

```text
Browser → API route → resolve public host → begin transaction
        → set transaction-local tenant context → read auctions
        → commit → JSON response → browser displays information
```

The arrows show a logical flow, not a deployment diagram. Public access to a catalogue does not grant permission to register or bid.

## Trace the implementation

Checked against the working tree on 2026-11-17; search for these names because line numbers and wiring may change:

1. In `apps/api/src/routes/public-routes.ts`, find the route that calls `listPublicAuctions`. For `GET /public/auctions`, it first rejects client-supplied tenant context, obtains a database client and resolves the public tenant.
2. `apps/api/src/public-tenant.ts` derives a hostname from request headers, checks it, and calls `resolve_public_tenant_by_host`. Host trust and production domain configuration remain subject to review; the local host override is not proof of production trust.
3. The route begins a transaction and calls `setPublicTenantContext`, then `listPublicAuctions` from `apps/api/src/public-auctions.ts`. The context is transaction-local so it is not intended to leak into a later transaction on a reused connection.
4. The route commits on success and handles failure with rollback. It serializes the selected auctions for the HTTP response. A response is a snapshot, not the database itself.

The list test in `apps/api/tests/public-auctions.test.js` asserts that tenant A’s published auction is returned while its draft and tenant B’s published auction are absent. That is evidence of the test’s intended assertions, not proof it was run in your environment or that production host trust is secure. Read that file, `apps/api/tests/public-tenant.test.js` and `packages/db/tests/public-tenant-catalogue-foundation.test.js` to see what those tests cover. Do not infer browser integration or production domain security from a passing API or database test.

## When something goes wrong

An unrecognized or invalid host cannot safely select a public tenant. A database failure can prevent a snapshot from loading. The browser should communicate unavailable or stale information rather than imply that a bidder is authorized to act. The current lot refresh implementation has focused tests, but its browser checks remain open in the active feature and historical evidence.

## Check your understanding

**Why not accept a tenant ID supplied by Maya in a request body?** That would let an untrusted client choose the tenant context. The public path resolves the tenant using the host and server-side data; trust in the deployed host boundary still needs review.

**Does the returned list become the source of truth?** No. It is a response derived from database state at a point in time. PostgreSQL owns the durable auction state.

For the architecture and open decisions, see `docs/Architecture.md`; for observed integration and verification status, see `specs/001-tenant-free-transition/spec.md` in the repository.
