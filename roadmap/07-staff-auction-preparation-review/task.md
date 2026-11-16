> **Task:** 07 - Review the next staff auction-preparation increment.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-15-first-journey-plan.md`, `docs/evidence/2026-11-15-local-synthetic-identity-progress.md`. Inspect relevant staff frontend, API, authorization and tests surgically.

## Outcome

Produce a reviewable, narrowly scoped proposal for the first real staff auction-preparation increment using the existing local synthetic identity path. Identify the smallest useful end-to-end operation, its prerequisites, authorization, tenant and audit boundaries, and how persistence and negative cases would be demonstrated. The synthetic session is a local testing seam, not completion of production authentication or approval of a client pilot.

## Boundaries

This is review and planning only. Do not implement product behavior, change database schema, RLS, roles, authorization or routes, or deploy. Preserve existing staff prototype and avoid changes to bid/close transactions, auction lifecycle rules and infrastructure. Identify any hard-stop review before proposing an implementation and identify unavailable operations honestly. Do not assume the production session design is resolved or that prototype actions are durable.

## Evidence and handoff

Document the observed existing path, the proposed operation and changed files, risks, dependencies, tests and local browser/database/audit checks. Name decisions requiring user review and whether the increment can proceed independently of production identity. Record a dated review, update the status and next task, run `npm run docs:status-check` and propose a commit message.
