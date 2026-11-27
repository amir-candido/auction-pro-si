# Running AuctionPro locally

This guide runs PostgreSQL in a disposable Docker container and the API and web apps as local Node processes. Use fictional data only. This is a development setup, not the planned deployment topology or evidence of production readiness. The [journey evidence](evidence/2026-11-20-connected-journey.md) records which product journeys and browser checks remain open.

The commands and tenant fixtures below describe the current legacy implementation, not the
tenant-free target. Keep its authorization and database controls in place during the transition.

Commands assume Bash, a checkout at `~/Work/auction-pro-si`, Docker running, and a recent Node.js and npm installation. The recorded baseline used Node 24, npm 11 and PostgreSQL 16. Run commands from the repository root unless stated otherwise:

```bash
cd ~/Work/auction-pro-si
npm ci
```

`cd` selects the repository. `npm ci` installs the dependencies specified by the lockfile; it replaces the existing `node_modules` installation. The root installation supplies the API and both web apps.

## Choose what to run

The bidder sample UI and staff prototype can run without PostgreSQL or the API. To inspect connected screens, start the database and API first. Keep each long-running process in its own terminal. Environment variables exported in one terminal are not automatically available in another.

| Component | Local behavior |
| --- | --- |
| PostgreSQL | Holds synthetic tenant, staff and any separately created catalogue records. |
| API | Reads and writes PostgreSQL through application authorization and database roles. |
| Staff prototype | Illustrative in-memory screens; no API or saved changes. |
| Connected staff app | Local synthetic sign-in, auction and lot lists, and draft creation and editing; other screens and actions remain incomplete. |
| Bidder sample mode | Illustrative catalogue and simulated registration and bidding. Demo accounts are stored in browser local storage. |
| Bidder API mode | Reads the public catalogue from the API. Synthetic profile sign-in needs an additional fixture; registration and bidding are not connected in the newer UI. |

## Create a disposable PostgreSQL cluster

Use a new cluster, not an existing container or a shared development database. Role setup changes cluster-wide roles. This example creates no named volume, publishes PostgreSQL only on loopback, and removes the container and its data when stopped. First check that the name is not already in use:

```bash
docker ps -a --filter name=auctionpro-local-synthetic
```

If that name exists, do not remove it without checking what it contains. Choose another name consistently in the commands instead. Otherwise start the database:

```bash
docker run -d --rm \
  --name auctionpro-local-synthetic \
  -p 127.0.0.1::5432 \
  -e POSTGRES_DB=auctionpro \
  -e POSTGRES_USER=local_admin \
  -e POSTGRES_PASSWORD=synthetic_admin_password \
  postgres:16-alpine
```

`docker run` starts PostgreSQL 16 in the background (`-d`). `--rm` removes the container when stopped. The port mapping asks Docker to choose an available host port on `127.0.0.1` for container port 5432. The three `POSTGRES_` variables create the initial database and administrator. These example credentials are disposable and must never be reused outside this isolated local cluster. Docker may need to download the image.

```bash
docker port auctionpro-local-synthetic 5432/tcp
docker exec auctionpro-local-synthetic pg_isready -U local_admin -d auctionpro
```

The first command prints the assigned host port, such as `127.0.0.1:32772`. The second checks whether PostgreSQL is accepting connections; retry it after a moment if startup is still in progress. It does not verify the application schema.

## Configure roles, schema and seed data

In the terminal that will run the API, substitute the port printed above:

```bash
export AUCTIONPRO_LOCAL_PORT=32772
export DB_ADMIN_URL="postgresql://local_admin:synthetic_admin_password@127.0.0.1:${AUCTIONPRO_LOCAL_PORT}/auctionpro"
export MIGRATOR_DATABASE_URL="postgresql://auctionpro_migrator:local_migrator_password@127.0.0.1:${AUCTIONPRO_LOCAL_PORT}/auctionpro"
export DATABASE_URL="postgresql://auctionpro_app:local_password@127.0.0.1:${AUCTIONPRO_LOCAL_PORT}/auctionpro"
export API_DATABASE_URL="$DATABASE_URL"
export WORKER_DATABASE_URL="postgresql://auctionpro_worker:local_worker_password@127.0.0.1:${AUCTIONPRO_LOCAL_PORT}/auctionpro"
```

`export` makes each value available to commands started from this terminal. The admin connection creates and verifies roles; the migrator owns migration work; the app role is used by the API; and the worker role is reserved for worker operations. The URLs use the default passwords in the local role setup script. If `AUCTIONPRO_MIGRATOR_PASSWORD`, `AUCTIONPRO_APP_PASSWORD`, or `AUCTIONPRO_WORKER_PASSWORD` is already set, the script uses that value instead, so the corresponding URL must match.

The database scripts also load repository-root `.env` and `.env.example` files when present, without overriding variables already exported. Inspect those files and your environment for unrelated database settings, role password overrides and staff seed overrides before proceeding. Do not point any of these commands at a shared or real-client database.

Run each command in order, stopping if one fails:

```bash
npm run db:setup:roles
npm run db:migrate
npm run db:verify:roles
npm run db:seed
```

- `db:setup:roles` uses the administrator connection to create or update the local migrator, application, worker and no-login function-owner roles and their grants. It changes cluster-wide roles.
- `db:migrate` uses the migrator connection to apply the ordered schema migrations.
- `db:verify:roles` checks the existing role, ownership and privilege expectations using the administrator connection. Investigate a failure before continuing.
- `db:seed` creates synthetic development tenants and staff identities. It does not create a complete public auction catalogue.

The local baseline and its limitations are recorded in [local baseline evidence](evidence/2026-11-15-local-baseline.md).

## Start the API

In the same terminal, after successful setup:

```bash
export APP_ENV=local
export HOST=127.0.0.1
export PORT=3000
export ENABLE_TEST_AUTH_BYPASS=1

export STAFF_AUTH_TEST_BEARER_TOKEN='local-staff-synthetic-token'
export STAFF_AUTH_TEST_COGNITO_SUB='local-staff-user-a-sub'
export STAFF_COGNITO_USER_POOL_ID='local-staff-user-pool-id'
export STAFF_COGNITO_APP_CLIENT_ID='local-staff-client'
export STAFF_COGNITO_ISSUER='https://example.test/staff'

export BIDDER_AUTH_TEST_BEARER_TOKEN='local-bidder-synthetic-token'
export BIDDER_AUTH_TEST_COGNITO_SUB='synthetic-task06-bidder'
export BIDDER_COGNITO_USER_POOL_ID='local-test-bidder-pool'
export BIDDER_COGNITO_APP_CLIENT_ID='local-bidder-client'
export BIDDER_COGNITO_ISSUER='https://example.test/bidder'

npm run dev:api
```

The API uses `API_DATABASE_URL` from the previous section. `APP_ENV=local` enables local-only behavior; `HOST` and `PORT` bind it to this machine on port 3000. The bypass accepts the configured fictional bearer tokens and maps each to the configured identity. The staff pool and subject match the default development staff seed. The bidder values match the optional fixture linked below. Client IDs and issuer URLs are synthetic configuration, not real Cognito resources. Use distinct dummy tokens and do not reuse them elsewhere. The bypass is for isolated local testing only; do not expose this server to a network or use it as proof of Cognito authentication.

`npm run dev:api` starts the Node API process and keeps the terminal occupied. In another terminal, a basic process check is:

```bash
curl http://127.0.0.1:3000/health
```

This requests the API health endpoint. A response shows that the HTTP process can be reached; it does not prove the database, authorization or an auction journey works. Stop the API later with `Ctrl+C` in its terminal.

## Start the staff web app

Open another terminal in the repository root. For the illustrative prototype:

```bash
npm run dev --prefix apps/staff-web -- --host 127.0.0.1
```

`npm` runs the staff package's development script; the arguments after `--` bind Vite to loopback. Open the URL Vite prints. The prototype does not require the API, authenticate, or persist its changes. Stop it with `Ctrl+C` before starting the connected mode on the same port.

For the connected app, with the API already running:

```bash
VITE_APP_ENV=local VITE_LOCAL_SYNTHETIC_IDENTITY=1 \
  npm run dev --prefix apps/staff-web -- --host 127.0.0.1
```

The two variables apply to this Vite process. They select the local synthetic identity path and the connected staff app instead of the default prototype. Open the printed loopback URL, enter `local-staff-synthetic-token` into the local token form, and select an authorized seeded tenant. Vite proxies `/staff` requests to the API at `127.0.0.1:3000`. The token is held in memory, not a real login. The selected tenant may be stored in browser local storage and is checked against the authorized tenant list. See the [staff README](../apps/staff-web/README.md) for current connected screens and limitations.

## Start the bidder web app

In another terminal, to run sample mode without the API:

```bash
npm run dev --prefix apps/bidder-web -- --host 127.0.0.1
```

Open the URL printed by Vite, normally `http://localhost:5174`. The illustrative catalogue needs no database. Demo registrations and bids are simulated in memory and reset on refresh or sign-out. If you create a demo account, its fictional email and dummy password are stored in plain text in this origin's browser local storage under `auctionpro.demo.accounts.v1`; never use a real or reused password.

To use the local API instead, stop the sample server and run:

```bash
VITE_BIDDER_DATA_SOURCE=api VITE_LOCAL_SYNTHETIC_IDENTITY=1 \
  VITE_BIDDER_PUBLIC_HOST=tenant-a.auction-pro.test \
  npm run dev --prefix apps/bidder-web -- --host 127.0.0.1
```

`VITE_BIDDER_DATA_SOURCE=api` selects API data. The synthetic identity flag enables the local token form and local host override on loopback; the host identifies the seeded tenant for public catalogue requests. Vite proxies `/public` and `/bidder` to the local API. The proxy does not currently cover authenticated `/auctions` paths. These local overrides do not verify production host trust or Cognito. See the [bidder README](../apps/bidder-web/README.md) for the current UI behavior.

### Synthetic lot refresh fixture

After the normal seed, in the database setup terminal, create a single fictional published auction and lot. Use only the new disposable cluster above, with no workers running; never use a shared database or real data. The guard checks a loopback URL and an explicit confirmation, but cannot prove the database is disposable. Port 15432 is rejected because it is used by the development tunnel. The fixture expires seven days after creation; reset the cluster to obtain fresh dates.

```bash
APP_ENV=dev AUCTIONPRO_DEV_DB_CONFIRM=I_UNDERSTAND_THIS_IS_DEV \
  AUCTIONPRO_LOCAL_FIXTURE_CONFIRM=DISPOSABLE_LOCAL_CLUSTER \
  node scripts/db-local-refresh-fixture.js seed
```

Start the API and bidder API mode as described above. Find **Synthetic Refresh Auction**, open **Synthetic Refresh Lot**, and confirm its description reads “Synthetic lot: original snapshot.” With the lot page still open, in the setup terminal run:

```bash
APP_ENV=dev AUCTIONPRO_DEV_DB_CONFIRM=I_UNDERSTAND_THIS_IS_DEV \
  AUCTIONPRO_LOCAL_FIXTURE_CONFIRM=DISPOSABLE_LOCAL_CLUSTER \
  node scripts/db-local-refresh-fixture.js update
```

The description should remain unchanged until **Refresh lot** is selected, then read “Synthetic lot: updated snapshot.” Stop the API, select refresh and check the stale warning and unavailable bidding; restart the API and retry to check recovery. Also review sample mode's refresh and warning behavior separately. Record actual observations and failures; these instructions are not verification evidence. The fixture changes a description, not bid state, and does not test authorization or live updates. The update runs once; the seed refuses an existing fixture. To reset, stop the processes and remove the disposable container as described below, then repeat the entire setup. Neither command deletes records.

The older [catalogue fixture](../scripts/db-seed-dev-public-catalogue-fixture.js) serves a different verification task and deletes matching records; do not use it for this workflow.

To inspect a synthetic bidder profile, create the additional fixture described in [local synthetic identity progress](evidence/2026-11-15-local-synthetic-identity-progress.md#synthetic-bidder-fixture), using the migrator connection and only the new disposable cluster. Then enter `local-bidder-synthetic-token` in the bidder local sign-in form. This demonstrates the synthetic profile path, not real registration or bidding.

## PostgreSQL-backed sample data and current limits

Using one synthetic PostgreSQL database lets connected staff and bidder screens read consistent records through the API and preserves those records across browser refreshes while the container exists. It does not automatically connect the prototype screens or replace their simulated interactions. The current staff prototype remains illustrative, and bidder sample mode still uses its browser demo account store. Future feature planning must address connecting catalogue, registration, readiness, bidding and closing; those flows require their existing authorization, tenant isolation and transaction boundaries.

The container described above is intentionally ephemeral: its data survives browser refreshes and process restarts, but not stopping the container. A persistent local development database would require a deliberately managed Docker volume, backup/reset instructions and a separate decision about retaining synthetic data.

## Stop and clean up

Press `Ctrl+C` in each API and Vite terminal. Then run:

```bash
docker stop auctionpro-local-synthetic
```

This stops the named container; because it was started with `--rm` and without a named volume, Docker removes it and its database. It does not remove other containers or volumes. Clear the bidder site's browser storage, or delete `auctionpro.demo.accounts.v1`, to remove any demo accounts. The next run needs a new container, role setup, migrations and seeds. Local synthetic verification does not establish production security, deployed behavior or release acceptance.
