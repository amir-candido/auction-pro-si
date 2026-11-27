# AuctionPro developer learning site: work plan

## Purpose and scope

Create a local Docusaurus site that helps a junior developer build an intimate, accurate understanding of AuctionPro: its product rules, request flows, database, security boundaries, deployment direction, operations and code. The site is a teaching companion to the repository, not a replacement for its specifications or feature artifacts.

This plan is not authorization to change product behavior, infrastructure or deployment. Site hosting and publication are not included; decide them separately. The shell and lessons are implemented locally; their current status and remaining reviews are recorded below.

Tenant-aware lessons and historical work entries describe the existing implementation. The approved
target removes the tenant model; maintain the current controls until replacements are verified. The
active Spec Kit feature selects current product work, including this transition.

**Success:** a new developer can trace a user action from browser to database and back, explain the main correctness and isolation boundaries, investigate a representative failure, and distinguish an agreed design from implemented, verified or accepted behavior.

## Teaching and accuracy principles

- Follow one fictional auction, its lots, staff and bidders across lessons. Use synthetic data only.
- Introduce the product problem first, then a mental model, a worked example, the relevant code and tests, failure cases, and a short understanding check with answers.
- Use small diagrams and progressive disclosure; define unfamiliar terms before relying on them. Provide accessible text explanations for diagrams and avoid making color the only carrier of meaning.
- Label claims at the point of use: **agreed direction**, **proposed/open review**, **implemented**, **verified** or **accepted**, as supported by evidence. These describe different things and can coexist for a single feature.
- Link to the exact relevant source, test or evidence, with a checked-as-of revision or date for substantial code walkthroughs. Explain discrepancies; do not resolve open questions by assuming code or examples are correct.
- Keep the [active feature](../specs/001-tenant-free-transition/spec.md) authoritative for current work and verification status, [architecture overview](../docs/Architecture.md) for status and deployment direction, and linked subject specifications for their stated scope. Follow the overview's precedence and unresolved-question guidance.
- Favor short, connected lessons over copying large canonical documents. Keep reference links and an update process so lessons can be maintained as the project changes.

## Stage 1 — Inventory and learning map

**Outcome:** a reviewed outline and evidence map showing what will be taught and where its claims come from.

- Inventory the repository structure, application entry points, database migrations and tests, architecture specifications and historical evidence relevant to the planned lessons.
- Map the proposed learning path and shared synthetic example; identify prerequisites and terms requiring introductory explanations.
- Record important gaps and conflicts, including bid decision timing and locks, close-worker implementation, live-update freshness, identity and deployment review, and partly connected frontends. Clearly separate legacy code from the target direction.
- Define a repeatable page template, status labels, citation convention and a manageable lesson size.

**Checks:** trace a sample claim to both its reference and current status; review the outline against the intended learner outcomes. Do not present the inventory as an audit or release acceptance.

## Stage 2 — Local Docusaurus foundation

**Outcome:** a locally runnable, accessible documentation shell in this folder, ready for incremental lessons.

- Select compatible Docusaurus and Node versions after checking project requirements; document prerequisites and exact install, development and build commands.
- Set up navigation, search approach appropriate to a local static site, a glossary location and the agreed lesson template. Keep site dependencies and generated files appropriately isolated from application code.
- Add a landing page, guide to reading status labels, and an introductory navigation map. Establish basic responsive and keyboard-accessible presentation.
- Do not register, publish or deploy the site as part of this stage.

**Checks:** clean installation and production build; local smoke test of navigation, links, responsive layout and keyboard use. Record the environment and any unavailable browser checks.

## Stage 3 — Product and end-to-end foundations

**Outcome:** a newcomer can describe the intended auction journey and follow a basic request through the system.

- Write welcome, glossary, system overview and repository tour pages.
- Introduce auctions, lots, staff, bidders, registration, readiness and outcomes using the shared example.
- Trace a public catalogue request and a staff request from browser through API, authorization and PostgreSQL to response; distinguish identity from permission.
- Identify demo versus connected UI paths and distinguish current implementation from planned behavior.

**Checks:** walk the cited code paths and relevant tests; check diagrams and internal links; build the site. A reader should be able to locate each step without relying on undocumented assumptions.

## Stage 4 — Auction correctness and database

**Outcome:** a newcomer can explain the critical data and transaction boundaries and reason about common concurrency failures.

- Add a grouped entity map, tenant-aware keys, database roles, RLS and transaction-local context, migration and test-reading lessons.
- Teach bidder readiness, bid amounts, winning-lot limits, idempotency, transactions and locks through worked examples.
- Trace bid placement and closing, including server decision time, effective deadlines, derived finalizing, soft close, audit and outbox. Cover competing bids, retries and worker delay.
- Link the current bid and close contracts and identify open review and implementation gaps directly beside affected explanations. Present diagrams as explanatory models, not executable lock protocols.

**Checks:** reconcile each critical claim with the subject specification, actual migrations/tests and feature artifacts; flag differences rather than conceal them. Request appropriate human review of correctness-sensitive teaching before treating it as authoritative; run the site build and link checks.

## Stage 5 — Security, AWS and operations

**Outcome:** a newcomer can explain the intended client deployment, trust boundaries and operational failure paths.

- Teach the agreed per-client EC2 and database direction, reverse proxy, containers, EBS, Cognito, private S3, SES and reviewed administration; distinguish planned topology from this extraction's actual capabilities.
- Explain current legacy tenant controls and target staff and bidder authorization, host trust, private proof access, secrets and least privilege using concrete threat scenarios.
- Explain close and email worker operation, outbox retries, monitoring, backups, WAL and restore. Identify unresolved infrastructure and recovery decisions.
- Describe the former serverless and legacy live-update mechanisms as historical or existing code where relevant, not the approved target. Explain the agreed SSE and snapshot direction and open freshness review.

**Checks:** cross-check service roles and status against the architecture and feature artifacts, and seek relevant security/operations review. No AWS deployment or deployed verification is implied; build and check links.

## Stage 6 — Guided labs and troubleshooting

**Outcome:** a developer can safely explore the actual repository and explain what their observations prove.

- Create synthetic-only local labs for setup, following a request, inspecting a migration and reading representative isolation and transaction tests.
- Add guided failure investigations for stale snapshots, a rejected request, transaction rollback, delayed closing and an email backlog, using safe examples and existing local capabilities.
- Provide expected observations, cleanup, common setup failures and limits; distinguish local test identity from production Cognito and real deployment verification.
- Add a small, low-risk first-change exercise with test and review guidance. Avoid requiring real client data, secrets, deployed AWS commands or irreversible actions.

**Checks:** run each lab from documented prerequisites in an isolated local environment where feasible; record commands, results, cleanup and skipped checks. Have a novice follow at least one lab without the author's help and revise observed sticking points.

## Stage 7 — Review, usability and maintenance

**Outcome:** the site is coherent, verifiable and maintainable as the project evolves.

- Review navigation, glossary, understanding checks, answers and cross-links across the full learning path; ensure failure cases and current-status caveats are visible where needed.
- Check accessibility, responsive layout, broken links, spelling and production build. Verify diagrams have text equivalents.
- Ask a new developer to explain a request, the current and target data boundaries, a concurrent bid scenario and one operational failure using the site; revise based on findings. Obtain subject review for high-risk content.
- Document ownership, how to update lessons when code or status changes, and a periodic link/status review. Record known gaps and decide separately whether and how to host the site.

**Checks:** record build and link results, browser/accessibility checks, learner and subject-review findings, and unresolved issues. Completion of the site does not imply product or deployment acceptance.

## Proposed navigation

1. **Start here:** welcome, how to use the guide, glossary, system picture.
2. **Follow a request:** browser-to-API, catalogue, staff and bidder requests, bidding, closing, proof and notifications.
3. **Auction domain:** lifecycle, readiness, amounts, limits, time, soft close and freshness.
4. **Database and correctness:** entity map, keys, RLS, transactions, locks, idempotency, migrations, audit and outbox.
5. **AWS and operations:** topology, service roles, domains, security, workers, monitoring, backups and historical architecture.
6. **Applications and repository:** staff and bidder UI, API, workers and code map.
7. **Labs and troubleshooting:** local setup, code tracing, tests, failure investigations and first change.
8. **Reference:** glossary, source map, status and decision index, and common misconceptions.

## Execution and status

Stages are ordered and can be delivered in bounded increments. Before each stage, check the active feature and historical evidence and relevant source status; record site progress and outstanding checks in this plan. Product work remains governed by the active feature priorities and review rules. This plan is a proposal for the learning site, not a change to those priorities.

**Current state:** Stage 1 has an initial [learning map and source inventory](LEARNING_MAP.md), including a checked sample claim. Detailed code traces and learner/subject review remain open. Stage 2 has a local Docusaurus shell, introductory pages and locked dependencies; clean `npm ci` and build passed with Node 24.17.0. Browser navigation, responsive and keyboard checks remain open: the browser access host was unavailable. The attempted local development server was stopped. Stages 3–6 have a connected set of introductory lessons and synthetic investigations, including closing and freshness; deeper coverage, database lab execution, and expert/learner review remain open. Stage 7 has initial maintenance guidance but its independent reviews and usability checks remain open. The existing bidder refresh browser checks remain the current product task.

### 2026-11-17 learning-path increment

**Mode:** Build. Expanded the starter path with synthetic decision scenarios, readiness and private-evidence boundaries, transaction/test reading, operational failure investigations, read-only labs and a glossary. Added maintenance guidance and updated the landing page. Sources were checked selectively against the working tree and active feature and historical evidence; examples are teaching models, not integrated journey evidence. No product, infrastructure or planning changes were made by this increment.

**Checks:** Node 24.17.0; the three read-only `rg` searches in the migration and test labs ran successfully. The site production build and root `npm run docs:status-check` passed. Docusaurus reported a non-fatal update-check failure because its local config store was inaccessible; the build exited successfully. Browser, responsive and keyboard review were explicitly deferred to the user; no browser acceptance is claimed. The optional database lab was not run: it needs a separately established disposable PostgreSQL environment. No deployed AWS commands or real data were used.

**Outstanding:** the site remains a working learning path, not a completed review. Detailed source links and walkthroughs across all lessons need a systematic accuracy and link review, especially bid/close timing and locks, proof access, identity and recovery. A subject expert must review correctness and security/operations content; a novice must independently try a lab. Responsive, keyboard and accessibility review, spelling, and browser navigation remain open. Full local setup and database lab execution, ownership and review cadence, and hosting decisions remain open. The existing active Spec Kit feature remains authoritative; all release acceptance checks remain separate.

### 2026-11-17 source-trace review increment

**Mode:** Improve. Checked the public-list and bidder-registration route ordering, the staff membership helper, representative public-list and transaction-context test assertions, and bid-function replacement trail. Clarified that staff context is set before the membership query but is not authorization, and explained the present `now()` timing gap alongside the agreed decision rule. The public-request lab search was run; its independent novice walkthrough remains open. A filesystem check found no missing repository paths among the literal inline paths matching the main source directories in lessons; this does not validate anchors, claim accuracy or dynamic paths. Human subject review remains necessary. Browser review remains deferred to the user. The then-current product plan was not changed.

**Verification:** `npm run build --prefix docs-site` and `npm run docs:status-check` passed on Node 24.17.0. The build again reported a non-fatal local update-check failure. No application or database tests were run in this documentation review.

### 2026-11-17 closing and freshness increment

**Mode:** Build. Added dedicated closing-worker and freshness lessons with code-to-contract comparisons, failure scenarios and understanding checks. The closing lesson distinguishes the existing batch function from the agreed independent transaction model; the freshness lesson distinguishes the tested refresh controller from the unimplemented checkpoint direction. Cross-linked both from the bid lesson. Corrected stale plan wording; product and feature artifacts files were not changed.

**Checks:** `node --experimental-strip-types --test apps/bidder-web/tests/lot-refresh.test.ts apps/api/tests/close-worker.test.ts` passed on Node 24.17.0 (two test files, no failures). These are focused controller and worker tests, not database concurrency, scheduling, browser, delivery or release evidence. Production build and status-check results follow below. Subject and novice review, optional disposable-database lab, browser/accessibility review and other previously recorded gaps remain open.

**Build and status:** `npm run build --prefix docs-site` and `npm run docs:status-check` passed. The Docusaurus update check reported its existing non-fatal local config-store access failure.

### 2026-11-17 operations and recovery increment

**Mode:** Build. Added notification/outbox and restore lessons with synthetic failures, source trails, explicit evidence limits and unresolved recovery decisions. Linked them from deployment and failure paths. No product, infrastructure or feature artifacts files were changed.

**Checks:** `node --experimental-strip-types --test apps/api/tests/email-worker.test.ts` passed on Node 24.17.0. This uses stubs and is not SES or inbox verification. The recovery investigation is a read-only thought exercise; no restore or deployed command was run. Build and status results follow. Subject and novice review, database lab execution, browser/accessibility checks, ownership and hosting decisions remain open.

**Build and status:** `npm run build --prefix docs-site` and `npm run docs:status-check` passed; the Docusaurus update check again reported a non-fatal local config-store access failure.

### 2026-11-17 application modes and test lab increment

**Mode:** Build. Added an application-modes lesson grounded in the bidder and staff entry points and READMEs, including the limits of sample data, local synthetic identity and connected screens. Added a runnable database-free refresh test lab with expected observations and cleanup, and linked the lesson from the repository tour. No product planning or product changes.

**Checks:** `node --experimental-strip-types --test apps/bidder-web/tests/lot-refresh.test.ts` passed on Node 24.17.0. This exercises synthetic controller behavior, not a browser, API, SSE or release acceptance. An independent novice walkthrough, subject review, disposable-database lab, browser/accessibility checks and ownership/hosting decisions remain open. Build and status results follow.

**Build and status:** `npm run build --prefix docs-site` and `npm run docs:status-check` passed; the Docusaurus update check again reported a non-fatal local config-store access failure.

### 2026-11-17 tenant-boundary walkthrough increment

**Mode:** Build. Added a concrete walkthrough of initial tenant-aware profile/registration keys, RLS policy expressions and synthetic test-table assertions, with the limits of each. Linked it from database isolation. Checked the named migration and test with read-only searches; later migrations and table-specific policies must still be examined before extrapolating. No database tests or product changes were made. Subject review, independent novice walkthrough, disposable-database lab, browser/accessibility checks and ownership/hosting decisions remain open. Build and status results follow.

**Build and status:** `npm run build --prefix docs-site` and `npm run docs:status-check` passed on Node 24.17.0. Docusaurus again reported a non-fatal update-check failure caused by local config-store access.

### 2026-11-17 navigation review increment

**Mode:** Improve. Replaced the autogenerated sidebar, whose duplicate positions could produce an unclear sequence, with explicit groups ordered from product and requests through correctness, operations and practice. Updated the landing page and README. A local inventory found all lesson IDs in the sidebar and no unmatched IDs; a limited existence check found no missing literal repository paths in inline code. These checks do not validate source claims, anchors or browser behavior.

**Checks:** the production build and root `npm run docs:status-check` passed on Node 24.17.0; Docusaurus's update check again reported a non-fatal local config-store access failure. Browser navigation, responsive, keyboard and accessibility review remain deferred to the user. Independent learner and correctness/security/operations subject review, the optional disposable-database lab, fuller source review, maintenance ownership and hosting remain open. No product planning changes or deployed commands.

### Dark mode

**Mode:** Improve. Enabled the theme switch, configured dark as the fallback while respecting the system preference, and supplied the dark primary color scale. The production build and `npm run docs:status-check` passed on Node 24.17.0; the update check reported its non-fatal local config-store access failure. Browser, contrast and keyboard review remain deferred to the user. The then-current product plan was unchanged.
