# Disposable local PostgreSQL

The Compose service is for synthetic development and tests only. It uses a pinned PostgreSQL 16
image, publishes its port on loopback at `127.0.0.1:55432`, and keeps its data in temporary
container storage. Stopping the container destroys all database contents. Never put client data
or secrets in this instance. The local instance uses trust authentication; any local process or
container with network access to it can connect as any database role. It is not a deployment
configuration or a security boundary.

```sh
docker compose up -d --wait
docker compose exec postgres psql -U postgres -d auctionpro_test
docker compose down
```

The PostgreSQL major version for deployment remains to be selected. Before accepting the first
database slice, run its migration, RLS, effective-privilege and pool tests on the pinned version,
and reconcile any difference from the eventual deployment version. Migrations, restricted runtime
roles, synthetic fixtures and the Express API have not yet been implemented.
