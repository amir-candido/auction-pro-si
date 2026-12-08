# Staff publication architecture

Owner-authorized 2026-12-07; local draft, not a published GitHub issue. Outcome: extract the staff
session and typed publication client, then make publication editing state reliable. The accepted
direction and behavioral test seams are in the staff application section of
[code architecture](../../../architecture/code-architecture.md). Existing publication
HTTP, database and identity contracts remain authoritative.

1. Extract session lifecycle and publication HTTP client; preserve authentication behavior.
2. Protect unsaved work and accurately display loading, pending actions, conflict and refresh results.
3. Verify synthetic behavior and document limitations in [evidence](../verification.md).

The owner reported the publication browser journey verified on 2026-12-08; its detailed exercise
record remains to be captured. Deployed identity verification remains separate.
