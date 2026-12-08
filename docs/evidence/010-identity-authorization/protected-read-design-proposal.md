# Proposal for critique: bidder registration read authorization

**Status:** Owner accepted the proposed direction for issue #10; implementation and verification remain outstanding, 2026-12-04. The owner confirmed the first-slice
outcomes and API trust boundary in [first protected read decisions](first-protected-read-decisions.md).
The mechanics below are recommendations for independent review, not approved architecture,
implemented controls, or authorization to build. No backend or new database exists yet. Synthetic
data only. The [database contract](../../architecture/database-and-rls.md) and
[transaction interface review](../../architecture/Architecture.md#transaction-schema-locks-and-privileges)
provide the surrounding constraints.

## AuctionPro and the purpose of this review

AuctionPro is a planned timed online auction application for auction businesses. An auction
business is a client of the software provider. Each client gets its own provider-operated
installation, PostgreSQL database, credentials and storage; this is not a shared multi-client
database. An auction can contain lots from multiple sellers. A lot is an item or group of items
being sold, and each lot has an effective closing deadline.

The main product intention is to let an auction business run and explain a complete timed auction,
while letting a bidder understand whether they can safely and correctly participate at that moment.
Bidders browse published auctions, sign in, accept terms and register for an auction. Depending on
its requirements, they may submit deposit proof for staff review. Authorized staff decide whether
the registration is approved or rejected; a bidder needs to see their own status and next steps
without seeing other bidders' information or private staff notes. Eligible bidders can then place
bids, and due lots reach sold or passed outcomes. The intended first release also supports staff
recording external buyer payments, issuing invoices, preparing seller settlements, handling
exceptions, and operating and recovering the service. Detailed financial and operational workflows
are still being reviewed. Payment collection is external; automatic capture is not authorized.

The application handles sensitive identities and proof documents as well as consequential auction
and financial records. Its security and correctness goals include isolation between client
installations, current authorization, bidder ownership, private proof storage, attributable audit
history and reliable auction transactions. PostgreSQL is the durable source of auction truth;
Amazon Cognito establishes identity, while the database determines current permissions and
ownership. Bidder and staff identities use separate Cognito pools. A pool is Cognito's identity
namespace; a token's subject identifies a user within its issuer/pool, not globally across pools.
Row-level security (RLS) refers to PostgreSQL policies that filter access to table rows.

The existing bidder and staff web previews are being retained, while the Express API and database
are being rebuilt. The new backend, schema and security controls are not implemented or verified,
and only synthetic data is authorized for development and verification. The proposed deployment
direction is an isolated AWS installation per client, initially on EC2 through CI/CD; detailed
infrastructure remains under review. Product decisions do not imply deployment or release readiness.

This review concerns the **first protected read**, not the complete auction engine. Its purpose is
to establish a small, testable path from a signed-in bidder to their own auction registration,
including a current database check and RLS. That path is a foundation for later work, not proof that
a bidder is eligible to bid: actual eligibility and bid acceptance require additional rules and
transactional checks. The owner has agreed the first-read outcomes and trust boundary; the role,
policy and query mechanics in this document are recommendations for critique. An independent
critique has been considered as described in the reconciliation below; its findings do not
constitute implementation or verification.

## Review request

Please challenge whether the role, policy and query design below enforces the stated boundary, where
it leaks information, and whether simpler mechanics satisfy the same requirements. In particular,
look for PostgreSQL RLS recursion, privilege escalation, identity mapping errors, pooled-connection
leaks, unsafe snapshots and gaps between the stated tests and actual effective authority. Flag
anything that conflicts with the accepted decisions rather than treating this proposal as approval
to change them.

## Goal and boundary

One authenticated bidder reads one of their own auction registrations. The API accepts a verified
Cognito access token from the configured bidder pool and allowed app client. It verifies signature,
issuer, expiry, token use and client ID, then derives provider, pool and subject from verified
claims and trusted configuration. PostgreSQL maps that identity and checks the bidder's current
active status and registration ownership. The API does not accept an identity, status or role
from request parameters as authorization evidence. Separate staff and bidder pools remain in place.

The API process is trusted to verify the token and assert that identity to PostgreSQL. A stolen
runtime database credential or compromised SQL-capable API process can set another identity in
session context and impersonate that bidder. RLS limits ordinary queries to the asserted identity;
it does not authenticate that assertion. A direct SQL user with this credential has the same
impersonation power. Protecting against that compromise requires a different trust boundary and is
outside this accepted slice. Migration and operational administrator credentials have higher
privilege and must not be available to the API.

## Recommended data and role model

The following names describe logical objects; actual schema and types remain to be designed.

| Object | Relevant attributes and constraints |
| --- | --- |
| `bidder` | Immutable primary key and current active status. No proof or private staff notes. |
| `bidder_identity` | Provider, pool, subject and bidder foreign key; a unique constraint on the complete identity tuple. The pool is the verified issuer or a uniquely mapped, trusted pool identifier. A subject from another pool is a different identity. |
| `registration` | Immutable primary key, bidder foreign key and explicitly bidder-visible response fields. Store private staff notes and proof locations separately or deny access to those columns. |

The tuple uniquely identifies a local bidder. This does not settle whether a bidder may have
multiple identities, or how identities are provisioned, linked, recovered or revoked. The first
slice creates only synthetic mappings through a privileged fixture/migration path; there is no
runtime identity creation or rebinding. Foreign keys preserve references. No email-based matching.

Proposed roles and effective authority:

| Role | Login and authority |
| --- | --- |
| `schema_owner` | NOLOGIN; owns protected tables, policies and schema. Not a member of, or assumable by, the runtime role. |
| `migration_login` | Separate administrative identity that can assume the owner role only for controlled migrations and synthetic setup. Never used by the API. Its actual deployment permissions require separate review. |
| `bidder_api` | Runtime login, or a login with only an explicitly reviewed runtime role. No ownership, superuser, `BYPASSRLS`, role creation or membership permitting escalation. SELECT only on the specific columns needed for this read and its predicates. No protected-table DML, identity mapping changes, role switching to owner, or unrelated function execution. |
| Workers and staff | No access is granted by this slice. Their roles and interfaces require separate review. |

Revoke unnecessary `PUBLIC` schema, table and function privileges and restrict object creation in
schemas in the runtime search path. Grant only required schema usage and specific column SELECTs;
include columns needed in predicates and joins, not `SELECT *`. Derive a written grant inventory
from the actual query and policy expressions, including policy subqueries, and test the resulting
effective privileges; do not assume projection columns alone are sufficient. Inventory inherited memberships,
`SET ROLE` capabilities, default privileges, views, functions and indirect paths. Enable and force
RLS on each protected table, with explicit policies applicable to the effective runtime role.
`FORCE ROW LEVEL SECURITY` is defense in depth, not a substitute for a non-owner runtime role;
superusers and `BYPASSRLS` still bypass RLS. Keep owner and migration operations under separately
reviewed controls.

## Proposed policy and request flow

The recommended first implementation uses invoker queries and ordinary RLS, avoiding a
`SECURITY DEFINER` function. Policy predicates form a one-way dependency graph, to avoid recursive
RLS: registration -> bidder -> identity. Concretely:

1. The identity policy permits SELECT only where all three stored identity fields equal the
   transaction-local asserted provider, pool and subject. Missing or malformed context matches
   nothing. Use exact, case-sensitive comparisons and unambiguous typed values; do not derive
   identity from an email or a caller-supplied bidder ID.
2. The bidder policy permits SELECT only for an active bidder with a matching visible identity
   row. An inactive bidder is invisible. Identity rows do not refer back to bidder policies.
3. The registration policy permits SELECT only where its bidder foreign key references a visible
   active bidder. Neither policy uses a privileged function to evade the policies on the referenced
   tables. There are no write policies or runtime write grants in this slice.

Test these predicates using the actual SQL, PostgreSQL version, table and column grants, and
execution roles: policy subqueries run with caller privileges and can fail if their referenced
columns are not granted. Direct runtime SELECTs on identity and bidder are intentionally limited to
the asserted identity and its active bidder. Each exposed column and any queryable side channel
must be reviewed. This is a candidate design, not a claim that policies alone prevent arbitrary SQL
from asserting a different identity.

For each HTTP request:

1. Verify the access token before acquiring or using protected database access. Invalid or missing
   authentication gets 401. If required signing keys cannot be obtained for verification, fail
   closed with a service error. Define key caching and rotation against the actual verifier; a
   cached valid key may be used only under its reviewed verifier policy.
2. Borrow one pooled connection and explicitly begin a transaction. Set the three context values
   on that connection with parameterized `set_config(name, value, true)` calls (`true` is
   transaction-local). Use only values derived by the trusted API. Never interpolate token data into
   SQL, set session-scoped identity, or accept a bidder ID as identity. Treat absent or empty values
   as no identity. Execute the read on that same connection and transaction.
3. Run **one statement** that selects the visible active bidder and left-joins the requested
   registration under RLS. No bidder row means inactive or unmapped and yields a generic denial;
   a bidder row with no registration yields 404 for both absent and other-owned registrations.
   A matching registration yields its explicit bidder-facing projection. Do not distinguish absence
   from other ownership in the response. Confirm this query shape and all relevant policy subqueries
   use one statement snapshot at READ COMMITTED. Avoid a prior authorization statement followed by
   a later data read using a different snapshot.
4. Commit or roll back before releasing the connection. On errors, cancellation or timeout, roll
   back; if cleanup cannot be confirmed, discard the connection. Never return an open or failed
   transaction to the pool. A freshly borrowed connection must not retain earlier identity context.
   A transaction-local setting restores any previous session-scoped value at transaction end; it
   does not erase that value. Forbid session-scoped identity settings, and test the wrapper and pool
   for prior session contamination. Do not log tokens or sensitive registration data.

Under READ COMMITTED, the single read statement sees a snapshot taken at its start. A status or
ownership change committed before that snapshot is reflected; one concurrent with a running read
need not cancel it. This is the agreed read behavior, not the lock-based completion rule for bids
or other state-changing operations. Long transactions and different isolation levels require
separate review. The owner selected a shared 404 for an inactive or unmapped identity and for an unknown or
inaccessible registration. The response must not disclose which condition applies. A single statement does not eliminate timing differences.

Return only bidder-facing status, rejection reason, missing requirements and next action when
present in the synthetic fixture. Do not calculate undefined workflow results or disclose staff
notes, proof contents or private document locations. Explicit column grants and response mapping
provide separate projection controls; verify both. This read does not establish proof access or
authorize staff access.

## Verification proposed before implementation is called locally verified

Use a disposable PostgreSQL instance, the actual runtime role and pool, and synthetic data. Inspect
catalogues and execute effective privilege tests, rather than relying on a grant manifest alone.

- API token tests: review all identity-assertion paths, including middleware, debug routes and
  headers, for override of verified claims. Verify the five-minute revocation target, including
  expiry, clock skew, affected refresh tokens and logout flow; distinguish deployed Cognito
  verification from synthetic tests. Test a valid bidder access token; missing, expired, invalid signature, wrong issuer,
  wrong client, wrong token type and staff-pool tokens; same subject in different pools; unavailable
  signing keys; confirm no raw tokens in logs. Use synthetic signed tokens and test keys through
  the real verifier path.
- Read tests: own registration succeeds; unknown and another bidder's ID yield indistinguishable
  404s; unmapped and inactive identities fail; only approved response fields are exposed. Show
  that a committed status or ownership change before the read statement's snapshot is reflected.
- Database tests: inspect owner, `rolsuper`, `rolbypassrls`, memberships and effective privileges;
  exercise direct SELECT for each protected table, unauthorized columns, writes, role switching,
  alternate function/view paths, absent and malformed context, and missing or incorrect grants.
  Map the actual policy and query references to grants; revoke a necessary grant and verify a
  permission error with no rows returned. Add regression coverage for the acyclic policy dependency
  as policies change. Explicitly demonstrate that an arbitrary SQL-capable runtime can assert another identity, so the
  accepted trust limitation cannot be mistaken for a security guarantee.
- Pool tests: reuse the same physical connection after commit, rollback, query error, cancellation
  and timeout; the next borrower sees no previous identity. Check context before setting a new
  identity: both absent and empty values must deny access; never require a particular NULL versus
  empty representation. Include an error before context setup and a deliberately contaminated
  session-scoped setting to establish the chosen cleanup or discard behavior. If cleanup fails,
  prove the connection is discarded. Exercise the actual transaction wrapper and pool, not only a
  standalone SQL test.
- Snapshot tests: coordinate independent sessions to commit a suspension or ownership change before
  the read begins, and separately while a read is in progress; assert the agreed outcomes without
  implying that an in-flight read is revoked. Inspect the actual query plan and policies for the
  single-statement authorization/read boundary. A particular plan node or join strategy is not
  a security requirement; a plan inspection does not replace concurrency and authorization tests.

These checks are acceptance proposals, not results. Deployed AWS verification and release
acceptance are separate, user-operated decisions. No tests or deployed verification have run.

## Independent critique reconciliation and open decisions

An independent reviewer examined this proposal. Their useful recommendations are incorporated in
the privilege inventory, policy dependency regression and connection-reuse tests above. The
reviewer agreed that the linear policy dependency is a plausible way to avoid RLS recursion, but
its correctness and effective privileges must be established against the actual schema and SQL.
Neither the critique nor a query plan establishes that the controls work.

The owner accepted the proposal, selected the shared 404 response, and agreed the following
revocation target:

**Token revocation:** After Cognito confirms logout or individual token revocation, new protected
requests using affected tokens must be denied within five minutes; an already-running request may
finish. Use a five-minute access-token lifetime, local token validation without an expiry grace
period that exceeds the target, and refresh-token revocation on logout as the practical default.
Verify the bound and refresh behavior during implementation, including clock handling and applicable
Cognito configuration. Handle the managed-login browser session separately if it is used. If the
implementation cannot meet the target, record the evidence and revisit the design. Offline signature
and expiry checks alone can accept an already-revoked token until expiry. A current database status
check separately denies a suspended bidder on reads whose snapshots start after suspension commits.
This is an accepted design direction, not verified behavior. Deployed verification remains separate
and user-operated. See [Cognito token revocation](https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html)
and [access-token lifetime and managed-login behavior](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-access-token.html).

The shared 404 response applies to inactive or unmapped identities and to missing or inaccessible
registrations. This extends the agreed denial behavior without distinguishing those conditions.

Session-local and transaction-local settings have different lifetimes; transaction-local context
restores the prior session value rather than clearing it. The implementation must prevent or remove
session-level identity contamination and verify that property in the actual pool. See
[PostgreSQL SET](https://www.postgresql.org/docs/current/sql-set.html). A statement snapshot is not
a guarantee of constant-time behavior. These qualifications refine the proposed mechanics without
changing the owner's accepted trust boundary or authorizing implementation.

## Questions for the independent reviewer

1. Does the policy dependency graph actually work with PostgreSQL's RLS and column privileges,
   without recursion, accidental bypass, unsafe default grants or revealing extra rows/columns?
2. Is the single-statement left join a sound way to distinguish account denial from the shared 404,
   with the proposed snapshot semantics? Identify existence or timing leaks worth addressing.
3. Can transaction-local settings, pooling, errors, prepared statements or malformed values produce
   stale identity or unexpected matches? Are the proposed tests sufficient to establish cleanup?
4. Is the compromised-runtime limitation stated accurately, and are the direct SQL and fixture
   provisioning boundaries narrow enough for this first slice?
5. What concrete risks or missing decisions should block implementation, and which belong to later
   identity lifecycle, staff, bid, or operational reviews?
