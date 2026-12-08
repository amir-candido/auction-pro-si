# Publication implementation review

**Status:** In progress, 2026-12-07. The owner accepted the publication plan and authorized local implementation. The API, database interfaces and screens are implemented; browser verification and deployed identity/proxy verification remain outstanding.

The initial staff membership test failed because `auction_app.staff_account` did not exist;
migration 002 supplies that boundary. Subsequent tests exercised the draft and publication
functions, HTTP journey, runtime privileges, transaction rollback, suspension and competing edits.
See the [local verification record](../../../docs/evidence/create-and-publish-an-auction/local-verification-2026-12-07.md)
for commands and limitations. The browser control host was unavailable, so the screen journey
has not yet been visually or interactively verified. Deployed identity, proxy and full audit
tamper resistance remain separate follow-ups.

The first slice preserves the accepted account and identity direction, uses a separate staff Cognito pool, checks current active staff account, and keeps drafts private. Publication serializes against edits, checks the current draft and future start after its decision locks, and commits attributable audit with the change. Active staff may also edit published auction details. Public reads use a projection that cannot expose drafts.

## Audit

Publication and its attributable PostgreSQL audit must commit together. Runtime identities must not be able to alter or delete audit history. The [first-release specification](../../../specs/001-first-release/spec.md) retains its tamper-resistance requirement.

The physical staff identity, permissions, locking, public projection, audit interface and local bootstrap are implemented together in migrations 002 and 003. No AWS operations or real client data are required for local verification.

## Owner direction - local slice

On 2026-12-07 the owner chose PostgreSQL audit for the local publication slice. This decision does not establish that the full tamper-resistance requirement has been met.

## Local implementation investigation - 2026-12-07

The owner authorized local implementation using the accepted single staff role. The existing
registration slice has a bidder-only database login, bidder Cognito configuration and an auction
table containing only an identifier. Its account row has no staff membership designation. These
are implementation gaps, not a need for additional staff permission levels.

The publication interface needs a database-backed staff designation associated with the shared
account, a separately verified staff issuer, and current active-account checks. The write transaction
must lock the acting account before the auction, then reread and validate the current draft and
decision time after acquiring the relevant locks. A version or equivalent precondition must reject
stale edits. Staff may edit published terms, premium, deposit requirement and time zone. Publication
and its attributed audit record must commit together.

The public interface needs privileges and an RLS policy or equivalent reviewed database boundary
that exposes published rows only. A staff runtime role must not gain the ability to alter or delete
audit history, and no runtime role may own protected tables or bypass RLS. The bootstrap and test
fixtures must provision only synthetic staff identities locally. The API must discard pooled
connections after uncertain transaction state, as the registration read does.

PostgreSQL's [row-security documentation](https://www.postgresql.org/docs/16/ddl-rowsecurity.html)
confirms that policies operate alongside grants and that superusers and bypass roles are exempt;
its [transaction isolation documentation](https://www.postgresql.org/docs/16/transaction-iso.html)
describes the fresh statement snapshots and row-lock behavior relevant to the post-lock reread.
These references inform the review; they do not verify a proposed implementation.
