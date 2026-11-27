---
sidebar_position: 4
---

# Find your way around the repository

**After this lesson:** you can find the main application, database and documentation areas. You do not need to run the system to follow this tour.

| Location | What to look for |
| --- | --- |
| `apps/bidder-web` | Bidder-facing UI and its focused tests. |
| `apps/staff-web` | Staff UI, including authenticated screens and a separate prototype. |
| `apps/api/src` | HTTP entry points, routing, authorization and feature modules. |
| `apps/api/tests` | API and worker tests. |
| `packages/db/migrations` | Ordered database changes, including schema and function definitions. |
| `packages/db/tests` | Database, RLS and transaction tests. |
| `docs/Architecture.md` and `docs/architecture` | Deployment direction, status guidance and subject specifications. |
| `specs/001-tenant-free-transition/spec.md` | Current task, observed progress, open checks and release criteria. |
| `scripts` | Local database setup, migration and other project utilities. |

## Follow a question into the code

If Maya opens the public catalogue, begin at `apps/api/src/routes/public-routes.ts`. Find the route calling `listPublicAuctions`, then inspect `apps/api/src/public-auctions.ts` and `apps/api/src/public-tenant.ts`. The next lesson follows that path.

When investigating a database function, search the entire ordered migration chain for its name: a later migration can replace an earlier definition. A file containing the first version is not necessarily the current behavior. Read the related tests and active feature and historical evidence as well; their existence does not prove every production scenario was verified.

The newer bidder UI uses both demo and API modes, and parts of the staff UI remain separate from the authenticated application. A screen displaying data is not by itself proof that the complete journey is connected to durable state.

Continue to [application modes](./application-modes.md) before interpreting a screen as evidence.

## Check your understanding

**Where would you check whether a browser journey has actually been verified?** Start with `specs/001-tenant-free-transition/spec.md` and its linked evidence, then check the scope and environment of the recorded result.

**You found a `place_bid` definition in an early migration. Are you done?** No. Search later migrations for replacement definitions, then inspect the current contract and applicable tests.

This tour was checked against the working tree on 2026-11-17. Read `README.md` for the extraction's limits and `docs/Architecture.md` for status and precedence.
