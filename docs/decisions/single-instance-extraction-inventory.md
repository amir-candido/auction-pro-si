# Single-instance extraction inventory

Initial inventory, 2026-11-15. Source inspection only; no deployed behavior or real-client readiness is
implied. The new repository is an extraction baseline, not a completed server deployment.

| Component | Evidence and extraction decision | Adaptation and verification |
| --- | --- | --- |
| API | `apps/api/src/index.ts` starts the Node HTTP server; `api-app.ts` imports shared configuration, auth, database, routes and broadcast wakeups. Keep API source and API tests together. | Review environment configuration, trusted host, CORS, auth, credentials and proxy exposure; run unit/integration and negative authorization tests. |
| Database | `packages/db/migrations` contains ordered migrations through 070, including RLS, bid/close functions, outboxes and paused settlement schema. Later migrations can depend on earlier ones. Keep the complete sequence, role/setup scripts and database tests. | Preserve checksums, roles, privileges and RLS; test a clean PostgreSQL 16 migration and auction-critical concurrency. Existing settlement schema is not acceptance or permission to enable settlement. |
| Workers | Close and email handlers expect Lambda-style context and support role-specific database URLs; email uses SES. The close worker also publishes broadcast wakeups. | Design reviewed non-Lambda scheduling, overlap/restart/retry behavior, role separation and failure tests. The SES 403 remains unresolved. |
| AWS integrations | API and worker modules use Cognito/JWKS, S3, Secrets Manager, SES and EventBridge; broadcast components also use DynamoDB and API Gateway Management API. | Inventory actual configured runtime paths and IAM; preserve private proof access. Do not assume removing Lambda removes all AWS dependencies. |
| Live updates | Migration 055 queues broadcast rows during bids/closing even if `BROADCAST_EVENT_BUS_NAME` is unset; `broadcast-wakeup.ts` skips the EventBridge call in that case. Legacy clients contain polling and WebSocket helpers. LIVE-1 records worker `event_type` vs client `type` mismatch, with runtime impact dependent on wiring. | SSE is the selected target but is not implemented. Review authorization, actual UI wiring, reconnect and snapshot recovery, delivery health and bounded outbox retention before relying on it; remove legacy paths only after their replacements are verified. |
| Staff frontend | `apps/staff-web` includes authenticated app and a separate prototype; Hosted UI callback is documented as unfinished. | Preserve both for convergence; verify actual authenticated browser journeys rather than treating prototype as live. |
| Bidder frontend | `apps/bidder-web` defaults to demo state; API mode supports public reads but not real authenticated bidding in the newer UI. | Preserve source and tests; implement and verify each real journey later. Demo actions are not production features. |
| Tooling | Root configuration and shared/domain packages are needed by imports, builds and tests; database tests rely on `scripts/db-env.js` and other database scripts. Some root tests assert old CDK/slice layout. | Keep necessary tooling and migration scripts; do not present old CDK-dependent root checks as standalone tests. Verify builds and tests in the extracted tree. |

Extraction should exclude `.git`, AWS configuration, environment secrets, local data, generated
artifacts, dependency directories, logs, and previous dev infrastructure. Preserve canonical
auction, RLS and transaction specifications and the active design and risks. Source migration and
tests are copied intact rather than rewriting security or auction rules. Existing documentation may
describe the old deployment and must be read alongside the agreed single-instance decision.

Recommended next task: establish and verify a clean local baseline in the new repository, including
dependency installation, isolated PostgreSQL setup and role/RLS/transaction tests, before adapting
the workers or exposing any infrastructure. All high-risk review and deployed-AWS gates remain.
