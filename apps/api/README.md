# Local API slices

`GET` and `PUT /staff/settings` read and save optional auction defaults as well as installation-level auctioneer identity, public
contact details, default pickup instructions and time zone for active staff. Writes and attributable
audit commit together. Logo upload, public display and application of defaults to new auctions are
separate work. New auctions capture the saved default currency; existing auctions retain theirs.

This local slice exposes `GET /registrations/:id`. It validates a Cognito access token, asserts
the verified provider, issuer and subject within a PostgreSQL transaction, and reads the bidder's
registration under forced RLS. A missing or invalid credential receives 401; an inaccessible
registration receives 404; unavailable signing keys or database failures receive 503. A token
must contain `iat` and `exp`; tokens are rejected at 300 seconds of age, with no clock
tolerance. Cognito configuration, logout and refresh behavior still need deployed verification.

## Synthetic tests

Use Node.js 24 with native TypeScript stripping. Start the disposable database as described in
[local PostgreSQL](../../docs/local-postgres.md).
Run `npm run test:api` and `npm run typecheck:api`. The tests create and drop randomly named
databases on that local instance. They bootstrap the role manifest if its three roles do not
exist, apply the actual migration via the migrator, use a separate fixture role and sign synthetic
tokens. They never target an environment selected by an external database URL.

## Provisioning and startup

`role-provisioning.sql` is a one-time cluster bootstrap for a controlled administrator. It
creates the non-login `auction_owner`, the `auction_migrator` login and the `bidder_read`,
`staff_runtime` and `public_read` logins. It fails if those roles already exist. Existing
synthetic clusters may provision the two new login roles separately with the same restricted
attributes before running migration 003. The administrator must separately allow the owner
to create the application and migration schemas in the intended database, and provision
role-specific authentication and connection access. Do not embed credentials in the SQL.

Run `npm run migrate:api` with `MIGRATOR_DATABASE_URL` supplied securely for the migrator.
The runner checks the role, assumes the owner, serializes migrations, and verifies the checksums
of already-applied migrations. It never uses the runtime credential.

Run `npm run start:api` with the runtime `DATABASE_URL`, `COGNITO_ISSUER`,
`COGNITO_CLIENT_ID`, and comma-separated `TRUSTED_HOSTS` set; `PORT` defaults to 3000.
The process binds to loopback and does not trust forwarded host headers. The ingress proxy must
send an approved Host. Startup checks the expected runtime role and forced RLS on the protected
tables. Database configuration must use the separate runtime credential, delivered through the
approved secret mechanism. Never print connection strings or tokens.

The Cognito resolver caches keys for ten minutes and refreshes an unknown key at most once per
30 seconds. During that cooldown an unknown key returns 503; after a successful refresh a key
that remains unknown is rejected as invalid. Fetch or malformed-key failures return 503.
Synthetic tests exercise cached keys, outage and rotation; real Cognito, reverse-proxy,
credential delivery and deployment behavior remain unverified.

## Auction publication

Enable the publication routes by supplying `STAFF_DATABASE_URL`, `PUBLIC_DATABASE_URL`,
`STAFF_COGNITO_ISSUER`, and `STAFF_COGNITO_CLIENT_ID` together. The staff issuer must differ
from the bidder issuer. The database URLs use the corresponding restricted login roles and the
same installation database. Runtime checks role attributes, protected table ownership and forced
RLS, direct write privileges, and the publication function boundary before enabling the routes.

The staff API creates and lists auctions at `/staff/auctions`, saves draft or published details with `PUT
/staff/auctions/:id`, and publishes its saved version with `POST /staff/auctions/:id/publish`.
Both writes use the current staff account and transaction-local verified identity. Public list
and detail reads are `/auctions` and `/auctions/:id`; their database role sees published rows
only. Draft edits and publication use version preconditions; publication validates after locking
and writes its audit record in the same transaction. Published edits retain the prior terms and
terms version in the audit event when terms change. Runtime logins cannot directly change the
auction or audit tables. The security-definer functions execute as the non-login owner under
forced RLS and fixed search paths. The API's asserted identity is trusted in the same way as the
existing protected registration read; direct arbitrary SQL under a runtime credential is not an
identity boundary.

The staff app offers `/staff/auctions` and `/staff/settings`, using Cognito authorization code with PKCE and a
five-minute API token and an in-memory refresh token. Configure `VITE_STAFF_AUTH_DOMAIN` and
`VITE_STAFF_CLIENT_ID` for its public Cognito app client; its callback and logout URI are
`<staff origin>/staff/auth/callback`. `VITE_STAFF_PUBLICATION_LIVE=true` selects it at the staff root.
The bidder app offers `/auctions`; `VITE_AUCTIONS_LIVE=true` selects it at the public root.
The Vite development servers proxy `/api` to loopback port 3000. A deployment proxy must route
the same prefix to the API and serve the app routes; those deployment settings, Cognito session
behavior and audit tamper resistance still require verification.

For a synthetic browser exercise, run `node apps/api/tests/browser-harness.ts` from the
repository root, then in separate terminals run:

```sh
cd apps/staff-web
VITE_STAFF_AUTH_DOMAIN=http://127.0.0.1:3101 VITE_STAFF_CLIENT_ID=synthetic-client npx vite --host 127.0.0.1 --port 5173 --strictPort
```

```sh
cd apps/bidder-web
npx vite --host 127.0.0.1 --port 5174 --strictPort
```

Open `http://127.0.0.1:5173/staff/auctions` and `http://127.0.0.1:5174/auctions`. The harness
uses the marked local PostgreSQL instance and a fake loopback identity provider that signs synthetic
tokens; it is only for local browser testing. The `auction_browser` database persists across harness
restarts. The harness applies migrations on startup, and does not reload API code while running.
New browser databases start without the registration tests' seeded auctions and registrations.
The PostgreSQL container uses a persistent volume; see [local PostgreSQL](../../docs/local-postgres.md)
before replacing an older temporary container. Never use client data in this synthetic environment.
The synthetic identity provider also supports refresh-token rotation and revocation.
The real Cognito flow is not verified by this exercise.

If a checksum mismatch prevents startup, investigate the named migration; do not edit the recorded
checksum. Applied migrations are immutable, and new changes belong in a new migration. Migration
files use LF line endings, including on Windows. To start with a separate empty synthetic browser
database while retaining the existing one, run in PowerShell:

```powershell
$env:BROWSER_DATABASE = 'auction_browser_test_' + [guid]::NewGuid().ToString('N')
Write-Host "Browser database: $env:BROWSER_DATABASE"
node apps/api/tests/browser-harness.ts
```

Keep the generated name to reuse that database in a later session. Its browser data and local images
are separate from those of the original database; switching databases does not transfer them. Use
`Remove-Item Env:BROWSER_DATABASE` to use `auction_browser` again.
