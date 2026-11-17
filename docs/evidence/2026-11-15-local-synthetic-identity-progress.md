# Local synthetic identity progress — 2026-11-15

Task 06 local synthetic verification is complete. The browser evidence below was gathered after the initial browser availability issue. Do not claim Cognito or production-session verification.

The local frontend wiring uses `VITE_LOCAL_SYNTHETIC_IDENTITY=1`, development builds and loopback checks. Set `VITE_BIDDER_DATA_SOURCE=api` for the bidder app. Both development servers must bind to loopback; their local proxies target `127.0.0.1:3000`. The staff flag selects the actual app while the default local prototype remains available. Enter distinct operator-supplied bearer tokens in the UI; they are held in memory. The API requires `APP_ENV=local`, `ENABLE_TEST_AUTH_BYPASS=1`, matching distinct `STAFF_AUTH_TEST_BEARER_TOKEN` and `BIDDER_AUTH_TEST_BEARER_TOKEN`, pool IDs, subjects, app client IDs and syntactically valid issuer URLs. The seed staff pool is `local-staff-user-pool-id` and staff subject is `local-staff-user-a-sub`. Synthetic tokens must not be checked into files or embedded in builds. Local identity is not Cognito and does not grant registration or bidding.

The approved local bypass maps one configured token to one subject per actor type per API process; changing the identity requires restarting with different configuration or using existing tests. Bind API and frontend servers to loopback; never expose them on a shared network. Use a fresh disposable cluster, not the pre-existing local PostgreSQL container or its volume. Demo password storage is not real authentication; never use real or reused credentials. Synthetic identity is not evidence of production authentication.

## Synthetic bidder fixture

Apply only to a new disposable **cluster**, after the normal migrations and dev tenant/staff seed, never the pre-existing local PostgreSQL cluster or a shared database. Connect as its migrator role to its database `auctionpro`. Match API bidder pool `local-test-bidder-pool` and subject `synthetic-task06-bidder`:

```sql
begin;
insert into users (email, first_name, last_name, status)
values ('synthetic-bidder-task06@example.test', 'Synthetic', 'Bidder', 'active');
insert into auth_identities (user_id, provider, cognito_user_pool_id, cognito_sub, identity_kind, email_at_provider)
select id, 'cognito', 'local-test-bidder-pool', 'synthetic-task06-bidder', 'bidder', email
from users where email = 'synthetic-bidder-task06@example.test';
select set_config('app.current_tenant_id', id::text, true),
       set_config('app.current_actor_type', 'system', true),
       set_config('app.current_actor_user_id', '', true),
       set_config('app.current_request_id', 'synthetic-task06-fixture', true)
from tenants where slug = 'tenant-a';
insert into bidder_profiles (tenant_id, user_id, first_name, last_name, email, country)
select t.id, u.id, 'Synthetic', 'Bidder', u.email, 'CA'
from tenants t cross join users u
where t.slug = 'tenant-a' and u.email = 'synthetic-bidder-task06@example.test';
commit;
```

## Evidence

- A separate temporary `postgres:16-alpine` container used database `auctionpro` and a randomly assigned loopback port. Role setup, all migrations, role verification and seed passed. The existing `auctionpro-local-postgres` was not touched. The temporary container was stopped and removed.
- `npm run test:db`: 143 passed, including RLS, cross-tenant and cross-bidder checks and transaction-local context reset. `npm run test:api` was interrupted, not passed: its 10,000-lot export test eventually passed after a long cleanup, but the suite was stopped while later tests were running. The previously reported full API rerun remains outstanding.
- A direct local API check with freshly generated separate synthetic tokens passed staff profile and authorized tenant reads, bidder profile read, missing/wrong token rejections and bidder wrong-tenant rejection. Observed API logs contained neither token. The first attempt returned a safe 500 because client IDs and issuer settings were missing; adding explicit synthetic configuration fixed it.
- `node --experimental-strip-types --test apps/api/tests/local-synthetic-boundary.test.ts` passed: bypass enabled in dev, staging and production still invokes the normal verifier. `node --experimental-strip-types --test apps/bidder-web/tests/local-synthetic.test.ts` passed: the UI gate fails closed and deployed environments omit the host override. These are automated tests, not browser evidence.
- `npm run typecheck:staff-web`, `npm run test:staff-web`, `npm run build:staff-web`, and `npm run build:bidder-web` passed. Staff build reported its existing large-chunk warning.

The browser checks and artifact scan are recorded below. No AWS commands were run.

## Full API rerun

A fresh `postgres:16-alpine` cluster with database `auctionpro` and an ephemeral loopback port was initialized with role setup, all migrations, role verification and development seed. `npm run test:api` completed with 195 passed, 0 failed and 0 skipped, including the new bypass-boundary test and the previously slow export test. The task-created container was stopped and removed; the existing local PostgreSQL container was not touched. A subsequent browser inventory returned no browsers, and opening the in-app browser reported it unavailable. Browser checks remain outstanding.

## Browser verification

On a fresh dedicated PostgreSQL 16 cluster, role setup, migrations, role verification, tenant/staff seed and the synthetic bidder fixture succeeded. API and both Vite servers were bound to loopback. Brave drove the actual UI against the existing local test-auth bypass, not Cognito. The staff screen rejected a wrong token, loaded the seeded staff identity and Tenant A membership, cleared the session on sign-out and on reload, and showed no active membership after the disposable fixture membership was disabled. The bidder screen rejected a wrong token, displayed the synthetic bidder profile and unavailable registration/bidding, and cleared the session on sign-out and reload.

Production builds made with the local identity flag enabled showed no synthetic token entry in either app. The bidder development UI without the explicit flag also showed no token entry. The previously recorded unit tests cover non-loopback conditions and deployed host override behavior; the full API and DB suites cover missing credentials, cross-tenant and cross-bidder isolation, inactive membership and transaction-local context reset. These are separate from browser evidence. The synthetic API tokens were absent from the checked production bundles and API log. No real Cognito, PKCE, production identity, deployed proxy or release behavior was verified.

One initial preview command served from the wrong working directory and returned an HTTP error; restarting the preview from each app directory resolved it. All task-created servers and the disposable database container were stopped, and temporary fixture and API-log files removed. The existing PostgreSQL container was untouched.
