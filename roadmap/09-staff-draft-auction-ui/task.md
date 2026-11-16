> **Task:** 09 - Wire staff draft-auction creation.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-15-staff-auction-preparation-review.md`, `docs/evidence/2026-11-15-draft-auction-authorization.md`. Inspect the actual staff app, existing request contract and focused API tests surgically.

## Outcome

Allow an authorized staff user to create one draft auction through the existing API and read it back in the actual staff app. Use the approved local synthetic identity path for local verification while production session design remains open. Clearly identify the result as a draft.

## Scope and boundaries

Use the selected authorized tenant and existing authenticated API client. Keep input and time handling safe: use an explicit supported timezone and unambiguous offset-bearing instants; reject ambiguous or invalid local times instead of silently shifting them. Show useful errors and in-flight state, prevent duplicate in-flight submission, and on an uncertain response instruct the user to check existing drafts before retrying. Do not invent close settings or imply publication. Preserve the prototype. No lot management, publication, opening, schema, authentication, route, RLS, roles, infrastructure or lifecycle changes are authorized. Stop for review on any hard-stop change.

## Verification and handoff

Add meaningful client tests for tenant and payload handling, time conversion/invalid times, request errors, loading and uncertain outcomes. On a dedicated synthetic local cluster, exercise the real browser flow and verify after reload that the server returns the draft and that the matching database configuration and audit events exist. Use existing API tests for authorization, and report browser versus synthetic-bypass coverage separately. Run relevant frontend checks, clean up task-created resources, document limitations, update the status and next task, run `npm run docs:status-check` and propose a commit message.
