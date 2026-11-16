# Local baseline evidence — 2026-11-15

Scope: synthetic local extraction baseline, not capability acceptance or production verification. The first source inventory showed the extraction as untracked; a subsequent check during this task showed revision `63de563ba30905a784409b17034995c0a6adfad8` (`initial commit`) and a clean `git status --short --untracked-files=all`. No commit was made by this task, and no existing diagnostics or tests were removed. OS Linux Mint 22.3 x86_64, Node 24.17.0, npm 11.13.0, Docker 29.9.3, psql 16.15. PostgreSQL image `postgres:16-alpine`, locally cached image ID prefix `e013e867e712`.

## Isolation and setup

The default Compose stack uses a fixed name, port 5432 and named volume and was not used. The sandbox denied Docker socket access and native esbuild execution; the authorized unsandboxed local commands worked. No local PostgreSQL server binaries were available. `npm ci --offline --no-audit --no-fund` initially failed in the sandbox at esbuild with EPERM; the same command outside it passed, adding 217 packages from cache. Staff and bidder packages use the root installation.

A disposable container, `auctionpro-baseline-20261115`, used its own container filesystem, an ephemeral loopback-only port (32768 in this run), and synthetic credentials. No existing volume or database was used. Reproduce only after confirming the name is free; use the assigned port instead of 32768:

```sh
docker run -d --rm --name auctionpro-baseline-20261115 --network bridge -p 127.0.0.1::5432 -e POSTGRES_DB=auctionpro_baseline -e POSTGRES_USER=baseline_admin -e POSTGRES_PASSWORD=baseline_synthetic_only postgres:16-alpine
docker port auctionpro-baseline-20261115 5432/tcp
export DB_ADMIN_URL='postgresql://baseline_admin:baseline_synthetic_only@127.0.0.1:32768/auctionpro_baseline'
export MIGRATOR_DATABASE_URL='postgresql://auctionpro_migrator:local_migrator_password@127.0.0.1:32768/auctionpro_baseline'
export DATABASE_URL='postgresql://auctionpro_app:local_password@127.0.0.1:32768/auctionpro_baseline'
export API_DATABASE_URL="$DATABASE_URL"
export WORKER_DATABASE_URL='postgresql://auctionpro_worker:local_worker_password@127.0.0.1:32768/auctionpro_baseline'
npm run db:setup:roles
npm run db:migrate
npm run db:verify:roles
npm run db:seed
npm run test:db
npm run test:api
docker stop auctionpro-baseline-20261115
```

These credentials are disposable examples only. The scripts also load root `.env` and `.env.example` if present; inspect them and ensure no unrelated connection variables or staff seed overrides are present. Role setup changes cluster-wide roles, so use a new cluster, not merely a new database on an existing server. Run fixture-creating suites sequentially. Container startup may need a readiness wait before role setup.

## Results

- `npm run db:setup:roles`: passed; migrator, app, worker and no-login function-owner roles configured.
- `npm run db:migrate`: passed, all 70 ordered migrations applied to a fresh database. This does not prove upgrades from existing installations or complete migration review.
- `npm run db:verify:roles`: passed its existing role, schema privilege, ownership and worker table-access checks.
- `npm run db:seed`: passed synthetic tenant and development staff seed.
- `npm run test:db`: 143 passed, 0 failed, 0 skipped. Includes tests of RLS and missing/cross-tenant context, context reset, bid idempotency and concurrency, close and soft-close behavior. This is the suite's coverage, not a comprehensive security review.
- `npm run build:staff-web`: passed; Vite warned that a minified chunk exceeds 500 kB.
- `npm run build:bidder-web`: passed including its TypeScript check.
- `npm run typecheck:staff-web`: passed.
- `npm run test:staff-web`: 11 passed, 0 failed, 0 skipped; helper/component-level checks, not an authenticated journey.
- `npm run test:api`: 193 passed, 1 failed, 0 skipped (194 tests). `health.test.js:1162` hard-codes database name `auctionpro`; actual name was `auctionpro_baseline`. To isolate the cause, a second fresh database named `auctionpro` was created inside the same disposable cluster and `API_DATABASE_URL` pointed to it; `node --experimental-strip-types --test --test-name-pattern='GET /debug/db-health returns safe database connectivity details in test mode' apps/api/tests/health.test.js` passed 1/1. The full suite was not rerun and remains a failed run; the test embeds a setup assumption.

## Limitations and follow-up

No authenticated browser path was demonstrated. Builds and helper tests do not demonstrate a wired journey; the bidder UI is primarily demo state and the staff prototype and authenticated app remain separate. SSE is not implemented. Lambda-style worker handlers do not establish local scheduling, restart, failure or production worker behavior. No SES delivery, AWS resource, deployed security, restore, upgrade, load or production acceptance was checked. Legacy infrastructure-dependent root tests were not run: their extracted prerequisites were not established. Browser visual checks and staff callback remain open. Existing SES 403 and LIVE-1 remain unresolved; no root cause was inferred here. No changes were made to database, authorization, audit or application code.

## Cleanup

`docker stop auctionpro-baseline-20261115` succeeded; the `--rm` container and its temporary databases were removed. No named volume was created. Builds and installed dependencies remain in ignored generated directories; no pre-existing data was removed. No AWS commands were run.
