---
sidebar_position: 12
---

# Local labs: migrations, tests and a first change

**Outcome:** inspect the repository safely and explain what a local check proves. Use a disposable checkout and synthetic data only. The commands below run from the repository root unless stated otherwise; read `packages/db/README.md` before starting any database. Never point these exercises at a shared or real-client database.

## Lab 1: trace a migration

```sh
rg -n 'claim_email_outbox_batch' packages/db/migrations packages/db/tests
```

Find the original function and later replacements. Inspect the latest relevant definition, its `revoke` and `grant`, then locate a test. Record which role can execute it and what the test actually asserts. Expected observation: migration `065_invoice_email_snapshot_and_claim_identity.sql` replaces the two-argument claim function and grants it to `auctionpro_worker`; examine later migrations before relying on that observation. **Cleanup:** none; the search is read-only.

## Lab 2: read isolation and concurrency tests

```sh
rg -n 'SET LOCAL|rollback|commit' packages/db/tests/tenant-context.test.js
rg -n 'idempot|concurr|rollback' packages/db/tests/place-bid-function.test.js
```

Choose one test from each file. Write its fixture, actor, action, assertion and a scenario it does not establish. Expected observation: tenant-context tests cover context after both commit and rollback. Compare a bid test with the still-open timing and locking work in the active feature and historical evidence. Reading a test does not mean it has passed in your environment. **Cleanup:** none.

## Lab 3: run a focused test without a database

From the repository root, after installing the repository dependencies and using a supported Node version:

```sh
node --experimental-strip-types --test apps/bidder-web/tests/lot-refresh.test.ts
```

Expected observation: the file passes. Open the test and identify how it resolves the second request before the first, then asserts that only the newer result is published. The other test checks failure, recovery and disposal. This exercises the refresh controller with synthetic values; it does not launch a browser, connect to an API or prove the SSE checkpoint direction. If Node rejects the flag or TypeScript syntax, check the repository's Node prerequisites and version before retrying. **Cleanup:** no fixtures or persistent data are created by this test.

## Lab 4: a small first change

In a disposable branch, improve a sentence in this site after checking its cited source. Run `npm run build --prefix docs-site` and `npm run docs:status-check`, inspect `git diff`, and ask a reviewer to check the claim and status. Revert only your own practice edit when finished. A successful build checks Docusaurus compilation and configured internal links, not the truth of the sentence. Do not change auction rules or migrations as this first exercise.

## Optional database exploration

The database README describes prerequisites, separate roles, migrations, seed and tests. Use a new disposable local PostgreSQL instance and synthetic fixtures only; establish the target before any setup, migration or seed command. Database setup and test commands can modify data. Do not use deployed AWS, real credentials or client data. Record environment, exact commands, results and cleanup separately if you run them. Local test identity is not production Cognito verification.

These read-only searches, focused test and the site build were checked on 2026-11-17. The database exercise and independent novice walkthrough remain outstanding; see `docs-site/WORK_PLAN.md`.
