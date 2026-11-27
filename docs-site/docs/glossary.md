---
sidebar_position: 13
---

# Glossary and source guide

- **Auction / lot:** a timed sale and an individual item offered within it.
- **Registration:** the bidder's auction-specific record, distinct from login identity and bidder profile.
- **Readiness:** whether the relevant registration requirements permit participation; it can change.
- **Tenant:** a boundary in the existing legacy implementation. The approved target has a separate installation and database per client and no tenant model; current controls remain until replacements are verified.
- **RLS:** PostgreSQL row-level security, a database layer restricting rows available to a role in context.
- **Transaction:** a group of database operations committed or rolled back as a unit.
- **Idempotency key:** a request identifier used at a defined boundary to recognize a retry.
- **Effective close:** the applicable lot deadline, including any valid extension.
- **Finalizing:** a derived display state for an open stored lot whose deadline has passed, pending a persisted outcome.
- **Outbox:** durable records of messages to send separately from the business transaction.
- **Snapshot / refresh hint:** an authoritative HTTP read / a notification prompting another read. A hint alone is not authoritative state.
- **WAL:** PostgreSQL's write-ahead log; an appropriate retained archive participates in recovery from a backup.

For current work and evidence, start with `specs/001-tenant-free-transition/spec.md`. Read the status and precedence guide in `docs/Architecture.md`, then the relevant file in `docs/architecture/`, the current code and later migrations, tests, and linked evidence. Each answers a different question; see [status labels](./reading-the-guide.md). Paths are relative to the repository root.
