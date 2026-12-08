# Proposal for critique: a bidder reads their registration

## Local implementation progress - 2026-12-06

The owner authorized local implementation. The route, startup, role manifest, migration runner,
candidate schema and synthetic tests are in `apps/api/`. The
[local verification record](../../../docs/evidence/protected-registration-read/local-verification-2026-12-06.md)
records results, role and policy observations, commands and limitations. Local tests do not
establish deployed Cognito behavior or release acceptance. The deployment version, provisioning,
proxy, clock, logout, refresh and browser-session checks remain separate.

During test-first implementation, a key-fetch failure was observed returning 401 instead of 503;
the proposed fix classified service failures separately. The fix was implemented and regression
tested locally on the working tree, including a real JOSE resolver receiving an HTTP failure.
It has not been committed or verified in a deployed artifact. Startup tests also exposed overly
permissive inherited roles, unexpected table ownership and database-creation authority; each was
restricted and locally regression tested.

Dependency audit observation: on 2026-12-06, `npm audit` reported five advisories in existing
shared dependencies: React Router (including high-severity findings), cross-spawn (critical,
Windows-specific finding), minimatch and aws-cdk-lib. `npm audit --omit=dev` reported the
React Router findings. Their applicability to the existing preview and remediation are unverified;
updating unrelated frontend and infrastructure dependencies is deferred to a separate bounded
task. No advisory in that audit was attributed to the new Express, pg or jose dependencies.

**Status:** Unpublished implementation issue draft; local implementation is in progress. The owner
accepted the underlying direction in design review [#10](https://github.com/amir-candido/auction-pro-si/issues/10),
which is closed. This revision incorporates an independent critique. The owner has authorized the
local implementation described above. Only synthetic development data is authorized. Publication,
deployed AWS checks and release acceptance remain separate decisions.

## Context and outcome

AuctionPro is a timed online auction application operated by a software provider for auction
businesses. Each business has its own installation, database, credentials and storage. A bidder
registers for a particular auction; staff may review the registration and any required deposit
proof. The bidder needs to see their own registration status and any supplied next steps without
seeing another bidder's information or private staff material. A registration read is not a bid
eligibility decision: later bid transactions must check their own current rules and permissions.

Amazon Cognito establishes identity; PostgreSQL determines current bidder status and ownership.
Bidder and staff accounts use separate Cognito pools. A subject identifies a user within an
issuer/pool, so the same subject in another pool is not the same identity. PostgreSQL row-level
security (RLS) limits which rows a database role can read, in addition to ordinary SQL grants.
The existing bidder and staff web previews remain; building a complete registration journey is
outside this slice.

The proposed outcome is an authenticated bidder reading one pre-provisioned synthetic registration
that belongs to them, with the database enforcing current account status and ownership on each read.
The issue includes the minimum local API, migrations, synthetic fixture setup and tests needed to
demonstrate that path. It does not include real user provisioning, identity linking, registration
submission or approval, proof access, staff access, bidding, deployment or real client data.

## Accepted boundaries and proposed mechanics

The API validates a Cognito **access token** from the configured bidder pool and allowed app client:
signature, issuer, expiry, token use and client ID must all pass. It derives provider, pool and
subject from verified claims and trusted configuration, never from request-supplied identity,
email, bidder ID or permission claims. Missing or invalid authentication returns 401. If required
signing keys cannot be obtained, fail closed with a service error; cached-key behavior and rotation
must follow the actual verifier's reviewed policy. Staff-pool and ID tokens are rejected.

Pre-provision synthetic identity mappings, bidders and registrations through a separate privileged
setup path. A unique provider/pool/subject tuple maps to a bidder; foreign keys preserve references.
The runtime cannot create or rebind mappings. Account recovery, multiple identities and real
provisioning remain future decisions. Logical names and exact API route, schema and response shape
are implementation choices within this contract, not existing interfaces. Scope the read by a
registration identifier: a bidder can have registrations for different auctions. Fixtures must
include the same identity in two auctions and another identity in the same auction. Enforce the
owner-approved rule of one stable registration per bidder and auction with a database unique
constraint. Later submission and review writers retain each resubmission and prior decision
against the same registration. [Registration identity decision](../../../docs/architecture/decisions.md#registration-identity---2026-12-06)

The recommended database design retains separate bidder, identity and registration records: the
bidder record holds current account status, the identity maps the full tuple to the bidder, and the
registration refers to its owner. This preserves the accepted account-level status boundary without
duplicating it across auction registrations. Identity tuple components must be non-null and non-empty.
The reviewers proposed instead a single registration table with row-local identity and active
fields. That is simpler for this read, but makes account suspension and identity changes depend on
atomically updating every affected registration, including concurrent creation and accounts with no
registrations. It also changes the accepted mapping and account model. It is an alternative for
owner review, not a newly accepted replacement. A future suspension operation must update the
authoritative bidder status transactionally; a read whose snapshot follows that commit must return
404. If denormalization is later chosen, its writer and concurrency protocol must preserve the same
guarantee before it can be relied on.

The recommended database design uses a non-login schema owner, a separate migration/setup login,
and a narrowly granted API runtime role. The runtime must not own protected tables, be superuser,
have `BYPASSRLS`, or inherit or assume equivalent authority. Grant only schema usage and the
columns needed by the read and its policies; deny writes and unrelated function execution. Review
effective privileges, inherited memberships, role switching, defaults, views, functions and
`PUBLIC` access. Restrict creation in schemas on the runtime search path. Enable and force RLS on
the protected tables: forced RLS is defense in depth, not a substitute for a non-owner runtime.
PostgreSQL evaluates policy expressions with the caller's privileges, so the actual policy
subqueries and grants must be tested together. Include query projection and predicate columns and
columns needed by policy subqueries in the grant inventory. The review asserts every column
referenced by a policy on the queried table requires a separate column grant; caller-privilege
documentation alone does not settle that specific claim. Establish the actual minimum and the result
of revocation empirically for the chosen SQL and PostgreSQL version; do not assume revoking a
same-table policy-column grant necessarily produces a permission error. See [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

Use ordinary invoker queries and a one-way policy dependency: an identity row is visible only for
the exact asserted provider, pool and subject; a bidder row is visible only if active and associated
with that visible identity; a registration is visible only if owned by that visible bidder. The
identity policy does not depend back on the bidder policy. No identity context, including empty or
malformed values, must match a row. This is a candidate implementation to test against the real
schema, PostgreSQL version and grants; policy recursion or an indirect access path must not be
assumed away.

For an authenticated request, borrow a connection, begin a transaction, and set the verified
identity using parameterized transaction-local settings on that connection. Perform the protected
read on the same connection in **one statement**, at READ COMMITTED, so status and ownership are
checked in the statement's snapshot. A suspension or ownership change committed before that snapshot
must be reflected; a read already in progress may finish. Commit or roll back before releasing the
connection. On cancellation, timeout or error, clean up; discard the connection if cleanup cannot
be confirmed. Transaction-local settings restore any prior session value, so prohibit or remove
session-scoped identity contamination and verify this using the actual pool. See [PostgreSQL SET](https://www.postgresql.org/docs/current/sql-set.html).

The API process is trusted to assert the verified identity to PostgreSQL. An attacker with arbitrary
SQL access as the runtime can assert another identity and impersonate that bidder. RLS protects
against ordinary queries escaping the asserted identity; it does not authenticate the assertion.
Protecting against a compromised SQL-capable API is a different trust boundary, outside this slice.
The migration identity must not be available to the API.

An authenticated, active bidder receives their own registration's explicitly permitted fields:
status, rejection reason, missing requirements and next action **when supplied** in synthetic data.
The slice does not invent rules to calculate those values. Enforce both database column access and
response projection; exclude identity and policy-only columns, private staff notes, proof contents
and private document locations. Before implementation, pin the exact response field names, types
and handling of absent values within the accepted fields; do not invent workflow semantics.
Inactive or unmapped identities and absent or other-owned registrations receive the same 404
response, without revealing which condition occurred. This response contract does not imply
constant-time execution. Never log full tokens, proof contents or private document URLs.

## Session and revocation boundary

The owner requires new protected requests using affected tokens to be denied within five minutes
after Cognito confirms logout or individual token revocation; a request already running may finish.
The accepted practical default is a five-minute access-token lifetime, local signature and expiry
validation without grace exceeding the target, and refresh-token revocation on logout. Clock
handling, token issuance and expiry, refresh rotation and failure handling must be checked against
the actual implementation. Cognito notes that offline JWT verification can still accept revoked
tokens until expiry; revoking one refresh token does not revoke other sessions. Managed-login
browser cookies also have their own lifetime and require separate handling if used. See [Cognito
revocation](https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html) and
[access-token lifetime and managed login](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-access-token.html).

Local signed-token and simulated-clock tests can exercise the verifier and its expiry policy; they
cannot establish actual Cognito configuration, confirmed revocation, refresh behavior or browser
session behavior. Those require a separately authorized, user-operated deployed exercise. If the
bound cannot be demonstrated, record the evidence and return the design for review. The database
status check is independent of Cognito revocation and applies at the read statement snapshot.

## Alternatives and trade-offs

API-only ownership checks are simpler initially, but rely on every query remembering the same
filters; they do not meet the accepted database/RLS boundary. A privileged `SECURITY DEFINER`
function could hide underlying tables, but adds function ownership, search-path and indirect-grant
risks to review; the invoker design is the smaller candidate for this read. A live revocation
lookup or server-side session store could shorten revocation delay, but adds a dependency and
failure mode beyond the accepted five-minute default; revisit only if verification or a changed
requirement supports it. None of these alternatives changes the accepted SQL-runtime trust limit.
An invoker-security view checks underlying relations using the caller's privileges and does not
remove the need for base-relation access; an ordinary view uses owner-based checks and requires
separate RLS and privilege review. Neither substitutes for the accepted RLS boundary. No view is
proposed for this slice. See [PostgreSQL CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html).

## Proposed acceptance and evidence

Use synthetic data, the real API verifier with test signing keys, a disposable PostgreSQL instance,
the actual runtime role, migrations and actual connection pool. Follow the repository's test-first
workflow, including a meaningful observed failing test before each behavioral increment. The
following are acceptance scenarios to implement and run, not results:

1. A valid bidder token reads their own registration with only approved fields. Missing and
   other-owned registrations, inactive accounts and unmapped identities yield the same 404.
   Missing, expired, forged, wrong-issuer, wrong-pool, wrong-client and wrong-token-use credentials
   yield 401. A signing-key acquisition failure produces a service error and no protected data.
   Exercise same-subject identities in different pools and all identity assertion paths, including
   headers and any development endpoints. Verify sensitive token values do not enter logs. Using
   the fixture setup role, verify that a duplicate registration for the same bidder and auction
   fails and the original remains readable. The two-auction and two-bidder fixtures must succeed.
2. Direct SQL as the actual runtime proves RLS filtering on each protected table; missing, empty and
   malformed context denies rows. Check unauthorized columns, writes, role switching, indirect
   functions/views, owner and bypass flags, memberships and effective privileges. Derive a grant
   inventory from the actual query and policies; remove an empirically required grant on a policy
   dependency and verify a permission error without data. Determine same-table policy-column grant
   behavior separately rather than assuming the review's proposed result.
   Exercise the acyclic policy graph and explicitly demonstrate the accepted arbitrary-SQL identity
   impersonation limitation.
3. Reuse the same physical connection after commit, rollback, query error, cancellation and
   timeout. Before a new identity is set, no prior identity may grant access. Test an error before
   context setup and deliberately contaminated session context; verify cleanup or discard, including
   failed cleanup. Exercise the real pool and transaction wrapper.
4. Coordinate independent database sessions: commit suspension or ownership change before the
   read statement snapshot and verify denial; separately change it during an in-flight read and
   verify the accepted snapshot behavior. Verify the authorization and registration read share one
   statement snapshot; plan inspection alone is not evidence of correctness.
5. Exercise expiry, clock handling, logout and refresh logic locally where available, and record
   precisely what requires Cognito and browser verification. Record commands, outcomes, effective
   role inventory, limitations and any deferred deployed checks. Local verification does not imply
   deployed verification or release acceptance.

## Review and readiness

The owner has authorized local backend implementation; publication remains separate. The engineer must
choose and review concrete schema, SQL, route, projection and verifier configuration before or as
part of implementation, without broadening the accepted contract. The five-minute target is an
implementation and deployment verification gate, not a prerequisite to closing design review #10;
the actual deployed exercise is user-operated by default. If a critical safeguard cannot be
preserved or verified, or the work needs an approved architecture or product decision changed,
stop the affected work and seek the owner's decision.

Before coding, review the proposed route, response allowlist, policy SQL and connection handling
in the [first-slice schema proposal](../../../docs/evidence/database-schema-design/design/01-first-release-logical-design.md#database-interface).
Record the verifier and key-cache behavior and the transaction wrapper's exact interface. A cache
may serve a previously validated key under an explicit rotation policy. If the needed key is
unavailable, return a service error.

### Critique reconciliation

The critique's scoped fixtures, non-empty identity constraints, explicit response allowlist,
view-privilege correction and separation of local from deployed revocation verification are
incorporated. The proposed row-local schema remains an alternative for owner review because it
changes where current account status and identity mapping live. Its sample predicate also needs
non-null, non-empty stored values: an empty setting can equal an empty stored string; SQL `CHECK`
alone does not reject NULL without `NOT NULL`.

The critique proposes moving privilege, pool failure and suspension checks into later hardening.
The accepted database contract instead requires effective privilege review and verification of
context reset on commit and rollback for this protected operation. PostgreSQL's local setting
restores any earlier session-level value; an abandoned or failed transaction also cannot safely be
returned to a pool without confirmed cleanup. Retain tests of the actual wrapper and role for these
risks, including a committed suspension before a subsequent read. The exact test matrix can be
made proportionate when the implementation and pool are known; it must demonstrate the safeguards,
not merely PostgreSQL's isolated primitives. Deployed Cognito and managed-login exercises remain
separate user-operated gates, not prerequisites for local completion.

Please challenge: (1) whether the policy graph and required grants can enforce ownership without
recursion or unintended exposure; (2) whether the single-statement snapshot and pool-cleanup
approach meet the stated boundaries; (3) whether the 404 and projection leave material information
leaks; (4) whether the five-minute requirement is testable across expiry, logout, refresh and any
managed-login session; and (5) which concrete missing decisions or dependencies prevent this being
one safely deliverable issue. Identify simpler approaches that preserve the accepted guarantees.

Sources: [accepted first-read decisions](../../../docs/evidence/010-identity-authorization/first-protected-read-decisions.md),
[reviewed design and prior critique](../../../docs/evidence/010-identity-authorization/protected-read-design-proposal.md),
[database and authorization contract](../../../docs/architecture/database-and-rls.md),
[architecture overview](../../../docs/architecture/Architecture.md), and
[first-release specification](../../../specs/001-first-release/spec.md).
