# Disposable local PostgreSQL

The Compose service is for synthetic development and tests only. It uses a pinned PostgreSQL 16
image, publishes its port on loopback at `127.0.0.1:55432`, and keeps its data in temporary
container storage. Stopping the container destroys all database contents. Never put client data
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
