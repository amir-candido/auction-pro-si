# Protected registration read - local verification

Date: 2026-12-06. Scope: synthetic data on the disposable Docker PostgreSQL 16.14 instance,
working tree only. The [implementation draft](../../../issues/drafts/protected-registration-read/README.md)
records the accepted outcome and remaining deployed gates. This is not a release acceptance,
a committed-fix verification, or evidence about real Cognito configuration.

## Commands and outcomes

- `npm run test:api`: 39 tests passed, including a separate API process and the actual pool,
  migrator, RLS policies and runtime login. The sandbox blocks localhost; the command ran with
  elevated local permissions. The same suite passed after recreating the disposable container
  from an empty data directory, exercising Compose initialization and role bootstrap.
- `npm run typecheck:api`, `npx eslint apps/api/src apps/api/tests` and `git diff --check`:
  passed on the working tree.
- `npm run test:bidder-web`, `npm run build:bidder-web` and `npm run typecheck:staff-web`:
  passed after the shared dependency lockfile changed.
- The role manifest was executed with `psql -v ON_ERROR_STOP=1` in a separate network-isolated,
  temporary PostgreSQL 16 container. All three roles and the migration membership were created.
  Inspection showed the owner cannot log in; the two logins and owner are not superusers, cannot
  bypass RLS, and lack database or role creation. The temporary container was stopped.
- A second fresh, network-isolated temporary container initialized the synthetic-instance guard
  from the Compose initialization SQL. The test fixture rejects an unmarked database before
  creating roles or databases. The marker is an operational safeguard, not authentication.
- `npm audit` identified five advisory entries in existing shared frontend and development
  dependencies; `npm audit --omit=dev` identified the React Router entries. Applicability and
  remediation remain a separate task.

## Security and transaction evidence

The fixtures include two bidders in one auction and the first bidder in another. HTTP tests cover
both own registrations, optional response fields, the shared 404, header spoofing, untrusted Host,
invalid or missing credentials, wrong issuer and client, ID tokens, signature tampering, missing
and expired claims, future issuance and the 300-second age boundary. The real JOSE remote-key
resolver is exercised with synthetic keys for fetch failure, cached-key outage, cooldown and
rotation. A service error emits a fixed structured event without the token.

Direct runtime SQL confirms forced RLS, the non-owner role, denied writes, restricted columns,
role switching, public-schema creation and a privileged built-in function. Empty, absent and
unmatched contexts see no protected rows. The SQL test explicitly shows the accepted limit:
arbitrary SQL as the runtime can set another identity tuple. Removing the identity policy's
cross-table `account_id` grant caused SQLSTATE 42501. Removing the same-table
`registration.bidder_account_id` grant did not cause a permission error on `SELECT id` on
PostgreSQL 16.14; RLS still filtered rows. The migration retains the approved explicit grant.

A committed account suspension denies the next HTTP request. Coordinated statement-level tests
hold reads at advisory-lock barriers while suspension or ownership transfer commits: the in-flight
statement retains its original snapshot; subsequent statements see the new status or owner.
The API query and its policy checks are one statement. The extra barrier is a test-only SQL seam,
not an in-flight HTTP-disconnect test.

Commit and explicit rollback leave no identity context on a reused connection. Contamination,
failure before context setup, a query error after context setup, PostgreSQL cancellation and a
statement timeout discard the physical connection. The pool acquires a clean connection afterward.
The wrapper destroys the connection on errors rather than attempting cleanup and returning it;
the tests consequently verify disposal rather than simulating a failed rollback.

The migration runner rejects privileged or broadly associated logins, verifies applied checksums
and can run twice without changing the registration. Startup refuses a privileged, broadly
associated or database-creating runtime login, unexpected table ownership and missing forced
RLS. A terminated idle connection produces a fixed event rather than an unhandled pool error.

## Remaining gates

The PostgreSQL major version for deployment, actual database provisioning and credential
delivery, deployed role/grant inventory and reverse-proxy Host behavior require verification.
The five-minute local age check does not establish real Cognito token lifetime, logout confirmation,
refresh-token revocation, browser session handling or clock synchronization. Those are separate,
user-operated deployed checks. No capacity, backup/restore, client release, or real-data acceptance
is claimed. Future writers and registration/proof workflows remain separate slices.

References: [PostgreSQL row security](https://www.postgresql.org/docs/16/ddl-rowsecurity.html),
[PostgreSQL SET](https://www.postgresql.org/docs/16/sql-set.html),
[Cognito token verification](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html),
and [JOSE remote JWKS options](https://github.com/panva/jose/blob/main/docs/jwks/remote/interfaces/RemoteJWKSetOptions.md).
