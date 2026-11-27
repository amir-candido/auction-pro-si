# Learning map and source inventory

This is the Stage 1 working map for the planned developer site. It was prepared against commit `a8e42c0` and the working tree on 2026-11-17; the working tree contained uncommitted architecture and feature artifacts changes. Recheck the sources and current [active feature](../specs/001-tenant-free-transition/spec.md) before writing or updating lessons. This map is selective, not an implementation audit or a review of every specification.

## Learner and progression

Assume the reader can follow basic JavaScript but is new to auction systems, PostgreSQL transactions and AWS. Introduce HTTP, authentication, SQL keys, transactions and cloud networking in context, with glossary links rather than assuming prior expertise.

1. **Orient:** meet the people, learn the auction vocabulary and see the whole system.
2. **Trace:** follow a public request, then staff and bidder requests, from UI through API to database and back.
3. **Reason:** learn readiness, bidding and closing with timelines, then use those examples to understand transactions, locks, idempotency and RLS.
4. **Operate:** connect the logical system to the agreed AWS direction, workers, monitoring and recovery.
5. **Practice:** run synthetic local exercises and independently trace a flow, test and failure.

Use a fictional auction with two lots, two bidders and one staff member. One bidder becomes eligible, bids on a lot, retries a request, and competes with the other bidder; later a lot reaches its deadline and the close worker records an outcome. Add a second lot when explaining cross-lot winning limits. Examples are teaching scenarios, not fixtures or evidence that the integrated journey has been demonstrated.

## Source map

Follow the [architecture status and precedence guide](../docs/Architecture.md#status-and-precedence). A specification, code path, test and feature or evidence entry can establish different things; inspect each before stating a lesson's status. Paths below are starting points, not exhaustive code trails. Later migrations may replace earlier function definitions.

| Lesson group | Starting sources | What to check before writing |
| --- | --- | --- |
| Product journey and terms | [Product vision](../docs/AuctionPro_Product_Vision.md), [auction rules](../docs/architecture/auction-rules.md), [active feature](../specs/001-tenant-free-transition/spec.md) | Intended behavior versus connected screens and accepted behavior. |
| Repository and request routing | [README](../README.md), [API entry](../apps/api/src/index.ts), [API application](../apps/api/src/api-app.ts), [route groups](../apps/api/src/routes/) | Actual entry point, routing and middleware order for each chosen example. |
| Public catalogue and bidder UI | [Public tenant resolution](../apps/api/src/public-tenant.ts), [public routes](../apps/api/src/routes/public-routes.ts), [public lots](../apps/api/src/public-lots.ts), [bidder UI](../apps/bidder-web/src/ui/main.tsx), [bidder README](../apps/bidder-web/README.md) | Host resolution, demo/API distinction, snapshot refresh, failure state and browser evidence. |
| Staff identity and requests | [Staff authentication](../apps/api/src/staff-auth.ts), [tenant context](../apps/api/src/staff-tenant-context.ts), [staff routes](../apps/api/src/routes/staff-routes.ts), [staff README](../apps/staff-web/README.md) | Membership and role checks for the chosen route; prototype versus authenticated screens. |
| Bidder identity and readiness | [Bidder authentication](../apps/api/src/bidder-auth.ts), [registration](../apps/api/src/auction-registration.ts), [readiness](../apps/api/src/bidder-readiness.ts), [readiness tests](../packages/db/tests/readiness-recalculation.test.js) | Identity, profile and registration boundaries; actual UI integration and test scope. |
| Data and isolation | [Database design](../docs/architecture/database-and-rls.md), [migrations](../packages/db/migrations/), [tenant-context tests](../packages/db/tests/tenant-context.test.js), [database helper](../apps/api/src/db.ts) | Current definitions and grants after all migrations, RLS policies, transaction context and what tests actually assert. |
| Bid and concurrency | [Bid contract](../docs/architecture/bid-transaction.md#10-canonical-transaction-flow), [API bid placement](../apps/api/src/bid-placement.ts), [database bid tests](../packages/db/tests/place-bid-function.test.js), [API bid tests](../apps/api/tests/bid-placement.test.js) | Function replacements, decision-time and lock review, idempotent response semantics and concurrency evidence. |
| Closing and workers | [Close contract](../docs/architecture/lot-closing.md#6-worker-architecture), [close worker](../apps/api/src/close-worker.ts), [closing tests](../packages/db/tests/lot-closing-functions.test.js), [worker tests](../apps/api/tests/close-worker.test.ts) | Agreed operating model versus actual scheduling, permissions, transaction boundaries and verification. |
| Proof and notifications | [Proof upload](../apps/api/src/bidder-proof-upload.ts), [proof review](../apps/api/src/staff-proof-review.ts), [email worker](../apps/api/src/email-worker.ts), [proof tests](../apps/api/tests/bidder-proof-upload.test.js), [outbox tests](../packages/db/tests/email-outbox-schema.test.js) | Private access and audit evidence, delivery versus acceptance, worker retries and open verification. Never use real evidence in examples. |
| Deployment and operations | [Deployment direction](../docs/Architecture.md#architecture-single-instance-client-deployment-direction), [README](../README.md), [release-readiness checks](../docs/release-readiness.md#first-release-acceptance-checks) | Agreed topology versus existing local setup, unresolved security, recovery and operating decisions. |
| Freshness and live updates | [Live-update direction](../docs/architecture/live-updates.md), [lot refresh](../apps/bidder-web/src/ui/lot-refresh.ts), [refresh tests](../apps/bidder-web/tests/lot-refresh.test.ts) | Explicit refresh implementation and browser evidence versus proposed SSE/checkpoint protocol; legacy WebSocket code is not the target. |
| Local labs | [Database README](../packages/db/README.md), [bidder README](../apps/bidder-web/README.md), [local synthetic evidence](../docs/evidence/2026-11-15-local-synthetic-identity-progress.md), [root scripts](../package.json) | Reproduce in isolation, verify prerequisites and cleanup, and explain limits of local identity and tests. |

## Claim and gap example

**Claim:** the agreed bid rule rejects a decision made at or after the applicable deadline, including a request that waited past it. The [bid contract](../docs/architecture/bid-transaction.md#10-canonical-transaction-flow) describes the decision; the [active feature](../specs/001-tenant-free-transition/spec.md) identifies implementation, locking and verification as outstanding. A lesson may teach the agreed rule with that caveat, but cannot claim existing code or tests already prove it. Check the implementation and tests again at lesson-writing time.

Other prominent gaps to carry into lessons: detailed close-worker selection, permissions and lock order need review; the SSE freshness protocol is not implemented or accepted; local synthetic authentication does not prove production identity or host trust; staff and bidder screens are only partly connected; and the agreed EC2 topology is not a deployed or production-ready implementation. The active feature and historical evidence and architecture status guide contain further limitations and may change.

## Lesson template

1. **Question and outcome:** what the learner will explain or do, and prerequisites.
2. **Mental model:** a small diagram with a text equivalent and defined vocabulary.
3. **Worked example:** one step in the fictional auction, including what can go wrong.
4. **Trace it:** ordered links to the relevant UI, route, authorization, database and tests where applicable; give a revision or checked date.
5. **Status and limits:** label individual claims and link to the active feature or historical evidence. Name unresolved differences alongside the affected explanation.
6. **Check understanding:** a few prediction or explanation questions followed by answers and reasoning.
7. **Go deeper:** targeted links to the governing specifications and next lesson.

Use labels as factual descriptions with evidence: **agreed direction** for a recorded decision, **proposed/open review** for unapproved details, **implemented** for observed code, **verified** for a specific recorded check and environment, and **accepted** only for explicit acceptance. A feature may have several different statuses at once. Neither a label nor a passing test implies production readiness.

## Stage 1 review and next step

The map and sample claim have been checked against the active feature and historical evidence, architecture status guide and named repository paths. It is an initial editorial inventory; detailed code traces and expert or learner review remain to be done within later stages. Next: Stage 2, the local Docusaurus foundation, subject to the work plan's checks and without deployment.
