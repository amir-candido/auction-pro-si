# AuctionPro Current Status

## Current Task

AuctionPro is a single-tenant auction web app with provider-operated deployments: one EC2 instance per client in the provider's AWS account, with PostgreSQL and application components running in Docker containers. Existing tenant and RLS controls remain in place. AWS Marketplace is not planned. The architecture direction and extraction inventory are recorded; the isolated local baseline and its triage are recorded in dated evidence files. The user accepted the identity review proposals; the synthetic first-journey plan is recorded. The user approved a local synthetic identity path while retaining Cognito for production. The next task wires that isolated local path using existing test authentication; the production session, origin and stream credential decisions remain open. Production account, isolation, recovery and cost decisions remain open. No production infrastructure or AWS deployment is authorized by this direction alone. The former
AWS topology ADR has been retired; the deployment decision and canonical specifications own its
still-applicable requirements.

The product vision describes intended outcomes, not implementation or verification status.

## Paused Work

The former frontend integration track is paused; its task 03 integration proposal was not implemented. The staff prototype and authenticated app remain separate; the newer bidder UI is primarily demo state and authenticated browser verification is pending. Focused staff TSX typechecking passes in CI; the prototype date-time control still needs browser verification.

Slice 25 post-auction settlement is paused and not accepted; prompt 17 is its resumption point. Staff summary/digest email failed with SES 403; cause remains unresolved. Authenticated browser actions, terminal-job retention, and deployed failure/stale-lease/rollback verification remain open. Do not claim staff or inbox delivery from winner-message SES acceptance, or create another fixture without new evidence. An unsent support draft exists; external submission requires explicit authorization. Remediation Sprint 2 is closed; hardening remains trigger-based.

Database migration review verification is deferred to hardening task 15 and is a production sign-off gate. Findings and remedies require verification and the existing high-risk reviews.

## Environment And Risks

The disposable dev stack was deleted. Approved dev identity is account `373130539423`, profile `devAdmin`, region `us-east-1`; prior deployment authorization does not carry into a new session. Deployed commands are user-operated by default. Preserve existing uncommitted email-worker diagnostic and test changes. Do not run fixture-creating tests against shared dev with scheduled workers active.

The selected deployment direction supersedes the earlier deployment topology for these client installations; detailed infrastructure/security review and an implementation plan remain required. The product is not yet verified production-ready. The approved disposable dev account is not automatically approved for real client data.

PostgreSQL remains authoritative. The user selected SSE refresh hints and HTTP snapshot recovery without periodic client polling or WebSockets; scheduled server-side workers remain necessary. Existing code still contains both legacy mechanisms; SSE is not implemented. Slice 20 browser/staff visual checks remain pending; Slices 21–23 are otherwise accepted. Both AI panels are disabled UI previews and do not authorize an AI assistant. User preferences: avoid repeated local-preview notices in staff UI; keep the bidder's subtle focus border without thick outline, box-shadow or decorative outlines.

An untriaged legacy WebSocket hint contract mismatch is recorded as LIVE-1; its runtime impact depends on frontend wiring. A reviewed SSE implementation remains outstanding. The API baseline had 193 passes and one database-name assertion failure; the individual test passed with its expected database name, but a full clean API rerun remains outstanding. Ordered state-carrying SSE events are not approved by the refresh-hint direction.

## Next Task File

```text
roadmap/06-local-synthetic-identity/task.md
```

## Required Reads

```text
AGENTS.md
docs/CURRENT_STATUS.md
roadmap/06-local-synthetic-identity/task.md
```

Supporting reads belong in the task file. Run `npm run docs:status-check` after updates.

## Hard Stops

Request review before changing RLS, database roles, auth middleware, bid/close functions, readiness/soft-close logic, worker grants, SECURITY DEFINER functions, existing audit/lot/registration schema, outbox behavior, API route exposure, infrastructure, auction schema/status transitions, or deployed AWS. Use approved secret handling and dev verification rules in AGENTS.md.
