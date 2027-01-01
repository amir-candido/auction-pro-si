# Synthetic local PostgreSQL

The Compose service is for synthetic development and tests only. It uses a pinned PostgreSQL 16
image, publishes its port on loopback at `127.0.0.1:55432`, and keeps its data in a named Docker
volume. The volume survives container restarts and ordinary `docker compose down`;
`docker compose down -v` deletes it. Never put client data
or secrets in this instance. The local instance uses trust authentication; any local process or
container with network access to it can connect as any database role. It is not a deployment
configuration or a security boundary.

The initialization script installs a synthetic-instance marker in `auctionpro_test`. The API
integration fixture checks that marker before creating roles or test databases. The marker helps
avoid accidentally targeting a different local PostgreSQL instance; it is not authentication.

```sh
docker compose up -d --wait
docker compose exec postgres psql -U postgres -d auctionpro_test
docker compose down
```

The PostgreSQL major version for deployment remains to be selected. The protected registration
read, role manifest, migration runner and synthetic integration tests live in
[apps/api](../apps/api/README.md). The suite creates its own databases and can bootstrap its
test-cluster roles. Reconcile and rerun the database tests against the eventual deployment version
before deployment acceptance.

## Existing temporary container

The previous configuration stored data in temporary container storage. Back up an older container's
browser database before running `docker compose up`: Compose will replace the container and its
temporary storage. Migration requires restoring the synthetic database and provisioning its roles.
The current local fixture was migrated on 2026-12-12. Its point-in-time backup is at
`tmp/auction-browser-preservation.dump` and does not include subsequent changes.

## Browser database checksum recovery

On 2026-12-31 the owner approved a one-time correction for synthetic database
`auction_browser_test_8ed9ff72c6a8475aa34699553ae721fa`. Its first 12 recorded migration
checksums matched the current migration text with CRLF line endings; the remaining 12 matched the
current LF files. After a database and image backup, those 12 history entries were updated in one
transaction. The standard harness then reached ready status with that database. The backup,
original and corrected checksums, and copied images are under `tmp/browser-recovery-20261231`.
This does not authorize changing other recorded checksums; investigate each mismatch.
