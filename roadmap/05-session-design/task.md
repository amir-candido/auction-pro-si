> **Task:** 05 - Prepare a concrete local-first browser identity and session design for review.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-15-identity-isolation-review.md`, `docs/evidence/2026-11-15-first-journey-plan.md`, `docs/decisions/single-instance-client-deployment.md`. Inspect current auth, browser entry points, configuration and tests surgically.

## Outcome

Produce a specific implementation proposal for separate staff and bidder sign-in and a safe synthetic local integration path, addressing C02, C04 and prerequisites for C06–C08. User acceptance of the identity review's principles is recorded; alternatives for session storage, origin and stream credentials were not selected by that acceptance. This task is design only; no changes to auth middleware, route exposure, infrastructure or RLS.

## Work

1. Recommend one session architecture and an alternative with tradeoffs. Specify browser, API, Cognito authorization-code + PKCE, one-time state, nonce where applicable, redirect handling, token/session lifetime, refresh, sign-out, storage, CSRF and XSS controls, and safe error/logging behavior. Identify the maintained integration and version to evaluate; do not introduce a dependency during this task. Distinguish the proposed local test setup from production callbacks and client domains.
2. Specify exact trust boundaries and per-request authorization: existing pool + subject mapping, active user, tenant/host resolution, membership/role, bidder profile and registration, expiry and revocation, cross-tenant/cross-user cases, and session cleanup. State what happens when a user or membership changes while a token remains valid. Preserve existing tenant context and database rules.
3. Define the staff and bidder browser paths, integration seams, expected files, tests, synthetic fixtures, acceptance evidence, migration from the current prototype/demo paths and fallback when an identity provider is unavailable. No real credentials or shared dev fixture operations. Identify a safe local synthetic test strategy without falsely calling a bypass Cognito verification.
4. Explain interaction with the separately reviewed SSE credential approach, without deciding the SSE design implicitly. State production proxy/domain/infrastructure dependencies, open choices and high-risk review scope. Prepare a bounded implementation task with explicit prerequisites and a reviewer-ready change list; do not implement restricted changes as part of this task.
5. Present the concrete recommendation for human review. Record decisions actually made and remaining alternatives without treating elapsed time or review completion as approval.

## Exit and handoff

A dated decision artifact is reviewable, with tests and a scoped next task. Update `docs/CURRENT_STATUS.md` to the next dependency-ready task and run `npm run docs:status-check`. Do not claim a real browser identity flow, security acceptance or production readiness from the proposal.
