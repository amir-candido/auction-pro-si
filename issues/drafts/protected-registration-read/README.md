# Draft: protected bidder registration read

**Status:** Local draft for review; not published and not authorization to implement. The owner
accepted the [design direction](../../../docs/evidence/010-identity-authorization/protected-read-design-proposal.md).
The owner selected a practical default for the token-revocation target; its behavior must be
verified during implementation. Issue #10 remains the tracker for the design review.

## Outcome

An authenticated bidder can read their own auction registration, using synthetic data, with
current database-backed account status and ownership enforced through reviewed runtime privileges
and PostgreSQL row-level security (RLS). The API verifies identity and is trusted to assert it to
the database; a compromised SQL-capable runtime can impersonate another identity.

## Acceptance criteria

- Verify a bidder-pool Cognito access token's signature, issuer, expiry, token use and allowed app
  client before establishing transaction-local identity. Reject missing or invalid authentication
  with 401. Fail closed with a service error when required signing keys cannot be obtained.
- Pre-provision synthetic provider/pool/subject mappings, bidder accounts and registrations using
  separate privileged setup. Never link by email or trust a caller-supplied identity or bidder ID.
- After Cognito confirms logout or individual token revocation, deny new protected requests using
  affected tokens within five minutes; an already-running request may finish. Configure a five-minute
  access-token lifetime, validate locally without expiry grace that exceeds the target, and revoke
  the refresh token on logout. Verify expiry, logout and refresh behavior, clock handling and the
  managed-login browser session if used; record deployed verification separately.
- At a single protected-read statement's snapshot, enforce active bidder status and ownership in
  PostgreSQL. A suspension committed before that snapshot denies the read. Return the same 404
  for inactive or unmapped identities and missing or other bidders' registrations.
- Return only explicitly authorized bidder-facing synthetic fields when supplied; exclude private
  staff notes, proof contents and private locations. Do not invent registration workflow rules.
- Apply reviewed least-privilege runtime grants and RLS, without ownership, superuser or bypass
  privileges. Protect identity context and pool reuse across commit, rollback and failures; prevent
  or remove session-scoped identity contamination. Document the effective privilege inventory.
- Demonstrate the approved and denied cases at the API and disposable PostgreSQL seams, using
  synthetic signed tokens and test keys through the real verifier, the actual runtime role and
  connection pool. Include wrong issuer, pool, client and token type, invalid and expired tokens,
  RLS and direct privilege checks, context absence and reuse, policy dependencies, concurrent status
  changes and signing-key failures. Test response projection and absence of sensitive token logs.
- Record commands, results, limitations and any deferred checks. Local verification is distinct from
  deployed AWS verification and release acceptance.

## Blockers and boundaries

Complete issue #10's tracker review and reconcile any resulting changes to this draft. Verify the
agreed five-minute revocation and logout target during implementation, not as a prerequisite to
finishing the design review. No account creation,
identity linking, registration submission, proof access, staff access, bidding, or deployed AWS
verification is included. The first read does not decide bid eligibility. Backend implementation
requires separate owner direction.
