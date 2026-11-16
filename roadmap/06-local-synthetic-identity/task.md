> **Task:** 06 - Wire a safe local synthetic identity path.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-15-local-synthetic-identity.md`, `docs/evidence/2026-11-15-local-baseline.md`, `docs/evidence/2026-11-15-identity-isolation-review.md`. Inspect affected frontend, API and test code surgically. For the in-progress implementation and remaining verification, read `docs/evidence/2026-11-15-local-synthetic-identity-progress.md`.

## Outcome

Use the user-approved local-only synthetic identity direction to enable the actual local staff and bidder app paths to present a synthetic bearer identity to the existing API, without replacing Cognito or weakening authorization. Demonstrate available authenticated reads against a disposable synthetic database. This does not implement a real Cognito session, a complete auction journey, SSE, or production deployment.

## Work and boundaries

Follow the concrete design: existing one-subject-per-actor API bypass, distinct operator-supplied synthetic tokens, explicit development mode and loopback checks, in-memory browser state, isolated database, no new authentication API or provider. Preserve tenant resolution, identity lookup, role checks and RLS. Implement only applicable frontend wiring, synthetic fixture support and meaningful tests. Do not touch the pre-existing local PostgreSQL container or volume. Select the real staff app without removing its prototype. Label local UI honestly; preserve unavailable actions. Restrict the existing staff local bearer entry to the explicit safe local mode.

Review required before modifying auth middleware, API route exposure, schema, RLS, roles, infrastructure, worker grants, bid/close rules or other listed hard-stop areas. If the increment cannot be achieved within its boundaries, prepare the concrete change for review and stop; do not broaden the bypass. Do not embed test bearer tokens in browser bundles or log them.

## Verification and handoff

Run relevant frontend tests/builds, real local browser checks and applicable API/DB negative authorization tests against a dedicated synthetic cluster. Prove wrong/missing credentials, inactive membership, tenant and bidder isolation, logout, bypass rejection outside local/test, and frontend rejection outside explicit loopback development mode. Identify actual browser, mocked and bypass coverage separately. Do not claim Cognito, PKCE or production security verification. Stop and clean up only resources created for this task. Record commands, evidence and limitations, update the handoff, run `npm run docs:status-check` and propose a commit message.
