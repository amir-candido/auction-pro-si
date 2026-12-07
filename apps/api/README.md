# Protected registration read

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
creates the non-login `auction_owner`, the `auction_migrator` login and the `bidder_read`
login. It fails if those roles already exist. The administrator must separately allow the owner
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
