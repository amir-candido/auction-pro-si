# Staff publication architecture

Owner-authorized 2026-12-07; local draft, not a published GitHub issue. Outcome: extract the staff
session and typed publication client, then make publication editing state reliable. The accepted
direction and behavioral test seams are in the staff application section of
[code architecture](../../../docs/architecture/code-architecture.md). Existing publication
HTTP, database and identity contracts remain authoritative.

1. Extract session lifecycle and publication HTTP client; preserve authentication behavior.
2. Protect unsaved work and accurately display loading, pending actions, conflict and refresh results.
3. Verify synthetic behavior and document limitations in [evidence](../../../docs/evidence/staff-publication-architecture/verification.md).

The deferred browser exercise and deployed identity verification remain separate.
