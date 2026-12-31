# Current handoff

The owner accepted the staff and bidder closing experience on 2026-12-29. The next action is to
review and select a bounded implementation slice before starting implementation. Acceptance of the
experience does not establish implementation or verification.

The accepted model has hard or soft close, with whole-auction or independent-lot scope. All lots
start with the same auction closing time; individual extensions may later separate their deadlines.
The existing configuration does not enforce bidding or closing, and the bid and closing engines and
physical database safeguards remain unimplemented or unverified.

Read the [closing experience and scheduling contract](docs/architecture/scheduling.md#closing-experience),
[bid and close contracts](docs/architecture/bidding-and-closing.md), and
[first-release spec](specs/001-first-release/spec.md) when reviewing the slice. The existing
[closing-rules task](issues/story-002-prepare-and-publish-an-auction/07-closing-rules.md) and
[local evidence](docs/evidence/auction-soft-close-settings/local-verification.md) describe the
current configuration work.

The owner confirmed the preview CI job passed after PostgreSQL was added to the staff suite; see
[verification evidence](docs/evidence/preview-ci-postgres/local-verification.md). Deployment and
release acceptance remain separate, and deployed AWS verification is user-operated by default.

The owner chooses whether to resume the architecture critique interview. Preview artifact
preservation, recovery or forward-fix rehearsal, scoped permission and teardown verification, and
the preview browser visual check are deferred until the owner raises them.
