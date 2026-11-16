> **Task:** 01 - Establish and record the clean local baseline.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/decisions/single-instance-extraction-inventory.md`, `roadmap/capability-acceptance-matrix.md`, `README.md`. Inspect scripts and test prerequisites selectively before running them.

## Outcome and capability links

Establish reproducible evidence for this extraction in a fresh, isolated local environment with synthetic data. Advances C01 and establishes starting evidence for C02, C03 and existing auction-critical behavior; it does not accept any capability or establish production readiness.

## Preconditions and boundaries

- Inventory the working tree and preserve existing changes, including email-worker diagnostics and tests. Do not assume an untracked file is disposable or initialize a commit without instruction. Record the source revision if available and describe uncommitted state without exposing secrets.
- Use a dedicated local PostgreSQL 16 database and disposable test resources. Inspect `docker-compose.yml`, scripts and test setup before running: the default fixed container name, port and named volume may already be in use. Avoid overwriting, connecting to, resetting or deleting existing data. Never point tests at shared or deployed dev. Use synthetic data only.
- No AWS commands, real client data, production infrastructure, security boundary changes or fixture-creating tests against shared dev. Follow AGENTS.md high-risk review stops. Do not fix failures by weakening tests, RLS, roles or transaction behavior.

## Work

1. Record OS/tool versions and prerequisites, source state, dependency installation method and local resource isolation. Check lockfile and package-specific prerequisites; use the documented clean install if feasible.
2. Inspect the migration, role setup, verification and seed scripts to determine exact local-only configuration and intended order. Prepare separate migrator, app and worker roles as supported. Apply the complete ordered migration chain to a fresh database, verify roles and grants using existing checks, and seed only supported synthetic fixtures. Record any missing local tooling or unsafe assumptions.
3. Run applicable staff and bidder builds, staff typecheck, API, staff and database tests. Identify other relevant available checks, including RLS, tenant context, bidding, closing and concurrency coverage. Inspect environment prerequisites and test behavior first; do not claim a category passed merely because a subset did. Record each command, outcome, failure, skip and reason, including unavailable services or tests dependent on the retired topology.
4. Where safely possible, demonstrate existing local paths and distinguish a build or helper test from a wired authenticated browser journey. Do not imply demo UI actions reach the real API. Record the state of browser, worker, SSE and email verification without expanding this task into implementation.
5. Produce a dated evidence record under `docs/` with environment, source state, reproducible commands and results, limitations, resource cleanup and actionable findings. Redact credentials, tokens, private URLs and sensitive data. Update local setup documentation only for verified instructions; preserve existing findings and review requirements.
6. Stop local processes you started and clean up only resources known to be created for this task. Preserve evidence and do not remove pre-existing volumes or data. If safe isolation cannot be established, record the blocker rather than proceeding against an unknown database.

## Completion and handoff

Evidence covers each applicable check or explicitly records its blocker; another developer can understand and reproduce the safe setup. Failures remain visible and are not relabeled as passes. Route findings to task 02, update `docs/CURRENT_STATUS.md` to that task, and run `npm run docs:status-check`. No AWS or production acceptance is implied.
