# AuctionPro single-instance extraction

This is an initial source extraction, not a deployable or production-ready single-server release. Read `AGENTS.md`, `docs/CURRENT_STATUS.md`, and the current task first.

AuctionPro is a single-tenant auction web app, with a separate provider-operated installation and
database for each client. The planned client instance runs PostgreSQL and application components in Docker containers. The existing tenant-aware schema and isolation controls remain in place.

The migration chain, API, staff/bidder sources and critical tests are preserved. Worker scheduling, frontend integration, secure deployment, recovery and real-client verification remain open. See `docs/decisions/single-instance-extraction-inventory.md`.

Install dependencies with `npm ci`. The existing Docker Compose file currently starts only local PostgreSQL; it is not the complete container setup or a production topology. Do not use real customer data.
