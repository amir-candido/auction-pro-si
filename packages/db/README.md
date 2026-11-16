# AuctionPro Database Package

This package will hold local database migrations, seeds, and database/RLS tests.

Each client installation is single-tenant. References below to multiple development tenants are
test fixtures for the retained tenant-aware schema and isolation controls, not a deployment model.
Some historical dev commands may not exist in this extraction; use the current task and root
`package.json` for the local baseline.

## Local PostgreSQL

Slice 0A uses Docker Compose for a local-only PostgreSQL database.

Start the database:

```bash
docker compose up -d postgres
```

Check readiness:

```bash
docker compose ps postgres
```

Stop the database while keeping local data:

```bash
docker compose stop postgres
```

Remove the database container and local named volume:

```bash
docker compose down -v
```

Local admin connection details are intentionally safe placeholders:

```text
Database: auctionpro
Admin user: auctionpro_local_admin
Host: localhost
Port: 5432
```

## Local Database Roles

Slice 0A uses separate local roles:

```text
auctionpro_migrator
auctionpro_app
auctionpro_worker
auctionpro_system_functions
```

Set up the roles:

```bash
DB_ADMIN_URL=postgres://auctionpro_local_admin:local_admin_password@localhost:5432/auctionpro npm run db:setup:roles
```

Verify the roles:

```bash
DB_ADMIN_URL=postgres://auctionpro_local_admin:local_admin_password@localhost:5432/auctionpro npm run db:verify:roles
```

Role intent:

- `auctionpro_migrator` owns schema objects and can create required local extensions and objects
  in `public`;
- `auctionpro_app` is the runtime API role and must not create schema objects or bypass RLS;
- `auctionpro_worker` is a placeholder worker role and must not receive broad tenant table access;
- `auctionpro_system_functions` is a no-login owner for approved SECURITY DEFINER functions such as
  `close_due_lots(...)`.

The setup script also moves `schema_migrations` ownership to `auctionpro_migrator` when that
metadata table already exists locally.

The role verification command checks that:

- all runtime login roles are without `CREATEDB`, `CREATEROLE`, or `BYPASSRLS`;
- `auctionpro_system_functions` is no-login and without `CREATEDB`, `CREATEROLE`, or `BYPASSRLS`;
- `auctionpro_migrator` can create schema/database objects, and `auctionpro_system_functions` can
  create only approved function objects in `public`;
- `auctionpro_app` does not own migration metadata;
- tenant-owned tables, detected by a `tenant_id` column, are not owned by `auctionpro_app` or
  `auctionpro_worker` or `auctionpro_system_functions`;
- `auctionpro_worker` does not have broad `select`, `insert`, `update`, or `delete` privileges on
  tenant-owned tables.

## Migrations

Slice 0A uses plain SQL migrations in:

```text
packages/db/migrations
```

Run migrations:

```bash
MIGRATOR_DATABASE_URL=postgres://auctionpro_migrator:local_migrator_password@localhost:5432/auctionpro npm run db:migrate
```

The migration runner creates a small metadata table named `schema_migrations`. It records the
filename, checksum, and apply time for each SQL migration.

The runner is intentionally simple:

- migration files are raw `.sql` files;
- files run in lexicographic order;
- each migration runs in a transaction;
- applied migration checksums must not change;
- no ORM models are created.

Migration `001_extensions_and_tenants.sql` creates `pgcrypto` and the canonical Slice 0A
`tenants` table.

Run database tests:

```bash
npm run test:db
```

## Deployed verification

The former deployed-dev database and debug-route instructions do not apply to this extraction.
The dev stack was deleted; future deployed verification requires a reviewed environment and the
user-operated AWS and secret-handling rules in `AGENTS.md`.

## Local Seeds

Seed local development tenants:

```bash
MIGRATOR_DATABASE_URL=postgres://auctionpro_migrator:local_migrator_password@localhost:5432/auctionpro npm run db:seed
```

The local/dev seed upserts:

```text
tenant-a
tenant-b
staff-user-a@example.test
staff-user-b@example.test
staff-disabled-a@example.test
```

Staff seed scenarios:

| Email                          | Cognito sub default           | Tenant membership            |
| ------------------------------ | ----------------------------- | ---------------------------- |
| `staff-user-a@example.test`     | `local-staff-user-a-sub`      | active `tenant-a` only       |
| `staff-user-b@example.test`     | `local-staff-user-b-sub`      | active `tenant-b` only       |
| `staff-disabled-a@example.test` | `local-staff-disabled-a-sub`  | disabled `tenant-a` scenario |

The staff seed uses `STAFF_COGNITO_USER_POOL_ID`, defaulting to
`local-staff-user-pool-id`, and can be rerun safely. For dev Cognito testing, create matching users
in the Staff/Admin User Pool and set the real non-production Cognito `sub` values before reseeding:

```bash
DEV_STAFF_USER_A_COGNITO_SUB='<dev-staff-user-a-sub>' \
DEV_STAFF_USER_B_COGNITO_SUB='<dev-staff-user-b-sub>' \
DEV_STAFF_DISABLED_A_COGNITO_SUB='<optional-disabled-user-sub>' \
npm run db:seed
```

Seeds are local development data only and must not be treated as real customer data. Do not commit
real production Cognito subs, passwords, tokens, or customer/staff data.

## Transaction-Scoped Tenant Context

Runtime database work must set tenant and actor context inside a transaction with `SET LOCAL`
semantics. The local helper is:

```text
packages/db/tenant-context.js
```

It sets:

```text
app.current_tenant_id
app.current_actor_type
app.current_actor_user_id
app.current_request_id
```

The helper uses PostgreSQL `set_config(..., true)`, which is transaction-local like `SET LOCAL`.
Call it only after the server has resolved tenant identity; do not pass `tenant_id` from
untrusted client input.
