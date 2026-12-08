# Publication database maintainability

The owner accepted the database discoverability proposal on 2026-12-07. Ordered, checksummed migrations remain the deployment history. A generated reference is inspection-only; a publication contract describes behavior and points to tests. Database operations and HTTP interfaces are the agreed test seams. Use synthetic data.

1. Done: Document the publication interface, current lifecycle rules, security and test coverage.
2. Done: Generate and check a deterministic current application-schema reference from a freshly migrated disposable PostgreSQL 16 database; introduce CI enforcement only after determinism is verified.
3. Done: Fill demonstrated behavioral and upgrade-test gaps, one TDD slice at a time. Preserve current behavior; the future-start rule for published edits needs a product decision if a change is proposed.
4. Reviewed: Consider sharing a SQL predicate only when tests establish a stable common invariant and it improves locality. Apply the pattern to other capabilities when warranted.

Track verification and remaining work in [evidence](../../../docs/evidence/publication-database-maintainability/verification.md). This local task does not change GitHub issue status or authorize deployed verification.
