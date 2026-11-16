> **Task:** 11 - Connect the Cloudscape staff auction list and detail.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-16-connected-screen-plan.md`, `docs/evidence/2026-11-15-local-synthetic-identity-progress.md`, and `roadmap/09-staff-draft-auction-ui/task.md`. Inspect the staff prototype, authenticated app, auction contract and focused tests surgically.

## Outcome

An authorized synthetic staff user can browse the existing server-backed auction list and detail in the intended Cloudscape design, with clear loading, empty, unavailable and denied states. This advances C02, C05 and C13 without claiming acceptance. Preserve the existing draft-create entry and behavior; Task 09's deferred browser persistence/configuration/audit and loading/double-submit checks remain deferred until screens are connected.

## Scope and verification

Use the actual authenticated app, existing selected authorized tenant and existing list/detail client contracts. Adapt the prototype's relevant visual components without bringing sample records into real views. Clear selection and stale data on tenant changes; handle out-of-order requests and failed refresh safely. Keep other prototype actions and unsupported screens unavailable rather than suggesting they operate. Do not change authentication, authorization, API routes, schema, lifecycle, infrastructure or production identity; stop for the applicable review if needed. Do not introduce network polling.

Add focused tests for tenant selection, request races and loading/empty/error/denied display as appropriate; run staff tests, typecheck and build. Review actual connected UI locally using a dedicated synthetic database and approved local bypass, with seeded/empty data, detail, tenant switch and failure; record exact environment, result and cleanup. If browser control is unavailable, record that limitation and do not claim browser verification. Do not run the deferred Task 09 draft-create checks in this task. Update the short handoff and next task only on completion, run `npm run docs:status-check`, and propose a commit message.
