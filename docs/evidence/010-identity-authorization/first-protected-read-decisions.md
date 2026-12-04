# Identity review: first protected read decisions

**Status:** Owner-confirmed design decisions for issue #10. This is a partial review, not an
implementation, a verified control, or authorization to build the backend.

## First slice

The first protected operation reads a bidder's own auction registration. Use synthetic data:
pre-provision verified identity mappings, bidder accounts and registrations. An identity without a
mapping is denied. Account creation and identity linking are separate work. The provider, pool
and subject identify the mapping; do not link accounts by email or equate subjects across pools.

The API verifies a Cognito access token from the configured bidder pool and an allowed app client,
including signature, issuer, expiry, token use and client ID. Reject staff-pool and identity
tokens for this endpoint. Derive identity from the verified issuer and subject, never request body
claims. If necessary signing keys cannot be obtained, deny access and return a service error.
Automated tests exercise the real verification path with synthetic signed tokens and test keys.
Deployed Cognito verification is a separate user-operated exercise.

The API is trusted to verify identity and establish transaction-local context. PostgreSQL maps
the identity and checks current account status and registration ownership on each protected read;
RLS and restricted runtime roles enforce the reviewed database access. A status change committed
before the database check applies to that request. A concurrent change need not cancel a read
already in progress. A compromised API process with arbitrary SQL access can impersonate another
identity by setting context; RLS and context alone do not prevent that. This limitation is part of
the accepted threat model, not a verified control.

Return bidder-facing registration status, rejection reason, missing requirements and next action
when supplied by synthetic data. Exclude private staff notes, proof contents and private document
locations. Do not invent calculation rules for missing requirements or next actions. Missing and
other bidders' registrations receive the same 404 response. Missing or invalid authentication
receives 401; inactive or unmapped accounts receive the same 404 as an inaccessible or missing
registration, as subsequently selected by the owner.

## Verification and remaining review

The proposed implementation seam is the API and disposable PostgreSQL, with synthetic fixtures.
Tests must cover successful access; missing, invalid and wrong-pool identities; inactive and
unmapped accounts; other-bidder access; role privileges and RLS; and context reset on reused
connections after commit and rollback. Exercise signature and token-claim validation, and the
signing-key failure path. These are proposed tests, not evidence that tests have run.

Issue #10 still needs a concrete role, grant, policy and effective execution identity design,
including who can set context and the consequences of SQL access, as identified in the
[transaction interface review](../009-transaction-schema-lock-graph/interface-privilege-review.md).
Account lifecycle, identity linking, staff authorization, and the wider registration workflow
remain separate review topics. Review the final interfaces and allowed and denied scenarios before
implementation. The owner's confirmation of these decisions does not authorize backend work.
