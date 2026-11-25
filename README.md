# AuctionPro single-instance extraction

This is an initial source extraction, not a deployable or production-ready single-server release. Read `AGENTS.md` and `roadmap/roadmap.md` first.

AuctionPro is an auction web app, with a separate provider-operated installation and database for
each client. The planned client instance runs PostgreSQL and application components in Docker
containers. The target has no tenant model; the existing implementation retains tenant-aware
controls until their reviewed replacements are in place. See the [roadmap](roadmap/roadmap.md).

The migration chain, API, staff/bidder sources and critical tests are preserved. Worker scheduling, frontend integration, secure deployment, recovery and real-client verification remain open. See [product vision](docs/AuctionPro_Product_Vision.md) and [architecture](docs/Architecture.md).

See the [local development guide](docs/local-development.md) for the API, web apps and a disposable synthetic PostgreSQL setup. The existing Docker Compose file currently starts only local PostgreSQL; it is not the complete container setup or a production topology. Do not use real customer data.
